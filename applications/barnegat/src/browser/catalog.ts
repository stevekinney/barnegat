// The page's side of the operation catalog: the same JSON-RPC and server-sent event transports
// any other client uses, and bindings that take their types from the catalog entry they name.
import { API_PATH, catalog } from '@barnegat/protocol';
import {
  CatalogClientError,
  httpJsonRpcTransport,
  sseSubscriptionTransport,
  type CatalogFetch,
  type CatalogTransport,
  type SubscriptionTransport,
} from '@lostgradient/backchannel/client';
import {
  createReactiveRead,
  createSubscription,
  type CatalogHost,
} from '@lostgradient/backchannel-svelte';
import { z } from 'zod';

import { applyFeedEvent, versionAfter, type FeedSubscription } from './live-updates.ts';
import { fetchAsPagePerson } from './session-change.ts';

/** The parts of a catalog entry a binding takes its types from. */
interface ReadEntry<Input, Output> {
  readonly name: string;
  readonly kind: 'unary';
  readonly input: z.ZodType<unknown, Input>;
  readonly output: z.ZodType<Output>;
}

export interface Transports {
  readonly transport: CatalogTransport;
  readonly subscription: SubscriptionTransport;
}

/**
 * The transports to the catalog, for a page drawn for `personId`. A test passes its own `fetch`; a
 * page uses the browser's.
 */
export function catalogTransports(
  personId: string,
  options: { baseUrl?: string; fetch?: CatalogFetch } = {},
): Transports {
  const connection = {
    baseUrl: options.baseUrl ?? API_PATH,
    fetch: fetchAsPagePerson(personId, options.fetch),
  };
  return {
    transport: httpJsonRpcTransport(connection),
    subscription: sseSubscriptionTransport(connection),
  };
}

/** Puts an answer the server already read into the cache, so the page starts with it. */
export function seedRead<Input, Output>(
  host: CatalogHost,
  entry: ReadEntry<Input, Output>,
  input: Input,
  answer: Output,
): void {
  host.seed(entry.name, input, answer, (value): value is Output => {
    return entry.output.safeParse(value).success;
  });
}

/**
 * Seeds the cache with an answer that came with a page. Following a link reads the next page's
 * answers while the feed goes on, so a change can arrive between the read and the page: an answer
 * older than `known`, the newest version the feed has reported, is shown and then read again.
 */
export function seedPageRead<Input, Output extends { readonly version: number }>(
  host: CatalogHost,
  entry: ReadEntry<Input, Output>,
  input: Input,
  answer: Output,
  known: number,
): void {
  seedRead(host, entry, input, answer);
  if (answer.version < known) host.invalidate([entry.name]);
}

/** A read of one catalog operation, typed by its entry. */
export function catalogRead<Input, Output>(
  host: CatalogHost,
  entry: ReadEntry<Input, Output>,
  input: () => Input,
): ReturnType<typeof createReactiveRead<Input, Output>> {
  return createReactiveRead<Input, Output>(host, entry.name, input);
}

/**
 * Puts what a write answered with into the cache. A read already on its way may have been answered
 * before the write, so it is dropped first, and the query is read again in case that read had news
 * the write didn't.
 */
export async function keepAnswer<Input, Output>(
  host: CatalogHost,
  entry: ReadEntry<Input, Output>,
  input: Input,
  answer: Output,
): Promise<void> {
  await host.cache.cancelQueries({ queryKey: host.key(entry.name, input) });
  seedRead(host, entry, input, answer);
  host.invalidate([entry.name]);
}

/** The person's change feed. */
export interface ChangeSubscription extends FeedSubscription {
  /** The person's newest version this page knows of. */
  readonly version: number;
  dispose(): void;
}

/**
 * The person's change feed, applied to their cache as it arrives. It starts after `version`, the
 * version the page was rendered at, so nothing written between the render and the subscription
 * is missed.
 */
export function changeSubscription(host: CatalogHost, version: number): ChangeSubscription {
  let received = 0;
  let newest = version;
  const subscription = createSubscription<unknown>(
    host,
    catalog['changes.subscribe'].name,
    { fromCursor: String(version) },
    (message) => {
      received += 1;
      newest = versionAfter(newest, message);
      void applyFeedEvent(host, message);
    },
  );
  return {
    connect: () => subscription.connect(),
    dispose: () => {
      subscription.dispose();
    },
    get received() {
      return received;
    },
    get version() {
      return newest;
    },
  };
}

const faultData = z.object({ weftCode: z.string() });

/** Whether a call failed with this fault, as the operation itself answered it. */
export function isFault(failure: unknown, code: string): boolean {
  if (!(failure instanceof CatalogClientError)) return false;
  return faultData.safeParse(failure.data).data?.weftCode === code;
}
