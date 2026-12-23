// The page's side of the operation catalog: the same JSON-RPC and server-sent event transports
// any other client uses, and bindings that take their types from the catalog entry they name.
import { API_PATH, catalog } from '@barnegat/protocol';
import {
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
import type { z } from 'zod';

import { applyFeedEvent, type FeedSubscription } from './live-updates.ts';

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

/** The transports to the catalog. A test passes its own `fetch`; a page uses the browser's. */
export function catalogTransports(
  options: { baseUrl?: string; fetch?: CatalogFetch } = {},
): Transports {
  const connection = { baseUrl: options.baseUrl ?? API_PATH, fetch: options.fetch };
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

/** A read of one catalog operation, typed by its entry. */
export function catalogRead<Input, Output>(
  host: CatalogHost,
  entry: ReadEntry<Input, Output>,
  input: () => Input,
): ReturnType<typeof createReactiveRead<Input, Output>> {
  return createReactiveRead<Input, Output>(host, entry.name, input);
}

/**
 * The person's change feed, applied to their cache as it arrives. It starts after `version`, the
 * version the page was rendered at, so nothing written between the render and the subscription
 * is missed.
 */
export function changeSubscription(
  host: CatalogHost,
  version: number,
): FeedSubscription & { dispose(): void } {
  let received = 0;
  const subscription = createSubscription<unknown>(
    host,
    catalog['changes.subscribe'].name,
    { fromCursor: String(version) },
    (message) => {
      received += 1;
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
  };
}
