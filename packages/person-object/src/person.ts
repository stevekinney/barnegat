/**
 * One person's records, as a Durable Object.
 *
 * The object holds the person's tables and serves the operation catalog over them. It never decides
 * who is calling: the person router verifies the session and hands over the caller, and the object
 * checks only that the caller is the person it belongs to.
 *
 * @module person
 */

import { DurableObject } from 'cloudflare:workers';
import { checkOwnership } from '@barnegat/domain';
import {
  REST_FAULTS,
  apiAddress,
  isScope,
  restErrorForStatus,
  restFaultResponse,
  unaryEntries,
  type Change,
} from '@barnegat/protocol';
import { createOperationHandler, type OperationHandler } from '@lostgradient/backchannel';
import { z } from 'zod';
import { MIGRATIONS } from '../migrations/index.ts';
import { createChangeFeed, type ChangeFeed } from './change-feed.ts';
import { resolveEnvironment } from './environment-configuration.ts';
import { migrate, type Migration } from './migrations.ts';
import { openApiPaths } from './open-api.ts';
import { bindOperations, scopeVocabulary, type PersonHost } from './operations.ts';
import { isRestPath, restMounts } from './rest.ts';
import { createStore, type Store } from './store.ts';

/** Who the person router verified a request as. */
export type PersonCaller = {
  /** The person in the verified session or token. Never read from the request itself. */
  readonly personId: string;
  /** What the credential may do. Names the catalog does not know are dropped. */
  readonly scopes: readonly string[];
  readonly method: 'browser-session' | 'connector-token';
  /** The id the Worker gave the request, so the object's log lines can be joined to it. */
  readonly requestId: string;
};

/** Where an object records the person it belongs to. */
const OWNER_KEY = 'person-id';

const DOCUMENT_TITLE = 'Barnegat';
const DOCUMENT_VERSION = '1';

/** JSON-RPC carries faults in its own envelope, so its responses are left as Backchannel wrote them. */
const JSON_RPC_PATH = '/jsonrpc';

/** What is read from one of Backchannel's own refusals: which fields failed, when it says. */
const backchannelRefusal = z.object({
  data: z
    .object({
      issues: z
        .array(z.object({ path: z.array(z.union([z.string(), z.number()])), message: z.string() }))
        .optional(),
    })
    .optional(),
});

const documentSchema = z.record(z.string(), z.unknown());
const pathsSchema = z.record(z.string(), z.unknown()).optional();

/**
 * A refusal in the shape every other REST answer has. Backchannel answers some requests itself,
 * before an operation runs: an unknown route, or a subscription the caller may not open. Those
 * carry its own error body, so they are rewritten here.
 */
async function inBarnegatShape(response: Response): Promise<Response> {
  if (response.ok) return response;
  const body = backchannelRefusal.safeParse(await response.json().catch(() => undefined));
  const issues = body.success ? body.data.data?.issues : undefined;
  return json(
    {
      error: restErrorForStatus(response.status),
      ...(issues === undefined
        ? {}
        : { issues: issues.map(({ path, message }) => ({ path: path.join('.'), message })) }),
    },
    response.status,
    response.headers,
  );
}

function json(body: unknown, status = 200, from?: Headers): Response {
  const allow = from?.get('allow');
  if (allow) {
    return Response.json(body, { status, headers: { 'cache-control': 'no-store', allow } });
  }
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
}

export class Person extends DurableObject<Record<string, unknown>> {
  readonly #store: Store;
  readonly #changeFeed: ChangeFeed;
  readonly #handler: OperationHandler;
  readonly #callers = new WeakMap<Request, PersonCaller>();
  readonly #publicOrigin: string;

  constructor(state: DurableObjectState, bindings: Record<string, unknown>) {
    super(state, bindings);
    this.#publicOrigin = resolveEnvironment(bindings).publicOrigin;
    // The first wake after a deploy brings the schema up to date before any request reads it.
    migrate(state.storage, this.migrations());
    this.#store = createStore(state.storage);
    this.#changeFeed = createChangeFeed(this.#store);
    const host: PersonHost = {
      store: this.#store,
      changeFeed: this.#changeFeed,
      publish: (change: Change | undefined) => {
        if (change) this.#changeFeed.publish(change);
      },
    };
    this.#handler = createOperationHandler<PersonHost>({
      operations: bindOperations(),
      host,
      scopeVocabulary,
      mounts: restMounts(),
      // Nothing here is public: the router has already verified whoever reaches this object.
      publicPaths: [],
      discoveryInfo: { title: DOCUMENT_TITLE, version: DOCUMENT_VERSION },
      authenticate: async (request) => {
        const caller = this.#callers.get(request);
        if (!caller) return json({ error: REST_FAULTS.Unauthorized.error }, 401);
        const scopes = new Set<string>(caller.scopes.filter(isScope));
        return {
          method: caller.method,
          principal: {
            method: caller.method,
            scopes,
            claims: undefined,
            subject: caller.personId,
            hasScope: (scope) => scopes.has(scope),
          },
        };
      },
    });
  }

  /** The migrations this object runs. A test replaces them to stand in for a later deploy. */
  protected migrations(): readonly Migration[] {
    return MIGRATIONS;
  }

  /**
   * Answer one API request for `caller`. The path is relative to the API's root, so `/jsonrpc`
   * here is `/api/jsonrpc` outside.
   */
  async serve(request: Request, caller: PersonCaller): Promise<Response> {
    if (this.#claim(caller.personId) !== 'owned') {
      return restFaultResponse({
        code: 'NotFound',
        message: 'Not found',
        data: { resource: 'person' },
      });
    }
    try {
      this.#callers.set(request, caller);
      const { pathname } = new URL(request.url);
      if (pathname === '/openapi.json' || pathname === '/openrpc.json') {
        return await this.#document(request, pathname);
      }
      const response = await this.#handler(request);
      // JSON-RPC and the REST routes already answer in their own shape.
      if (pathname === JSON_RPC_PATH || isRestPath(pathname)) return response;
      return await inBarnegatShape(response);
    } catch (error) {
      console.error(
        JSON.stringify({
          message: 'person object failed',
          requestId: caller.requestId,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
      return json({ error: REST_FAULTS.EngineFailure.error }, 500);
    }
  }

  /**
   * Whether this object is `personId`'s. An object belongs to the first person it serves and to
   * nobody else afterwards, so a router that picked the wrong object is told "not found".
   */
  #claim(personId: string): 'owned' | 'not-found' {
    const { kv } = this.ctx.storage;
    const owner = kv.get<string>(OWNER_KEY);
    if (owner === undefined) {
      if (personId.length === 0) return 'not-found';
      kv.put(OWNER_KEY, personId);
      return 'owned';
    }
    return checkOwnership(owner, personId);
  }

  /**
   * Backchannel's own document, with what Barnegat adds: the address every link starts from, and
   * in the OpenAPI document the REST routes this object mounts.
   */
  async #document(request: Request, pathname: string): Promise<Response> {
    const response = await this.#handler(request);
    if (!response.ok) return response;
    const document = documentSchema.parse(await response.json());
    document['servers'] = [{ url: apiAddress(this.#publicOrigin), name: DOCUMENT_TITLE }];
    if (pathname === '/openapi.json') {
      document['paths'] = {
        ...pathsSchema.parse(document['paths']),
        ...openApiPaths(unaryEntries()),
      };
    }
    return json(document);
  }
}
