/**
 * The change feed: every write to a person's records, replayed from a place and then live.
 *
 * The feed reads the `changes` table, so what a subscriber replays is exactly what was committed.
 * A cursor is the person's version. A subscriber that asks for a place the table no longer holds
 * missed writes that cannot be replayed; it gets one `reload` message telling it to re-read
 * everything, and then the feed carries on from the oldest row kept.
 *
 * @module change-feed
 */

import {
  createReplayLiveFeed,
  type ReplayLiveFeed,
  type ReplayLiveFeedBackend,
} from '@lostgradient/backchannel';
import type { Change, ChangeEvent, FeedEvent, ReloadEvent } from '@barnegat/protocol';
import type { Store } from './store.ts';

const CURSOR_PATTERN = /^(?:0|[1-9]\d{0,15})$/;

/** How many rows one replay query reads. */
const REPLAY_PAGE_SIZE = 100;

export type ChangeFeed = {
  readonly feed: ReplayLiveFeed<FeedEvent>;
  /** Send a committed change to everyone following live. */
  publish(change: Change): void;
  /** How many subscribers are following live. */
  followers(): number;
  /**
   * Where `cursor` stands: a version to continue after, `gap` when writes after it were dropped
   * (or it is ahead of anything written), or `invalid` when it is not a cursor at all.
   */
  locate(cursor: string): { sequence: number } | 'gap' | 'invalid';
};

/** A version as a cursor. */
export function cursorOf(version: number): string {
  return String(Math.max(version, 0));
}

export function changeEvent(change: Change, emittedAtMs: number): ChangeEvent {
  return {
    kind: 'change',
    type: 'change',
    sequence: change.version,
    cursor: cursorOf(change.version),
    emittedAtMs,
    change,
  };
}

export function createChangeFeed(store: Store, now: () => number = Date.now): ChangeFeed {
  const listeners = new Set<(event: FeedEvent) => void>();

  function locate(cursor: string): { sequence: number } | 'gap' | 'invalid' {
    if (!CURSOR_PATTERN.test(cursor)) return 'invalid';
    const sequence = Number(cursor);
    if (!Number.isSafeInteger(sequence)) return 'invalid';
    // Ahead of the last write: this cursor came from other data, so nothing it saw can be trusted.
    if (sequence > store.version()) return 'gap';
    // Behind the oldest row kept: the writes in between are gone.
    if (sequence < store.oldestKeptVersion() - 1) return 'gap';
    return { sequence };
  }

  const backend: ReplayLiveFeedBackend<FeedEvent> = {
    async *replay({ afterSequence }) {
      let after = afterSequence;
      for (;;) {
        const page = store.changesAfter(after, REPLAY_PAGE_SIZE);
        for (const change of page) yield changeEvent(change, now());
        const last = page.at(-1);
        if (page.length < REPLAY_PAGE_SIZE || !last) return;
        after = last.version;
      }
    },
    snapshotTailSequence: async () => store.version(),
    snapshotFirstRetainedSequence: async () => store.oldestKeptVersion(),
    subscribeLive(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    decodeCursor: locate,
    encodeCursor: cursorOf,
    createGapEnvelope: ({ firstRetainedSequence, continuationCursor }): ReloadEvent => ({
      kind: 'reload',
      type: 'reload',
      sequence: firstRetainedSequence - 1,
      cursor: continuationCursor,
      emittedAtMs: now(),
    }),
  };

  return {
    feed: createReplayLiveFeed(backend),
    publish(change) {
      const event = changeEvent(change, now());
      // A listener may stop following while it is being told, so the set is copied first.
      for (const listener of Array.from(listeners)) listener(event);
    },
    followers: () => listeners.size,
    locate,
  };
}
