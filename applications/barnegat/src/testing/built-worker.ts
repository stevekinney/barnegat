// Builds a Worker entry the way it is deployed and runs the result under workerd, with its public
// files, its bindings and the directory's migrations applied. Tests drive it as a browser would.
import { join } from 'node:path';
import { readD1Migrations, startWorker, type RunningWorker } from '@lostgradient/workerd-testing';

import {
  buildWorker,
  project,
  type BuildOptions,
  type BuiltWorker,
} from '../../scripts/build-worker.ts';

export const TEST_COMMIT = '38b11b6d959c99b272e92e22fafe4a3729bdaa72';

/** Builds one Worker entry into a directory of its own, apart from `dist/`. */
export function buildTestWorker(entry: NonNullable<BuildOptions['entry']>): Promise<BuiltWorker> {
  return buildWorker({
    entry,
    artifact: join(project, '.velveteen/test', entry, 'dist'),
    outputDirectory: join(project, '.velveteen/test', entry, 'generation'),
    commit: TEST_COMMIT,
  });
}

export interface TestWorkerOptions {
  environment: 'development' | 'preview' | 'production';
  /** The Worker's `PUBLIC_ORIGIN`. */
  publicOrigin: string;
  /**
   * Where requests arrive. TLS ends in front of a Worker run here, as it does behind the proxy
   * that gives a development server its named address, so this is the public origin over HTTP.
   */
  address: string;
}

export interface TestRequestInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
  /** The address to send to, when it is not the Worker's own. */
  address?: string;
}

export interface TestWorker {
  worker: RunningWorker;
  /** Where requests arrive. */
  address: string;
  /** A request to the Worker, answered with a standard Response. Redirects are not followed. */
  request(path: string, init?: TestRequestInit): Promise<Response>;
  /** A query against the directory database. */
  directory<Row>(query: string, ...values: unknown[]): Promise<Row[]>;
}

export async function runTestWorker(
  built: BuiltWorker,
  options: TestWorkerOptions,
): Promise<TestWorker> {
  const worker = await startWorker({
    entry: built.worker,
    assets: built.assets,
    durableObjects: { PEOPLE: { className: 'Person', useSQLite: true } },
    d1Databases: ['DIRECTORY'],
    bindings: {
      ENVIRONMENT: options.environment,
      PUBLIC_ORIGIN: options.publicOrigin,
      COMMIT: TEST_COMMIT,
    },
  });
  const database = await worker.getD1Database('DIRECTORY');
  for (const migration of await readD1Migrations(join(project, 'migrations/directory'))) {
    for (const query of migration.queries) await database.prepare(query).run();
  }
  const { address } = options;
  return {
    worker,
    address,
    async request(path, init = {}) {
      const target = new URL(path, init.address ?? address);
      const response = await worker.dispatchFetch(target, {
        method: init.method ?? 'GET',
        redirect: 'manual',
        // The harness reaches the Worker at a loopback port, the way a proxy does, so the request
        // names the site it is for in its Host header, the way a proxy's does. Each request also
        // takes a connection of its own: with static assets configured, a connection is closed
        // after the Worker answers a request whose body it did not read, and a client that reuses
        // that connection sees the close as a reset.
        headers: { ...init.headers, host: target.host, connection: 'close' },
        ...(init.body === undefined ? {} : { body: init.body }),
        ...(init.signal === undefined ? {} : { signal: init.signal }),
      });
      // Miniflare answers with its own Response class; tests read the standard one. Its body is
      // passed on as it arrives, so a stream of events stays a stream.
      const reader = response.body?.getReader();
      const body =
        reader === undefined
          ? null
          : new ReadableStream<Uint8Array>({
              async pull(controller) {
                const chunk = await reader.read();
                if (chunk.done) controller.close();
                else controller.enqueue(chunk.value);
              },
              cancel: (reason) => reader.cancel(reason),
            });
      return new Response(body, { status: response.status, headers: [...response.headers] });
    },
    async directory<Row>(query: string, ...values: unknown[]) {
      const { results } = await database
        .prepare(query)
        .bind(...values)
        .all<Row>();
      return results;
    },
  };
}
