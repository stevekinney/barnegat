// Runs inside workerd, beside the person object, so it can read the object's tables directly and
// break them on purpose. The host file is person.integration.test.ts.
import { describe, expect, spyOn, test } from 'bun:test';
import { env } from 'cloudflare:workers';
import { evictDurableObject, runInDurableObject } from '@lostgradient/workerd-testing/runtime';
import { SCOPES, SERVER_FAULT_HEADER } from '@barnegat/protocol';
import { MIGRATIONS } from '../migrations/index.ts';
import { createChangeFeed } from './change-feed.ts';
import { z } from 'zod';
import { SCHEMA_VERSION_KEY, type Migration } from './migrations.ts';
import type { PersonCaller } from './person.ts';
import {
  CHANGE_FEED_MAXIMUM_AGE_MILLISECONDS,
  CHANGE_FEED_MAXIMUM_ROWS,
  CaptureConflictError,
  createStore,
  type StoreStorage,
} from './store.ts';
import { itemOf, rpcReplySchema, streamOf, type RpcReply } from './testing/replies.ts';
import { readFrames } from './testing/server-sent-events.ts';
import { deployed, type Person } from './testing/switchable-person.ts';

type Storage = StoreStorage & {
  kv: { get(key: string): unknown; put(key: string, value: unknown): void };
};

function isStorage(value: unknown): value is Storage {
  return typeof value === 'object' && value !== null && 'sql' in value && 'kv' in value;
}

function hasPeople(value: unknown): value is { PEOPLE: DurableObjectNamespace<Person> } {
  return typeof value === 'object' && value !== null && 'PEOPLE' in value;
}

if (!hasPeople(env)) throw new Error('The suite needs the PEOPLE binding');
const people = env.PEOPLE;
const person = (name: string) => people.get(people.idFromName(name));

const callerFor = (personId: string, scopes: readonly string[] = SCOPES): PersonCaller => ({
  personId,
  scopes,
  method: 'browser-session',
  requestId: 'suite',
});

/** Run `callback` inside `name`'s object, with its storage. */
function inside<Result>(name: string, callback: (storage: Storage) => Result): Promise<Result> {
  return runInDurableObject(person(name), (_instance: unknown, state) => {
    if (!isStorage(state.storage)) throw new Error("The object's storage has no SQL");
    return callback(state.storage);
  });
}

/** A JSON-RPC call on `name`'s object, answered with the response as the router would get it. */
function rpcResponse(
  name: string,
  method: string,
  params: unknown,
  caller: PersonCaller = callerFor(name),
): Promise<Response> {
  return person(name).serve(
    new Request('https://person.test/jsonrpc', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }),
    caller,
  );
}

async function rpc(name: string, method: string, params: unknown, who = name): Promise<RpcReply> {
  const response = await rpcResponse(name, method, params, callerFor(who));
  return rpcReplySchema.parse(await response.json());
}

/** A REST request to `name`'s object, as that person. */
function restCall(
  name: string,
  method: string,
  path: string,
  body?: unknown,
  requestId = 'suite',
): Promise<Response> {
  return person(name).serve(
    new Request(`https://person.test${path}`, {
      method,
      ...(body === undefined
        ? {}
        : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    }),
    { ...callerFor(name), requestId },
  );
}

async function follow(name: string, fromCursor?: string, requestId = 'suite') {
  const query = fromCursor === undefined ? '' : `?fromCursor=${fromCursor}`;
  const response = await person(name).serve(
    new Request(`https://person.test/v1/subscriptions/changes.subscribe${query}`, {
      headers: { accept: 'text/event-stream' },
    }),
    { ...callerFor(name), requestId },
  );
  return { response, frames: readFrames(streamOf(response)) };
}

const jsonObjectSchema = z.record(z.string(), z.unknown());

/** What the object wrote to the error log while `run` ran: one parsed object for each line. */
async function errorLog<Result>(
  run: () => Promise<Result>,
): Promise<{ result: Result; lines: Array<Record<string, unknown>> }> {
  const written: unknown[] = [];
  const spy = spyOn(console, 'error').mockImplementation((...line: unknown[]) => {
    written.push(line[0]);
  });
  try {
    const result = await run();
    return {
      result,
      lines: written.map((line) => jsonObjectSchema.parse(JSON.parse(String(line)))),
    };
  } finally {
    spy.mockRestore();
  }
}

const counts = (storage: Storage) => ({
  items: storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM items').toArray()[0]?.n,
  settings: storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM settings').toArray()[0]?.n,
  changes: storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM changes').toArray()[0]?.n,
  version: createStore(storage).version(),
});

const tables = (storage: Storage) =>
  storage.sql
    .exec<{ name: string }>(
      `SELECT name FROM sqlite_schema
       WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\'
       ORDER BY name`,
    )
    .toArray()
    .map((row) => row.name);

const columns = (storage: Storage, table: string) =>
  storage.sql
    .exec<{ name: string }>(`SELECT name FROM pragma_table_info('${table}')`)
    .toArray()
    .map((row) => row.name);

let sequence = 0;
/** A fresh object name, so no case sees another's records. */
const fresh = (label: string) => `${label}-${(sequence += 1)}`;
const id = () => crypto.randomUUID();

describe('the schema', () => {
  test('has the three tables and no others', async () => {
    expect(await inside(fresh('schema'), tables)).toEqual(['changes', 'items', 'settings']);
  });

  test('keeps version, kind, id and time for every change, and the records it changed', async () => {
    expect(await inside(fresh('schema'), (storage) => columns(storage, 'changes'))).toEqual([
      'version',
      'kind',
      'id',
      'time',
      'records',
    ]);
  });

  test('keeps no owner column: the object is the owner', async () => {
    const name = fresh('schema');
    const all = await inside(name, (storage) => [
      ...columns(storage, 'items'),
      ...columns(storage, 'settings'),
      ...columns(storage, 'changes'),
    ]);
    expect(all).toEqual(
      [
        ['id', 'kind', 'state', 'text', 'created_at', 'created_version', 'version'],
        ['id', 'time_zone', 'appearance', 'version'],
        ['version', 'kind', 'id', 'time', 'records'],
      ].flat(),
    );
    expect(all.some((column) => /owner|person|user/.test(column))).toBe(false);
  });

  test('records the migration it is at', async () => {
    expect(await inside(fresh('schema'), (storage) => storage.kv.get(SCHEMA_VERSION_KEY))).toBe(
      MIGRATIONS.length,
    );
  });
});

type Write = {
  label: string;
  run: (name: string) => Promise<RpcReply>;
  table: 'items' | 'settings';
};

const writes: Write[] = [
  {
    label: 'a capture',
    run: (name) => rpc(name, 'inbox.capture', { id: id(), text: 'Call the dentist' }),
    table: 'items',
  },
  {
    label: 'a settings change',
    run: (name) => rpc(name, 'settings.update', { timeZone: 'Europe/London' }),
    table: 'settings',
  },
];

describe('one write', () => {
  for (const write of writes) {
    test(`${write.label} changes the record, moves the version by one and adds one change row`, async () => {
      const name = fresh('write');
      await rpc(name, 'inbox.capture', { id: id(), text: 'Something earlier' });
      const before = await inside(name, counts);
      await write.run(name);
      const after = await inside(name, counts);
      expect(after.version).toBe(before.version + 1);
      expect(after.changes).toBe((before.changes ?? 0) + 1);
      expect(after[write.table]).toBe((before[write.table] ?? 0) + 1);
      const newest = await inside(name, (storage) =>
        storage.sql
          .exec<{ version: number }>('SELECT version FROM changes ORDER BY version DESC LIMIT 1')
          .toArray(),
      );
      expect(newest[0]?.version).toBe(after.version);
    });

    for (const failing of ['changes', write.table] as const) {
      test(`${write.label} that fails while writing ${failing} leaves all three as they were`, async () => {
        const name = fresh('failure');
        await rpc(name, 'inbox.capture', { id: id(), text: 'Something earlier' });
        const before = await inside(name, (storage) => {
          storage.sql.exec(
            `CREATE TRIGGER forced_failure BEFORE INSERT ON ${failing}
             BEGIN SELECT RAISE(ABORT, 'forced failure'); END`,
          );
          return counts(storage);
        });
        const outcome = await write.run(name);
        expect(outcome.error).toBeDefined();
        const after = await inside(name, (storage) => {
          storage.sql.exec('DROP TRIGGER forced_failure');
          return counts(storage);
        });
        expect(after).toEqual(before);
        // With the fault gone the same write goes through, at the very next version.
        await write.run(name);
        expect((await inside(name, counts)).version).toBe(before.version + 1);
      });
    }
  }

  test('five writes add exactly five change rows, numbered one after another', async () => {
    const name = fresh('write');
    for (let index = 0; index < 5; index += 1) {
      await rpc(name, 'inbox.capture', { id: id(), text: `Capture ${index}` });
    }
    const versions = await inside(name, (storage) =>
      storage.sql
        .exec<{ version: number }>('SELECT version FROM changes ORDER BY version')
        .toArray()
        .map((row) => row.version),
    );
    expect(versions).toEqual([1, 2, 3, 4, 5]);
  });

  test('saves a capture exactly as typed and reads it back from items', async () => {
    const name = fresh('write');
    const captureId = id();
    const text = '  two  spaces, and a trailing newline\n';
    const saved = await rpc(name, 'inbox.capture', { id: captureId, text });
    expect(saved.result?.['version']).toBe(1);
    const rows = await inside(name, (storage) =>
      storage.sql
        .exec<{ id: string; kind: string; state: string; text: string; version: number }>(
          'SELECT id, kind, state, text, version FROM items',
        )
        .toArray(),
    );
    expect(rows).toEqual([
      { id: captureId, kind: 'capture', state: 'unprocessed', text, version: 1 },
    ]);
  });

  test('saves and reads the time zone', async () => {
    const name = fresh('write');
    const first = await rpc(name, 'settings.get', {});
    expect(first.result?.['settings']).toEqual({
      timeZone: 'America/Los_Angeles',
      timeZoneKnown: false,
      appearance: 'system',
    });
    await rpc(name, 'settings.update', { timeZone: 'Asia/Kolkata' });
    const stored = await inside(name, (storage) =>
      storage.sql.exec<{ time_zone: string }>('SELECT time_zone FROM settings').toArray(),
    );
    expect(stored).toEqual([{ time_zone: 'Asia/Kolkata' }]);
    const read = await rpc(name, 'settings.get', {});
    expect(read.result?.['settings']).toEqual({
      timeZone: 'Asia/Kolkata',
      timeZoneKnown: true,
      appearance: 'system',
    });
  });
});

describe('a repeated write', () => {
  test('with the same id and words returns the first result and writes nothing', async () => {
    const name = fresh('repeat');
    const input = { id: id(), text: 'Buy stamps' };
    const first = await rpc(name, 'inbox.capture', input);
    await rpc(name, 'inbox.capture', { id: id(), text: 'Something later' });
    const before = await inside(name, counts);
    const again = await rpc(name, 'inbox.capture', input);
    expect(again.result).toEqual(first.result);
    expect(again.result?.['version']).toBe(1);
    expect(await inside(name, counts)).toEqual(before);
  });

  test('with the same id and different words is refused and writes nothing', async () => {
    const name = fresh('repeat');
    const captureId = id();
    await rpc(name, 'inbox.capture', { id: captureId, text: 'Buy stamps' });
    const before = await inside(name, counts);
    for (const text of ['Buy envelopes', 'Buy stamps ', 'buy stamps']) {
      const refused = await rpc(name, 'inbox.capture', { id: captureId, text });
      expect(refused.error?.data.weftCode).toBe('Conflict');
      expect(refused.error?.data.httpStatus).toBe(409);
    }
    expect(await inside(name, counts)).toEqual(before);
    const kept = await rpc(name, 'inbox.get', { id: captureId });
    expect(itemOf(kept).text).toBe('Buy stamps');
  });

  test('still returns the first result after its change row has been dropped', async () => {
    const name = fresh('repeat');
    const input = { id: id(), text: 'Buy stamps' };
    const first = await rpc(name, 'inbox.capture', input);
    await inside(name, (storage) => storage.sql.exec('DELETE FROM changes'));
    const again = await rpc(name, 'inbox.capture', input);
    expect(again.result).toEqual(first.result);
  });

  test('two captures racing for one id both get the one saved result', async () => {
    const name = fresh('repeat');
    const input = { id: id(), text: 'Buy stamps' };
    const results = await Promise.all([
      rpc(name, 'inbox.capture', input),
      rpc(name, 'inbox.capture', input),
      rpc(name, 'inbox.capture', input),
    ]);
    expect(results.map((result) => result.result?.['version'])).toEqual([1, 1, 1]);
    expect(await inside(name, counts)).toEqual({ items: 1, settings: 0, changes: 1, version: 1 });
  });

  test('a settings change to what is already set writes nothing', async () => {
    const name = fresh('repeat');
    const first = await rpc(name, 'settings.update', { appearance: 'dark' });
    const before = await inside(name, counts);
    const again = await rpc(name, 'settings.update', { appearance: 'dark' });
    expect(again.result).toEqual(first.result);
    expect(await inside(name, counts)).toEqual(before);
    // The default counts as set, so choosing it on a fresh object is not a write either.
    const other = fresh('repeat');
    await rpc(other, 'settings.update', { appearance: 'system' });
    expect((await inside(other, counts)).version).toBe(0);
  });
});

describe('words that cannot be kept as sent', () => {
  // Half of a surrogate pair is not text. SQLite keeps UTF-8, which cannot write one, so the words
  // read back would differ from the words sent and the same request again would look like another
  // capture taking a used id.
  for (const [label, text] of [
    ['the first half of a pair', 'note \ud83d'],
    ['the second half of a pair', '\ude00 note'],
    ['a pair the wrong way round', 'note \ude00\ud83d'],
  ] as const) {
    test(`${label} is refused on every transport, and nothing is written`, async () => {
      const name = fresh('malformed');
      const captureId = id();
      const before = await inside(name, counts);
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const overRpc = await rpc(name, 'inbox.capture', { id: captureId, text });
        expect(overRpc.error?.data.weftCode).toBe('InvalidParams');
        const overRest = await restCall(name, 'PUT', `/v1/inbox/${captureId}`, { text });
        expect(overRest.status).toBe(400);
        expect(await overRest.json()).toMatchObject({
          error: 'invalid_params',
          issues: [{ path: 'text' }],
        });
      }
      expect(await inside(name, counts)).toEqual(before);
    });
  }

  test('a time zone with half of a pair in it is refused', async () => {
    const name = fresh('malformed');
    const refused = await rpc(name, 'settings.update', { timeZone: 'Asia/Kolkata\ud83d' });
    expect(refused.error?.data.weftCode).toBe('InvalidParams');
    expect((await inside(name, counts)).version).toBe(0);
  });
});

describe('words SQLite could change', () => {
  for (const [label, text] of [
    ['an emoji outside the basic plane', 'note \u{1f600}'],
    ['the replacement character itself', 'note \ufffd'],
    ['a byte order mark', '\ufeffnote'],
    ['a null character', 'a\u0000b'],
    ['a combining mark that is not composed', 'cafe\u0301'],
    ['line endings of three kinds', 'a\r\nb\u2028c\n'],
    ['a noncharacter', 'a\uffffb'],
  ] as const) {
    test(`${label} is read back as sent, and the same words again are a retry`, async () => {
      const name = fresh('exact');
      const captureId = id();
      const first = await restCall(name, 'PUT', `/v1/inbox/${captureId}`, { text });
      expect(first.status).toBe(200);
      const saved = jsonObjectSchema.parse(await first.json());
      const read = await rpc(name, 'inbox.get', { id: captureId });
      expect(itemOf(read).text).toBe(text);
      const stored = await inside(name, (storage) =>
        storage.sql.exec<{ text: string }>('SELECT text FROM items').toArray(),
      );
      expect(stored).toEqual([{ text }]);
      const before = await inside(name, counts);
      const again = await restCall(name, 'PUT', `/v1/inbox/${captureId}`, { text });
      expect(again.status).toBe(200);
      expect(await again.json()).toEqual(saved);
      const overRpc = await rpc(name, 'inbox.capture', { id: captureId, text });
      expect(overRpc.result).toEqual(saved);
      expect(await inside(name, counts)).toEqual(before);
    });
  }
});

describe('the store', () => {
  test('refuses a different capture under a used id with its own error', async () => {
    const outcome = await inside(fresh('store'), (storage) => {
      const store = createStore(storage);
      const captureId = id();
      store.capture({ id: captureId, text: 'one' });
      try {
        store.capture({ id: captureId, text: 'two' });
        return 'accepted';
      } catch (error) {
        return error instanceof CaptureConflictError ? 'conflict' : 'other';
      }
    });
    expect(outcome).toBe('conflict');
  });

  test('pages the Inbox by 50, oldest first, with a cursor that never skips or repeats', async () => {
    const seen = await inside(fresh('store'), (storage) => {
      const store = createStore(storage);
      for (let index = 0; index < 120; index += 1) {
        store.capture({ id: id(), text: `Capture ${index}` });
      }
      const texts: string[] = [];
      const sizes: number[] = [];
      let after: number | undefined;
      for (;;) {
        const page = store.listInbox(after === undefined ? {} : { after });
        sizes.push(page.items.length);
        texts.push(...page.items.map((item) => item.text));
        if (page.nextCursor === null) break;
        after = Number(page.nextCursor);
      }
      return { texts, sizes };
    });
    expect(seen.sizes).toEqual([50, 50, 20]);
    expect(seen.texts).toEqual(Array.from({ length: 120 }, (_, index) => `Capture ${index}`));
  });
});

describe('what the change feed keeps', () => {
  test(`the last ${CHANGE_FEED_MAXIMUM_ROWS} rows`, async () => {
    const kept = await inside(fresh('retention'), (storage) => {
      const store = createStore(storage);
      for (let index = 0; index < CHANGE_FEED_MAXIMUM_ROWS + 5; index += 1) {
        store.capture({ id: id(), text: `Capture ${index}` });
      }
      return { ...counts(storage), oldest: store.oldestKeptVersion() };
    });
    expect(kept.changes).toBe(CHANGE_FEED_MAXIMUM_ROWS);
    expect(kept.oldest).toBe(6);
    expect(kept.version).toBe(CHANGE_FEED_MAXIMUM_ROWS + 5);
    expect(kept.items).toBe(CHANGE_FEED_MAXIMUM_ROWS + 5);
  });

  test('seven days of rows, when that is fewer', async () => {
    const kept = await inside(fresh('retention'), (storage) => {
      let now = Date.UTC(2026, 11, 1);
      const store = createStore(storage, () => now);
      store.capture({ id: id(), text: 'A week and a bit ago' });
      now += CHANGE_FEED_MAXIMUM_AGE_MILLISECONDS - 1000;
      store.capture({ id: id(), text: 'Just inside a week' });
      now += 2000;
      store.capture({ id: id(), text: 'Now' });
      return store.changesAfter(0, 10).map((change) => change.version);
    });
    expect(kept).toEqual([2, 3]);
  });

  test('gives the next write the next version even when every row is gone', async () => {
    const versions = await inside(fresh('retention'), (storage) => {
      const store = createStore(storage);
      store.capture({ id: id(), text: 'one' });
      store.capture({ id: id(), text: 'two' });
      storage.sql.exec('DELETE FROM changes');
      const empty = { version: store.version(), oldest: store.oldestKeptVersion() };
      const next = store.capture({ id: id(), text: 'three' }).version;
      return { empty, next };
    });
    expect(versions).toEqual({ empty: { version: 2, oldest: 3 }, next: 3 });
  });
});

describe('a place in the feed', () => {
  // Versions 1 to 10 were written and 1 to 5 dropped, so the feed holds 6 to 10.
  const cases: Array<[cursor: string, place: unknown]> = [
    ['10', { sequence: 10 }],
    ['7', { sequence: 7 }],
    ['5', { sequence: 5 }],
    ['4', 'gap'],
    ['0', 'gap'],
    ['11', 'gap'],
    ['-1', 'invalid'],
    ['07', 'invalid'],
    ['seven', 'invalid'],
    ['', 'invalid'],
  ];
  for (const [cursor, place] of cases) {
    test(`${JSON.stringify(cursor)} is ${JSON.stringify(place)}`, async () => {
      const located = await inside(fresh('place'), (storage) => {
        const store = createStore(storage);
        for (let index = 0; index < 10; index += 1) store.capture({ id: id(), text: `${index}` });
        storage.sql.exec('DELETE FROM changes WHERE version <= 5');
        return createChangeFeed(store).locate(cursor);
      });
      const found: unknown = located;
      expect(found).toEqual(place);
    });
  }

  test('every cursor is a version that was written', async () => {
    const name = fresh('place');
    for (let index = 0; index < 3; index += 1) {
      await rpc(name, 'inbox.capture', { id: id(), text: `${index}` });
    }
    const { frames } = await follow(name, '0');
    const events = await frames.untilReplayComplete();
    await frames.close();
    const versions = await inside(name, (storage) =>
      storage.sql
        .exec<{ version: number }>('SELECT version FROM changes ORDER BY version')
        .toArray()
        .map((row) => String(row.version)),
    );
    expect(events.map((event) => event.id)).toEqual(versions);
    expect(events.map((event) => event.json['cursor'])).toEqual(versions);
    const listed = await rpc(name, 'changes.list', { after: '1' });
    expect(listed.result?.['cursor']).toBe('3');
  });
});

describe('following the feed', () => {
  test('replays every change after the cursor in order, once, then stays live', async () => {
    const name = fresh('follow');
    for (const text of ['one', 'two', 'three']) {
      await rpc(name, 'inbox.capture', { id: id(), text });
    }
    const { response, frames } = await follow(name, '1');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const replayed = await frames.untilReplayComplete();
    expect(replayed.map((event) => event.id)).toEqual(['2', '3']);
    expect(replayed.map((event) => event.event)).toEqual(['change', 'change']);
    await rpc(name, 'inbox.capture', { id: id(), text: 'four' });
    const live = await frames.nextEvent();
    expect(live.id).toBe('4');
    expect(live.json['change']).toMatchObject({ version: 4 });
    await rpc(name, 'settings.update', { appearance: 'dark' });
    const settings = await frames.nextEvent();
    expect(settings.id).toBe('5');
    expect(settings.json['change']).toMatchObject({ kind: 'settings', id: 'settings' });
    await frames.close();
  });

  test('a write that lands during the replay arrives once, after it', async () => {
    const name = fresh('follow');
    await rpc(name, 'inbox.capture', { id: id(), text: 'one' });
    const [{ frames }] = await Promise.all([
      follow(name, '0'),
      rpc(name, 'inbox.capture', { id: id(), text: 'two' }),
    ]);
    const first = await frames.nextEvent();
    const second = await frames.nextEvent();
    await rpc(name, 'inbox.capture', { id: id(), text: 'three' });
    const third = await frames.nextEvent();
    expect([first.id, second.id, third.id]).toEqual(['1', '2', '3']);
    await frames.close();
  });

  test('with no cursor starts from now', async () => {
    const name = fresh('follow');
    await rpc(name, 'inbox.capture', { id: id(), text: 'before' });
    const { frames } = await follow(name);
    expect(await frames.untilReplayComplete()).toEqual([]);
    await rpc(name, 'inbox.capture', { id: id(), text: 'after' });
    expect((await frames.nextEvent()).id).toBe('2');
    await frames.close();
  });

  test('resumes from the last event id a reconnecting tab sends', async () => {
    const name = fresh('follow');
    for (const text of ['one', 'two', 'three']) {
      await rpc(name, 'inbox.capture', { id: id(), text });
    }
    const response = await person(name).serve(
      new Request('https://person.test/v1/subscriptions/changes.subscribe', {
        headers: { accept: 'text/event-stream', 'last-event-id': '2' },
      }),
      callerFor(name),
    );
    const frames = readFrames(streamOf(response));
    expect((await frames.untilReplayComplete()).map((event) => event.id)).toEqual(['3']);
    await frames.close();
  });

  test('a cursor older than the feed keeps gets one reload, then the rows still kept', async () => {
    const name = fresh('follow');
    for (let index = 0; index < 6; index += 1) {
      await rpc(name, 'inbox.capture', { id: id(), text: `${index}` });
    }
    await inside(name, (storage) => storage.sql.exec('DELETE FROM changes WHERE version <= 4'));
    const { frames } = await follow(name, '2');
    const [reload, ...rest] = await frames.untilReplayComplete();
    expect(reload?.event).toBe('reload');
    expect(reload?.id).toBe('4');
    expect(Object.keys(reload?.json ?? {}).toSorted()).toEqual([
      'cursor',
      'emittedAtMs',
      'kind',
      'sequence',
      'type',
    ]);
    expect(reload?.json).toMatchObject({
      kind: 'reload',
      type: 'reload',
      sequence: 4,
      cursor: '4',
    });
    expect(rest.map((event) => event.id)).toEqual(['5', '6']);
    // The cursor the reload names is a place the feed still holds.
    const resumed = await follow(name, String(reload?.json['cursor']));
    expect((await resumed.frames.untilReplayComplete()).map((event) => event.id)).toEqual([
      '5',
      '6',
    ]);
    await resumed.frames.close();
    await frames.close();
  });

  test('a cursor from one before the oldest row kept is not a reload', async () => {
    const name = fresh('follow');
    for (let index = 0; index < 6; index += 1) {
      await rpc(name, 'inbox.capture', { id: id(), text: `${index}` });
    }
    await inside(name, (storage) => storage.sql.exec('DELETE FROM changes WHERE version <= 4'));
    const { frames } = await follow(name, '4');
    expect((await frames.untilReplayComplete()).map((event) => event.event)).toEqual([
      'change',
      'change',
    ]);
    await frames.close();
  });

  test('a cursor ahead of anything written gets a reload', async () => {
    const name = fresh('follow');
    await rpc(name, 'inbox.capture', { id: id(), text: 'one' });
    const { frames } = await follow(name, '99');
    const [reload, ...rest] = await frames.untilReplayComplete();
    expect(reload?.json).toMatchObject({ type: 'reload', cursor: '0' });
    expect(rest.map((event) => event.id)).toEqual(['1']);
    await frames.close();
  });

  test('listing changes from a dropped place answers reload with where to continue', async () => {
    const name = fresh('follow');
    for (let index = 0; index < 6; index += 1) {
      await rpc(name, 'inbox.capture', { id: id(), text: `${index}` });
    }
    await inside(name, (storage) => storage.sql.exec('DELETE FROM changes WHERE version <= 4'));
    expect((await rpc(name, 'changes.list', { after: '1' })).result).toEqual({
      type: 'reload',
      cursor: '4',
    });
    const page = await rpc(name, 'changes.list', { after: '4', limit: 1 });
    expect(page.result).toMatchObject({ type: 'changes', cursor: '5', more: true });
    const all = await rpc(name, 'changes.list', {});
    expect(all.result).toMatchObject({ type: 'changes', cursor: '6', more: false });
  });

  test('stops sending to a follower that has gone', async () => {
    const name = fresh('follow');
    const { frames } = await follow(name);
    await frames.untilReplayComplete();
    await frames.close();
    // The next write finds nobody listening and still commits.
    const saved = await rpc(name, 'inbox.capture', { id: id(), text: 'nobody is listening' });
    expect(saved.result?.['version']).toBe(1);
  });
});

/** A person whose `items` table has gone, so every read of the Inbox fails in the store. */
async function withoutItems(): Promise<string> {
  const name = fresh('broken');
  await rpc(name, 'inbox.capture', { id: id(), text: 'Something earlier' });
  await inside(name, (storage) => storage.sql.exec('ALTER TABLE items RENAME TO items_elsewhere'));
  return name;
}

describe('a failure inside the object', () => {
  const cause = {
    name: expect.any(String),
    message: expect.stringContaining('no such table: items'),
    stack: expect.any(String),
  };

  test('over JSON-RPC is logged with the request, the operation and the cause, and marked for the Worker', async () => {
    const name = await withoutItems();
    const { result: response, lines } = await errorLog(() =>
      rpcResponse(name, 'inbox.list', {}, { ...callerFor(name), requestId: 'request-rpc' }),
    );
    // JSON-RPC carries the fault inside a 200, so the status alone says nothing went wrong.
    expect(response.status).toBe(200);
    expect(response.headers.get(SERVER_FAULT_HEADER)).toBe('EngineFailure');
    const reply = rpcReplySchema.parse(await response.json());
    expect(reply.error?.data).toMatchObject({ weftCode: 'EngineFailure', httpStatus: 500 });
    expect(reply.error?.message).toBe('internal error');
    expect(lines).toEqual([
      {
        message: 'person object failed',
        level: 'error',
        requestId: 'request-rpc',
        operation: 'inbox.list',
        transport: 'jsonRpcHttp',
        error: cause,
      },
    ]);
  });

  test('over REST is logged with the request, the operation and the cause', async () => {
    const name = await withoutItems();
    const { result: response, lines } = await errorLog(() =>
      restCall(name, 'GET', '/v1/inbox', undefined, 'request-rest'),
    );
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'internal_error' });
    expect(lines).toEqual([
      {
        message: 'person object failed',
        level: 'error',
        requestId: 'request-rest',
        operation: 'inbox.list',
        transport: 'http-rest',
        error: cause,
      },
    ]);
  });

  test('with words that sound like a refusal is still a failure, and its log has none of what was typed', async () => {
    for (const words of ['record not found', 'it already exists', 'storage timeout']) {
      const name = fresh('broken');
      await inside(name, (storage) =>
        storage.sql.exec(
          `CREATE TRIGGER forced_failure BEFORE INSERT ON items
           BEGIN SELECT RAISE(ABORT, '${words}'); END`,
        ),
      );
      const captureId = id();
      const text = 'PRIVATE WORDS';
      const overRest = await errorLog(() =>
        restCall(name, 'PUT', `/v1/inbox/${captureId}`, { text }, 'request-rest'),
      );
      expect(overRest.result.status).toBe(500);
      expect(await overRest.result.json()).toEqual({ error: 'internal_error' });
      const overRpc = await errorLog(() =>
        rpcResponse(name, 'inbox.capture', { id: captureId, text }),
      );
      const reply = rpcReplySchema.parse(await overRpc.result.json());
      expect(reply.error?.data).toMatchObject({ weftCode: 'EngineFailure', httpStatus: 500 });
      for (const { lines } of [overRest, overRpc]) {
        expect(lines).toHaveLength(1);
        expect(lines[0]).toMatchObject({
          level: 'error',
          operation: 'inbox.capture',
          error: { message: expect.stringContaining(words) },
        });
        expect(JSON.stringify(lines)).not.toContain(text);
        expect(JSON.stringify(lines)).not.toContain(captureId);
      }
    }
  });

  test('that is an answer the operation may not give is logged, though nothing was thrown', async () => {
    const name = fresh('broken');
    await rpc(name, 'settings.update', { appearance: 'dark' });
    // The person's version is read from here. A version below zero fits no operation's output.
    await inside(name, (storage) =>
      storage.sql.exec(`UPDATE sqlite_sequence SET seq = -1 WHERE name = 'changes'`),
    );
    const { result: response, lines } = await errorLog(() =>
      rpcResponse(name, 'settings.get', {}, { ...callerFor(name), requestId: 'request-output' }),
    );
    expect(response.headers.get(SERVER_FAULT_HEADER)).toBe('EngineFailure');
    const reply = rpcReplySchema.parse(await response.json());
    expect(reply.error?.data.weftCode).toBe('EngineFailure');
    expect(lines).toEqual([
      {
        message: 'person object failed',
        level: 'error',
        requestId: 'request-output',
        path: '/jsonrpc',
        status: 200,
        fault: 'EngineFailure',
        detail: 'internal error',
      },
    ]);
    const overRest = await errorLog(() =>
      restCall(name, 'GET', '/v1/settings', undefined, 'request-output-rest'),
    );
    expect(overRest.result.status).toBe(500);
    expect(overRest.lines).toEqual([
      {
        message: 'person object failed',
        level: 'error',
        requestId: 'request-output-rest',
        path: '/v1/settings',
        status: 500,
      },
    ]);
  });

  test('in a feed that has already started is logged, and the follower is told only that it failed', async () => {
    const name = fresh('broken');
    await rpc(name, 'inbox.capture', { id: id(), text: 'PRIVATE WORDS' });
    await inside(name, (storage) => storage.sql.exec(`UPDATE changes SET records = 'not json'`));
    const { result: frame, lines } = await errorLog(async () => {
      const { response, frames } = await follow(name, '0', 'request-feed');
      expect(response.status).toBe(200);
      expect(response.headers.get(SERVER_FAULT_HEADER)).toBeNull();
      for (;;) {
        const next = await frames.next();
        if (next.event === 'error') return next;
      }
    });
    expect(JSON.parse(frame.data)).toMatchObject({ code: 'EngineFailure' });
    expect(lines).toEqual([
      {
        message: 'person object failed',
        level: 'error',
        requestId: 'request-feed',
        operation: 'changes.subscribe',
        transport: 'http-rest',
        error: { name: 'SyntaxError', message: expect.any(String), stack: expect.any(String) },
      },
    ]);
  });

  test('is not what a refusal is: nothing is logged and nothing is marked', async () => {
    const name = fresh('refused');
    const captureId = id();
    await rpc(name, 'inbox.capture', { id: captureId, text: 'Buy stamps' });
    const { result: responses, lines } = await errorLog(() =>
      Promise.all([
        rpcResponse(name, 'inbox.get', { id: id() }),
        rpcResponse(name, 'inbox.capture', { id: captureId, text: 'Buy envelopes' }),
        rpcResponse(name, 'inbox.capture', { id: 'not an id', text: 'Buy stamps' }),
        rpcResponse(name, 'inbox.list', {}, callerFor(name, [])),
        rpcResponse(name, 'inbox.nothing', {}),
        rpcResponse(name, 'inbox.list', {}),
        restCall(name, 'GET', `/v1/inbox/${id()}`),
        restCall(name, 'PUT', `/v1/inbox/${captureId}`, { text: 'Buy envelopes' }),
        restCall(name, 'GET', '/v1/nowhere'),
      ]),
    );
    expect(responses.map((response) => response.status)).toEqual([
      200, 200, 200, 200, 200, 200, 404, 409, 404,
    ]);
    for (const response of responses) expect(response.headers.get(SERVER_FAULT_HEADER)).toBeNull();
    expect(lines).toEqual([]);
  });
});

describe('ownership', () => {
  test("an object answers only the person it belongs to, and says 'not found' to anyone else", async () => {
    const name = fresh('owner');
    const captureId = id();
    await rpc(name, 'inbox.capture', { id: captureId, text: 'Mine' });
    const stranger = await person(name).serve(
      new Request(`https://person.test/v1/inbox/${captureId}`),
      callerFor('someone-else'),
    );
    expect(stranger.status).toBe(404);
    expect(await stranger.text()).toBe('{"error":"not_found"}');
    const nobody = await person(name).serve(
      new Request(`https://person.test/v1/inbox/${captureId}`),
      callerFor(''),
    );
    expect(nobody.status).toBe(404);
    const owner = await person(name).serve(
      new Request(`https://person.test/v1/inbox/${captureId}`),
      callerFor(name),
    );
    expect(owner.status).toBe(200);
  });

  test('an object nobody has claimed is not claimed by a caller with no person', async () => {
    const name = fresh('owner');
    const nobody = await person(name).serve(
      new Request('https://person.test/v1/inbox'),
      callerFor(''),
    );
    expect(nobody.status).toBe(404);
    const owner = await person(name).serve(
      new Request('https://person.test/v1/inbox'),
      callerFor(name),
    );
    expect(owner.status).toBe(200);
  });
});

describe('migrations', () => {
  const addNote: Migration = {
    version: MIGRATIONS.length + 1,
    name: 'add-note',
    statements: ['ALTER TABLE items ADD COLUMN note TEXT'],
  };
  const broken: Migration = {
    version: MIGRATIONS.length + 1,
    name: 'broken',
    statements: ['CREATE TABLE half_made (id TEXT) STRICT', 'CREATE TABLE never_made ('],
  };

  test('the first request after a deploy with a new migration finds the new schema', async () => {
    const name = fresh('migration');
    const captureId = id();
    await rpc(name, 'inbox.capture', { id: captureId, text: 'Written before the deploy' });
    expect(await inside(name, (storage) => columns(storage, 'items'))).not.toContain('note');

    deployed.migrations = [...MIGRATIONS, addNote];
    try {
      await evictDurableObject(person(name));
      const kept = await rpc(name, 'inbox.get', { id: captureId });
      expect(itemOf(kept).text).toBe('Written before the deploy');
      const after = await inside(name, (storage) => ({
        columns: columns(storage, 'items'),
        tables: tables(storage),
        version: storage.kv.get(SCHEMA_VERSION_KEY),
      }));
      // Only something added: every column and table from before is still there.
      expect(after.columns).toEqual([
        'id',
        'kind',
        'state',
        'text',
        'created_at',
        'created_version',
        'version',
        'note',
      ]);
      expect(after.tables).toEqual(['changes', 'items', 'settings']);
      expect(after.version).toBe(addNote.version);
    } finally {
      deployed.migrations = MIGRATIONS;
    }

    // The Worker from before the deploy still works against the newer schema.
    await evictDurableObject(person(name));
    const older = await rpc(name, 'inbox.capture', {
      id: id(),
      text: 'Written by the older Worker',
    });
    expect(older.result?.['version']).toBe(2);
    expect(await inside(name, (storage) => storage.kv.get(SCHEMA_VERSION_KEY))).toBe(
      addNote.version,
    );
  });

  test('a migration that fails midway leaves the schema as it was', async () => {
    const name = fresh('migration');
    await rpc(name, 'inbox.capture', { id: id(), text: 'Written before the deploy' });
    deployed.migrations = [...MIGRATIONS, broken];
    let failure: unknown;
    try {
      await evictDurableObject(person(name));
      await rpc(name, 'inbox.list', {});
    } catch (error) {
      failure = error;
    } finally {
      deployed.migrations = MIGRATIONS;
    }
    expect(failure).toBeDefined();
    const after = await inside(name, (storage) => ({
      tables: tables(storage),
      schemaVersion: storage.kv.get(SCHEMA_VERSION_KEY),
      ...counts(storage),
    }));
    expect(after.tables).toEqual(['changes', 'items', 'settings']);
    expect(after.schemaVersion).toBe(MIGRATIONS.length);
    expect(after.items).toBe(1);
    expect(after.changes).toBe(1);
  });
});
