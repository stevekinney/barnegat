import { describe, expect, test } from 'bun:test';
import { changeEventSchema, reloadEventSchema } from '@barnegat/protocol';
import { createCatalogHost } from '@lostgradient/backchannel-svelte';
import { QueryObserver, type QueryClient } from '@tanstack/svelte-query';

import {
  applyFeedEvent,
  follow,
  readsChangedBy,
  retryDelay,
  versionAfter,
} from './live-updates.ts';
import { createPersonCaches } from './person-cache.ts';

const CAPTURE_ID = '8d6a3c1e-6f0e-4c53-9d1b-0c4f3e2b7a10';

const captureChange = changeEventSchema.parse({
  kind: 'change',
  type: 'change',
  sequence: 42,
  cursor: '42',
  emittedAtMs: 1_797_000_000_000,
  change: {
    version: 42,
    kind: 'capture',
    id: CAPTURE_ID,
    time: '2026-12-22T20:53:26.661Z',
    records: [{ kind: 'capture', id: CAPTURE_ID }],
  },
});

const settingsChange = changeEventSchema.parse({
  ...captureChange,
  change: {
    ...captureChange.change,
    kind: 'settings',
    id: 'settings',
    records: [{ kind: 'settings', id: 'settings' }],
  },
});

const reload = reloadEventSchema.parse({
  kind: 'reload',
  type: 'reload',
  sequence: 4,
  cursor: '4',
  emittedAtMs: 1_797_000_000_000,
});

/** A page for one person: which queries exist, which are on screen, and how often each fetched. */
function page(person = 'person-a', cache: QueryClient = createPersonCaches().for(person)) {
  const fetches = new Map<string, number>();
  const host = createCatalogHost({
    scope: person,
    cache,
    transport: (operation, input) => {
      const name = `${operation} ${JSON.stringify(input)}`;
      fetches.set(name, (fetches.get(name) ?? 0) + 1);
      return Promise.resolve({ operation, input, fetch: fetches.get(name) });
    },
  });
  const options = (operation: string, input: unknown) => ({
    queryKey: host.key(operation, input),
    queryFn: () => host.call(operation, input),
    staleTime: Infinity,
    retry: false,
  });
  return {
    host,
    cache,
    count: (operation: string, input: unknown = {}) =>
      fetches.get(`${operation} ${JSON.stringify(input)}`) ?? 0,
    /** A query a component is showing. */
    async onScreen(operation: string, input: unknown = {}) {
      const observer = new QueryObserver(cache, options(operation, input));
      observer.subscribe(() => {});
      await cache.fetchQuery(options(operation, input));
    },
    /** A query that was read earlier and has no component now. */
    async offScreen(operation: string, input: unknown = {}) {
      await cache.fetchQuery(options(operation, input));
    },
    stale: (operation: string, input: unknown = {}) =>
      cache.getQueryState(host.key(operation, input))?.isInvalidated ?? false,
  };
}

describe('a change on the live feed', () => {
  test('drops every Inbox query, and only those', async () => {
    const tab = page();
    await tab.offScreen('inbox.list');
    await tab.offScreen('inbox.list', { cursor: '50' });
    await tab.offScreen('inbox.get', { id: CAPTURE_ID });
    await tab.offScreen('settings.get');

    expect(await applyFeedEvent(tab.host, captureChange)).toBe('change');

    expect(tab.stale('inbox.list')).toBe(true);
    expect(tab.stale('inbox.list', { cursor: '50' })).toBe(true);
    expect(tab.stale('inbox.get', { id: CAPTURE_ID })).toBe(true);
    expect(tab.stale('settings.get')).toBe(false);
  });

  test('refetches the queries on screen and leaves the rest until they are shown again', async () => {
    const tab = page();
    await tab.onScreen('inbox.list');
    await tab.offScreen('inbox.list', { cursor: '50' });
    await tab.onScreen('settings.get');

    await applyFeedEvent(tab.host, captureChange);

    expect(tab.count('inbox.list')).toBe(2);
    expect(tab.count('inbox.list', { cursor: '50' })).toBe(1);
    expect(tab.count('settings.get')).toBe(1);
    // The one on screen is fresh again; the one off screen stays dropped until something reads it.
    expect(tab.stale('inbox.list')).toBe(false);
    expect(tab.stale('inbox.list', { cursor: '50' })).toBe(true);
  });

  test('of a setting drops the settings query and leaves the Inbox alone', async () => {
    const tab = page();
    await tab.onScreen('inbox.list');
    await tab.onScreen('settings.get');

    await applyFeedEvent(tab.host, settingsChange);

    expect(tab.count('inbox.list')).toBe(1);
    expect(tab.count('settings.get')).toBe(2);
  });

  test('makes a query fetch again when its first answer is still on its way', async () => {
    // The answer on its way may have been read before the change, so it can't be the last word.
    const asked: Array<(answer: unknown) => void> = [];
    const second = Promise.withResolvers<undefined>();
    const cache = createPersonCaches().for('person-a');
    const host = createCatalogHost({
      scope: 'person-a',
      cache,
      transport: () =>
        new Promise((resolve) => {
          const answer = asked.push(resolve);
          if (answer === 2) second.resolve(undefined);
        }),
    });
    const observer = new QueryObserver(cache, {
      queryKey: host.key('inbox.list', {}),
      queryFn: ({ signal }) => host.call('inbox.list', {}, signal),
      staleTime: Infinity,
      retry: false,
    });
    observer.subscribe(() => {});
    expect(asked).toHaveLength(1);

    const applied = applyFeedEvent(host, captureChange);
    await second.promise;
    asked.forEach((answer, index) => {
      answer({ answer: index + 1 });
    });
    await applied;

    expect(asked).toHaveLength(2);
    expect(observer.getCurrentResult().data).toEqual({ answer: 2 });
    expect(cache.getQueryState(host.key('inbox.list', {}))?.isInvalidated).toBe(false);
  });

  test("never touches another person's cache", async () => {
    const caches = createPersonCaches();
    const first = page('person-a', caches.for('person-a'));
    const second = page('person-b', caches.for('person-b'));
    await first.onScreen('inbox.list');
    await second.onScreen('inbox.list');

    await applyFeedEvent(first.host, captureChange);

    expect(first.count('inbox.list')).toBe(2);
    expect(second.count('inbox.list')).toBe(1);
    expect(second.stale('inbox.list')).toBe(false);
  });
});

describe('a reload message', () => {
  test.each([
    ['the reload message', reload],
    ['a message this page cannot read', { type: 'something-newer' }],
    ['a message that is not an object', 'reload'],
  ])('refetches every query on screen for %s', async (_label, message) => {
    const tab = page();
    await tab.onScreen('inbox.list');
    await tab.onScreen('settings.get');
    await tab.offScreen('inbox.get', { id: CAPTURE_ID });

    expect(await applyFeedEvent(tab.host, message)).toBe('reload');

    expect(tab.count('inbox.list')).toBe(2);
    expect(tab.count('settings.get')).toBe(2);
    expect(tab.count('inbox.get', { id: CAPTURE_ID })).toBe(1);
    expect(tab.stale('inbox.get', { id: CAPTURE_ID })).toBe(true);
  });
});

describe('versionAfter', () => {
  test.each([
    ['a change', captureChange, 41, 42],
    ['a change the page already had', captureChange, 50, 50],
    ['a reload message', reload, 3, 4],
    ['a message from a newer server', { type: 'something-new' }, 41, Infinity],
  ])('%s', (_name, message, before, after) => {
    expect(versionAfter(before, message)).toBe(after);
  });
});

describe('readsChangedBy', () => {
  test.each([
    ['capture', ['inbox.list', 'inbox.get', 'inbox.count', 'done.list', 'history.list']],
    ['draft', ['inbox.list', 'inbox.get', 'inbox.count', 'done.list', 'history.list']],
    ['settings', ['settings.get']],
    ['project', []],
    ['constructor', []],
  ])('%s', (kind, reads) => {
    expect(readsChangedBy(kind)).toEqual(reads);
  });
});

describe('person caches', () => {
  test('two people get different caches, and one person keeps theirs', () => {
    const caches = createPersonCaches();
    expect(caches.for('person-a')).not.toBe(caches.for('person-b'));
    expect(caches.for('person-a')).toBe(caches.for('person-a'));
  });

  test("one person's answer is not in the other's cache", () => {
    const caches = createPersonCaches();
    const first = page('person-a', caches.for('person-a'));
    const second = page('person-b', caches.for('person-b'));
    first.cache.setQueryData(first.host.key('inbox.list', {}), { items: ['private'] });
    expect(second.cache.getQueryData(second.host.key('inbox.list', {}))).toBeUndefined();
    expect(second.cache.getQueryData(first.host.key('inbox.list', {}))).toBeUndefined();
  });

  test('a cache belongs to somebody', () => {
    expect(() => createPersonCaches().for('')).toThrow();
  });
});

describe('follow', () => {
  type Outcome = 'ends' | 'fails' | 'delivers, then fails';

  /** Runs `follow` over a scripted run of connections, stopping when the script runs out. */
  async function run(script: readonly Outcome[]) {
    const stop = new AbortController();
    const waits: number[] = [];
    let connections = 0;
    let received = 0;
    await follow(
      {
        get received() {
          return received;
        },
        connect() {
          const outcome = script[connections];
          connections += 1;
          if (connections === script.length) stop.abort();
          if (outcome === 'delivers, then fails') received += 1;
          return outcome === 'ends' ? Promise.resolve() : Promise.reject(new Error('dropped'));
        },
      },
      {
        signal: stop.signal,
        wait: (milliseconds) => {
          waits.push(milliseconds);
          return Promise.resolve();
        },
      },
    );
    return { connections, waits };
  }

  test.each<[string, Outcome[], number[]]>([
    ['connects again after a stream ends', ['ends', 'ends', 'ends'], [1000, 1000]],
    [
      'waits longer after each failure in a row',
      ['fails', 'fails', 'fails', 'ends'],
      [2000, 4000, 8000],
    ],
    [
      'starts over once a connection has worked',
      ['fails', 'fails', 'ends', 'fails', 'ends'],
      [2000, 4000, 1000, 2000],
    ],
    [
      'starts over once a connection has delivered something, even if it then drops',
      ['fails', 'fails', 'delivers, then fails', 'delivers, then fails', 'fails', 'ends'],
      [2000, 4000, 1000, 1000, 2000],
    ],
  ])('%s', async (_label, script, waits) => {
    const result = await run(script);
    expect(result.connections).toBe(script.length);
    expect(result.waits).toEqual(waits);
  });

  test('never connects once it has been stopped', async () => {
    const stop = new AbortController();
    stop.abort();
    let connections = 0;
    await follow(
      { received: 0, connect: () => Promise.resolve(void (connections += 1)) },
      { signal: stop.signal, wait: () => Promise.resolve() },
    );
    expect(connections).toBe(0);
  });

  test.each([
    [0, 1000],
    [1, 2000],
    [4, 16_000],
    [5, 30_000],
    [50, 30_000],
  ])('after %i failures waits %i milliseconds', (failures, delay) => {
    expect(retryDelay(failures)).toBe(delay);
  });
});
