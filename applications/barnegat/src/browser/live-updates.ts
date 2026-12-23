// What a page does with the live feed. A change drops the queries that read what changed, and the
// ones on screen fetch again. A reload message, sent when the tab's cursor is older than the feed
// keeps, drops everything.
import { READS_BY_CHANGE_KIND, feedEventSchema } from '@barnegat/protocol';
import type { CatalogHost } from '@lostgradient/backchannel-svelte';

/** The parts of a catalog host the feed needs. */
export type FeedHost = Pick<CatalogHost, 'cache' | 'key'>;

/** The operations whose answers a change of this kind makes stale. */
export function readsChangedBy(kind: string): readonly string[] {
  return Object.entries(READS_BY_CHANGE_KIND).find(([changed]) => changed === kind)?.[1] ?? [];
}

/**
 * Applies one message from the feed to the person's cache, and says what it was once the queries
 * on screen have their new answers. A message this page can't read came from a newer server, so
 * the page fetches everything again as it would after a reload message.
 */
export async function applyFeedEvent(
  host: FeedHost,
  message: unknown,
): Promise<'change' | 'reload'> {
  const event = feedEventSchema.safeParse(message);
  if (!event.success || event.data.type === 'reload') {
    // Every key the host makes starts with the same two parts: its name and the person.
    await drop(host, host.key('', undefined).slice(0, 2));
    return 'reload';
  }
  await Promise.all(
    readsChangedBy(event.data.change.kind).map((operation) =>
      // The third part of a key is the operation, and the fourth its input: this drops every input.
      drop(host, host.key(operation, undefined).slice(0, 3)),
    ),
  );
  return 'change';
}

/**
 * Drops the queries under `queryKey`, so the ones on screen fetch again. A fetch already on its
 * way is cancelled first: it may have been answered before the change this message is about, and
 * a query that is still waiting for its first answer would otherwise keep that answer as fresh.
 */
async function drop(host: FeedHost, queryKey: readonly unknown[]): Promise<void> {
  await host.cache.cancelQueries({ queryKey });
  await host.cache.invalidateQueries({ queryKey });
}

/**
 * The person's version a page has heard of, once `message` arrives. After a message it can't read
 * the page can't tell, so every answer it is given from then on counts as older.
 */
export function versionAfter(version: number, message: unknown): number {
  const event = feedEventSchema.safeParse(message);
  return event.success ? Math.max(version, event.data.sequence) : Infinity;
}

const FIRST_RETRY_MILLISECONDS = 1000;
const LONGEST_RETRY_MILLISECONDS = 30_000;

/** How long to wait before connecting again, after this many failures in a row. */
export function retryDelay(failures: number): number {
  return Math.min(
    LONGEST_RETRY_MILLISECONDS,
    FIRST_RETRY_MILLISECONDS * 2 ** Math.max(0, failures),
  );
}

/** A subscription to the feed that can connect again from where it stopped. */
export interface FeedSubscription {
  /** Settles when the connection is over: resolves if the server ended it, rejects if it broke. */
  connect(): Promise<void>;
  /** How many messages it has received, over every connection. */
  readonly received: number;
}

export interface FollowOptions {
  /** Stops following. */
  readonly signal: AbortSignal;
  /** Waits, and returns early when the signal fires. */
  readonly wait: (milliseconds: number, signal: AbortSignal) => Promise<void>;
}

/**
 * Keeps a subscription connected until the signal fires. A stream ends when the server closes it,
 * the network drops or the tab sleeps; each time the subscription connects again from the last
 * event it saw, so nothing in between is missed. A connection that delivered something worked,
 * however it ended, so only connections that delivered nothing make the next wait longer.
 */
export async function follow(
  subscription: FeedSubscription,
  { signal, wait }: FollowOptions,
): Promise<void> {
  let failures = 0;
  while (!signal.aborted) {
    const before = subscription.received;
    try {
      await subscription.connect();
      failures = 0;
    } catch {
      failures = subscription.received > before ? 0 : failures + 1;
    }
    if (signal.aborted) return;
    await wait(retryDelay(failures), signal);
  }
}

/** A wait for a browser: a timer that the signal cuts short. */
export function waitInBrowser(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, milliseconds);
    signal.addEventListener('abort', finish, { once: true });
  });
}
