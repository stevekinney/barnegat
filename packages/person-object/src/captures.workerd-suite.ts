// What a capture keeps and what can happen to it, run inside workerd so the tables can be read and
// broken on purpose. The host file is captures.integration.test.ts.
import { describe, expect, test } from 'bun:test';
import { PAGE_SIZE, SCOPES, catalog, type Capture, type Change } from '@barnegat/protocol';
import { evictDurableObject } from '@lostgradient/workerd-testing/runtime';
import { MIGRATIONS } from '../migrations/index.ts';
import { SCHEMA_VERSION_KEY } from './migrations.ts';
import { seedCaptures, seedCapturesInputSchema, type SeedCapturesInput } from './seed-captures.ts';
import { createStore } from './store.ts';
import {
  callerFor,
  counts,
  errorLog,
  follow,
  fresh,
  id,
  inside,
  person,
  restCall,
  rpc,
  rpcResponse,
  type Storage,
} from './testing/inside-person.ts';
import { itemOf, type RpcReply } from './testing/replies.ts';
import { deployed } from './testing/switchable-person.ts';

const seed = (name: string, captures: SeedCapturesInput['captures']): Promise<Capture[]> =>
  inside(
    name,
    (storage) => seedCaptures(storage, seedCapturesInputSchema.parse({ captures })).items,
  );

/** A person who has been served once, so the object is theirs, with these captures. */
async function having(captures: SeedCapturesInput['captures']) {
  const name = fresh('captures');
  await rpc(name, 'inbox.count', {});
  const items = await seed(name, captures);
  const [first] = items;
  if (first === undefined) throw new Error('Nothing was seeded');
  return { name, items, first };
}

const events = (name: string, captureId: string) =>
  inside(name, (storage) =>
    storage.sql
      .exec<{ event: string; version: number; time: string }>(
        'SELECT event, version, time FROM capture_events WHERE capture_id = ? ORDER BY version',
        captureId,
      )
      .toArray(),
  );

const eventNames = async (name: string, captureId: string) =>
  (await events(name, captureId)).map(({ event }) => event);

/** Every row of every table, to show that a refused or repeated call wrote nothing at all. */
const everything = (name: string) =>
  inside(name, (storage) =>
    ['items', 'capture_events', 'drafts', 'settings', 'changes'].map((table) =>
      storage.sql.exec(`SELECT * FROM ${table} ORDER BY 1, 2`).toArray(),
    ),
  );

const newestChange = (name: string): Promise<Change | undefined> =>
  inside(name, (storage) => createStore(storage).changesAfter(0, 10_000).at(-1));

const texts = (reply: RpcReply): string[] =>
  catalog['inbox.list'].output.shape.items.parse(reply.result?.['items']).map(({ text }) => text);

const code = (reply: RpcReply): string | undefined => reply.error?.data.weftCode;

describe('what a capture keeps', () => {
  for (const [label, sent, kept] of [
    ['nothing but words', {}, { note: '', source: 'typed' }],
    ['a note', { note: ' **After** lunch\n' }, { note: ' **After** lunch\n', source: 'typed' }],
    ['the phone', { source: 'phone' }, { note: '', source: 'phone' }],
    ['the keyboard', { source: 'typed' }, { note: '', source: 'typed' }],
  ] as const) {
    test(`${label}: exactly what was sent, and the time`, async () => {
      const name = fresh('keeps');
      const text = '  - Call\n  - [Ana](https://example.com)  ';
      const before = Date.now();
      const saved = itemOf(await rpc(name, 'inbox.capture', { id: id(), text, ...sent }));
      expect(saved).toMatchObject({
        text,
        ...kept,
        state: 'unprocessed',
        closedAt: null,
        skippedAt: null,
        draft: null,
        version: 1,
      });
      expect(Date.parse(saved.capturedAt)).toBeGreaterThanOrEqual(before);
      expect(Date.parse(saved.capturedAt)).toBeLessThanOrEqual(Date.now());
      expect(itemOf(await rpc(name, 'inbox.get', { id: saved.id }))).toEqual(saved);
    });
  }

  test('a client cannot say that something else captured it', async () => {
    const name = fresh('keeps');
    for (const source of ['mcp', 'agent', 'share']) {
      expect(code(await rpc(name, 'inbox.capture', { id: id(), text: 'x', source }))).toBe(
        'InvalidParams',
      );
    }
    expect((await inside(name, counts)).version).toBe(0);
  });

  test('the longest words and note fit in one request, in any script and on every transport', async () => {
    // Three bytes is the most a character takes in UTF-8 for its length in a capture.
    const input = { text: '漢'.repeat(10_000), note: '字'.repeat(10_000) };
    const name = fresh('keeps');
    const overRest = await restCall(name, 'PUT', `/v1/inbox/${id()}`, input);
    expect(overRest.status).toBe(200);
    expect(itemOf(await rpc(name, 'inbox.capture', { id: id(), ...input }))).toMatchObject(input);
  });
});

describe('sending a capture again', () => {
  const words = { text: 'Buy stamps', note: 'the round ones' };
  for (const [label, again, result] of [
    ['with everything the same', { ...words, source: 'typed' }, 'the first'],
    ['with no source, which means typed', words, 'the first'],
    // The page works its source out as it sends, so a phone that was turned names another one.
    ['from a page that now says phone', { ...words, source: 'phone' }, 'the first'],
    ['with other words', { ...words, text: 'Buy envelopes' }, 'refused'],
    ['with another note', { ...words, note: 'the square ones' }, 'refused'],
    ['without the note', { text: words.text }, 'refused'],
  ] as const) {
    test(`${label}: ${result}, and nothing is written`, async () => {
      const name = fresh('again');
      const captureId = id();
      const first = await rpc(name, 'inbox.capture', { id: captureId, ...words, source: 'typed' });
      const before = await everything(name);
      const reply = await rpc(name, 'inbox.capture', { id: captureId, ...again });
      if (result === 'the first') expect(reply.result).toEqual(first.result);
      else expect(code(reply)).toBe('Conflict');
      expect(await everything(name)).toEqual(before);
    });
  }

  test('after the answer was lost and the capture was checked off adds nothing and brings nothing back', async () => {
    const name = fresh('again');
    const input = { id: id(), text: 'Buy stamps' };
    const lost = itemOf(await rpc(name, 'inbox.capture', input));
    await rpc(name, 'inbox.complete', { id: input.id, version: lost.version });
    const before = await everything(name);
    const again = await rpc(name, 'inbox.capture', input);
    expect(itemOf(again).state).toBe('done');
    expect(again.result?.['version']).toBe(1);
    expect(await everything(name)).toEqual(before);
  });
});

const split = (count = 3) => ({
  captures: Array.from({ length: count }, (_, index) => ({ id: id(), text: `Line ${index}` })),
  note: 'from the garden walk',
  source: 'phone',
});
const itemsOf = (reply: RpcReply) => catalog['inbox.split'].output.parse(reply.result).items;

/** As much as one split can hold, in letters that take the most bytes. */
const largestSplit = () => ({
  captures: Array.from({ length: PAGE_SIZE }, () => ({ id: id(), text: '漢'.repeat(200) })),
  note: '字'.repeat(10_000),
  source: 'phone',
});

describe('splitting a text into captures', () => {
  test('saves each in one write, in order, with the note and the source', async () => {
    const name = fresh('split');
    await rpc(name, 'inbox.capture', { id: id(), text: 'Something earlier' });
    const input = split();
    const { frames } = await follow(name);
    await frames.untilReplayComplete();
    const saved = await rpc(name, 'inbox.split', input);
    expect(saved.result?.['version']).toBe(2);
    expect(itemsOf(saved).map(({ id: savedId, text }) => ({ id: savedId, text }))).toEqual(
      input.captures,
    );
    for (const item of itemsOf(saved)) {
      expect(item).toMatchObject({ note: input.note, source: 'phone', version: 2 });
    }
    // One change row names every new capture, and followers hear of it once.
    const event = await frames.nextEvent();
    await frames.close();
    expect(event.json['change']).toMatchObject({
      version: 2,
      kind: 'capture',
      id: input.captures[0]?.id,
      records: input.captures.map((capture) => ({ kind: 'capture', id: capture.id })),
    });
    await rpc(name, 'inbox.capture', { id: id(), text: 'Something later' });
    expect(texts(await rpc(name, 'inbox.list', {}))).toEqual([
      'Something earlier',
      'Line 0',
      'Line 1',
      'Line 2',
      'Something later',
    ]);
  });

  test('the largest split fits in one request on every transport, in any script', async () => {
    const name = fresh('split');
    expect((await restCall(name, 'POST', '/v1/inbox', largestSplit())).status).toBe(200);
    expect(itemsOf(await rpc(name, 'inbox.split', largestSplit()))).toHaveLength(PAGE_SIZE);
  });

  type Split = ReturnType<typeof split>;
  const swapped = ({ captures, ...rest }: Split) => ({ ...rest, captures: captures.toReversed() });
  const table: Array<[label: string, again: (input: Split) => unknown, result: string]> = [
    ['the very same split', (input) => input, 'the first'],
    [
      'the same from a page that now says typed',
      (input) => ({ ...input, source: 'typed' }),
      'the first',
    ],
    ['the same in another order', swapped, 'refused'],
    ['one line fewer', (input) => ({ ...input, captures: input.captures.slice(0, 2) }), 'refused'],
    [
      'the last lines only',
      (input) => ({ ...input, captures: input.captures.slice(1) }),
      'refused',
    ],
    [
      'one line more',
      (input) => ({ ...input, captures: [...input.captures, { id: id(), text: 'New' }] }),
      'refused',
    ],
    [
      'a used id among new ones',
      (input) => ({
        ...input,
        captures: [
          { id: id(), text: 'New' },
          ...input.captures.slice(2),
          { id: id(), text: 'Newer' },
        ],
      }),
      'refused',
    ],
    [
      'other words in one line',
      ({ captures: [first, ...others], ...rest }) => ({
        ...rest,
        captures: [{ ...first, text: 'Other words' }, ...others],
      }),
      'refused',
    ],
    ['another note', (input) => ({ ...input, note: 'another' }), 'refused'],
  ];
  for (const [label, again, result] of table) {
    test(`sent again as ${label}: ${result}, and nothing is written`, async () => {
      const name = fresh('split');
      const input = split();
      const first = await rpc(name, 'inbox.split', input);
      const before = await everything(name);
      const reply = await rpc(name, 'inbox.split', again(input));
      if (result === 'the first') expect(reply.result).toEqual(first.result);
      else expect(code(reply)).toBe('Conflict');
      expect(await everything(name)).toEqual(before);
    });
  }

  test('three racing copies save it once', async () => {
    const name = fresh('split');
    const input = split();
    const replies = await Promise.all([1, 2, 3].map(() => rpc(name, 'inbox.split', input)));
    expect(replies.map((reply) => reply.result?.['version'])).toEqual([1, 1, 1]);
    expect(await inside(name, counts)).toMatchObject({ items: 3, changes: 1, version: 1 });
  });

  test('a failure at its last line saves none of them', async () => {
    const name = fresh('split');
    await rpc(name, 'inbox.count', {});
    const input = split();
    await inside(name, (storage) =>
      storage.sql.exec(
        `CREATE TRIGGER forced_failure BEFORE INSERT ON items WHEN NEW.position = 2
         BEGIN SELECT RAISE(ABORT, 'forced failure'); END`,
      ),
    );
    const { result: failed } = await errorLog(() => rpc(name, 'inbox.split', input));
    expect(code(failed)).toBe('EngineFailure');
    expect(await inside(name, counts)).toMatchObject({ items: 0, changes: 0, version: 0 });
    await inside(name, (storage) => storage.sql.exec('DROP TRIGGER forced_failure'));
    expect((await rpc(name, 'inbox.split', input)).result?.['version']).toBe(1);
  });

  test('a page that ends inside a split starts the next page at its next line', async () => {
    const name = fresh('split');
    await rpc(name, 'inbox.split', split(5));
    await rpc(name, 'inbox.split', split(2));
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = catalog['inbox.list'].output.parse(
        (await rpc(name, 'inbox.list', { limit: 3, cursor })).result,
      );
      expect(page.before).toBe(seen.length);
      seen.push(...page.items.map(({ text }) => text));
      cursor = page.nextCursor ?? undefined;
    } while (cursor !== undefined);
    expect(seen).toEqual(['Line 0', 'Line 1', 'Line 2', 'Line 3', 'Line 4', 'Line 0', 'Line 1']);
    // A page drawn before splits existed names a version alone, which is after all of it.
    expect(texts(await rpc(name, 'inbox.list', { cursor: '1' }))).toEqual(['Line 0', 'Line 1']);
  });
});

type Closing = 'done' | 'clarified' | 'discarded';
const standing = (state: Closing | 'unprocessed') =>
  state === 'unprocessed'
    ? { text: 'Buy stamps' }
    : { text: 'Buy stamps', closed: { state } as const };

describe('checking off, undoing and restoring', () => {
  const table = [
    ['inbox.complete', 'unprocessed', 'done', 'checked-off'],
    ['inbox.reopen', 'done', 'unprocessed', 'undone'],
    ['inbox.restore', 'discarded', 'unprocessed', 'restored'],
  ] as const;

  for (const [operation, from, into, event] of table) {
    test(`${operation} is one write: the capture, one event with its time, one change, one message`, async () => {
      const { name, first } = await having([standing(from)]);
      const before = await inside(name, counts);
      const { frames } = await follow(name);
      await frames.untilReplayComplete();
      const reply = await rpc(name, operation, { id: first.id, version: first.version });
      const item = itemOf(reply);
      const change = await newestChange(name);
      const message = await frames.nextEvent();
      await frames.close();
      expect(item).toMatchObject({ id: first.id, text: first.text, state: into });
      expect(item.version).toBe(before.version + 1);
      expect(item.closedAt).toBe(into === 'done' ? (change?.time ?? '') : null);
      expect(item.capturedAt).toBe(first.capturedAt);
      expect(change).toMatchObject({
        version: item.version,
        kind: 'capture',
        id: first.id,
        records: [{ kind: 'capture', id: first.id }],
      });
      expect((await events(name, first.id)).at(-1)).toEqual({
        event,
        version: item.version,
        time: change?.time ?? '',
      });
      expect(await inside(name, counts)).toMatchObject({
        items: before.items,
        changes: (before.changes ?? 0) + 1,
        version: before.version + 1,
      });
      expect(message.json['change']).toEqual(change);
    });

    test(`${operation} sent three times at once has one effect, and each gets the result`, async () => {
      const { name, first } = await having([standing(from)]);
      const input = { id: first.id, version: first.version };
      const already = (await events(name, first.id)).length;
      const replies = await Promise.all([1, 2, 3].map(() => rpc(name, operation, input)));
      const [one, two, three] = replies.map(itemOf);
      expect(one?.state).toBe(into);
      expect(two).toEqual(one);
      expect(three).toEqual(one);
      expect(await events(name, first.id)).toHaveLength(already + 1);
    });

    for (const broken of ['items', 'capture_events', 'changes'] as const) {
      test(`${operation} that fails while writing ${broken} leaves everything as it was`, async () => {
        const { name, first } = await having([standing(from)]);
        const before = await everything(name);
        const verb = broken === 'items' ? 'UPDATE' : 'INSERT';
        await inside(name, (storage) =>
          storage.sql.exec(
            `CREATE TRIGGER forced_failure BEFORE ${verb} ON ${broken}
             BEGIN SELECT RAISE(ABORT, 'forced failure'); END`,
          ),
        );
        const input = { id: first.id, version: first.version };
        const { result: failed } = await errorLog(() => rpc(name, operation, input));
        expect(code(failed)).toBe('EngineFailure');
        expect(await everything(name)).toEqual(before);
        await inside(name, (storage) => storage.sql.exec('DROP TRIGGER forced_failure'));
        expect(itemOf(await rpc(name, operation, input)).state).toBe(into);
      });
    }
  }

  const refusals: ReadonlyArray<[operation: string, state: Closing, reason: string]> = [
    ['inbox.complete', 'clarified', 'capture-clarified'],
    ['inbox.complete', 'discarded', 'capture-discarded'],
    ['inbox.reopen', 'clarified', 'capture-clarified'],
    ['inbox.reopen', 'discarded', 'capture-discarded'],
    ['inbox.restore', 'clarified', 'capture-clarified'],
    ['inbox.restore', 'done', 'capture-done'],
  ];
  for (const [operation, state, reason] of refusals) {
    test(`${operation} on a ${state} capture is refused with the reason, and nothing is written`, async () => {
      const { name, first } = await having([standing(state)]);
      const before = await everything(name);
      const path = `/v1/inbox/${first.id}/${operation.replace('inbox.', '')}`;
      const response = await restCall(name, 'POST', path, { version: first.version });
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: 'conflict', reason });
      expect(await everything(name)).toEqual(before);
    });
  }

  test('an id nobody has is not found', async () => {
    const { name } = await having([standing('unprocessed')]);
    for (const [operation] of table) {
      expect(code(await rpc(name, operation, { id: id(), version: 1 }))).toBe('NotFound');
    }
  });
});

describe('a call that arrives late', () => {
  // Each row is what the person did, in order, and then a retry of one of those calls that was
  // held up on the way and still names the version it was first sent with.
  type Call = 'inbox.complete' | 'inbox.reopen';
  const table: ReadonlyArray<[label: string, done: Call[], late: number, state: Capture['state']]> =
    [
      ['a tick, once the tick was undone', ['inbox.complete', 'inbox.reopen'], 0, 'unprocessed'],
      [
        'an undo, once the capture was ticked off again',
        ['inbox.complete', 'inbox.reopen', 'inbox.complete'],
        1,
        'done',
      ],
      [
        'the first tick, once it was undone, redone and undone again',
        ['inbox.complete', 'inbox.reopen', 'inbox.complete', 'inbox.reopen'],
        0,
        'unprocessed',
      ],
    ];
  for (const [label, done, late, state] of table) {
    test(`${label}: is refused as stale, and nothing is written`, async () => {
      const { name, first } = await having([standing('unprocessed')]);
      const versions: number[] = [];
      let { version } = first;
      for (const operation of done) {
        versions.push(version);
        ({ version } = itemOf(await rpc(name, operation, { id: first.id, version })));
      }
      const before = await everything(name);
      const reply = await rpc(name, done[late] ?? '', { id: first.id, version: versions[late] });
      expect(code(reply)).toBe('StaleRevision');
      expect(reply.error?.data).toMatchObject({
        expectedRevision: versions[late],
        currentRevision: version,
      });
      expect(await everything(name)).toEqual(before);
      expect(itemOf(await rpc(name, 'inbox.get', { id: first.id })).state).toBe(state);
    });
  }

  test('a tick whose answer was lost is told it worked, though the version it names is old', async () => {
    const { name, first } = await having([standing('unprocessed')]);
    const input = { id: first.id, version: first.version };
    const lost = itemOf(await rpc(name, 'inbox.complete', input));
    expect(itemOf(await rpc(name, 'inbox.complete', input))).toEqual(lost);
  });

  test('two tabs at once: one ticks it off, the other undoes that, and the events agree with the state', async () => {
    const { name, first } = await having([standing('unprocessed')]);
    const ticked = itemOf(
      await rpc(name, 'inbox.complete', { id: first.id, version: first.version }),
    );
    const input = { id: first.id, version: ticked.version };
    const [undone, again] = await Promise.all([
      rpc(name, 'inbox.reopen', input),
      rpc(name, 'inbox.complete', input),
    ]);
    // Whichever lands first, the undo wins: the tick is either a repeat or stale.
    expect(itemOf(undone).state).toBe('unprocessed');
    expect([undefined, 'StaleRevision']).toContain(code(again));
    const { state } = itemOf(await rpc(name, 'inbox.get', { id: first.id }));
    expect(state).toBe('unprocessed');
    expect(await eventNames(name, first.id)).toEqual(['checked-off', 'undone']);
  });
});

/** Five captures, the second of them as given. */
const five = (second: object) =>
  ['one', 'two', 'three', 'four', 'five'].map((text, index) =>
    index === 1 ? { text, ...second } : { text },
  );

describe('a capture that comes back', () => {
  const skippedAt = '2026-12-01T09:00:00.000Z';

  test('from a tick is in its original place, with its skipped mark and its draft', async () => {
    const { name, items } = await having(five({ skippedAt, draft: { stage: 'Details' } }));
    const [, second] = items;
    if (second === undefined) throw new Error('There are five');
    const ticked = itemOf(
      await rpc(name, 'inbox.complete', { id: second.id, version: second.version }),
    );
    expect(ticked.skippedAt).toBe(skippedAt);
    expect(texts(await rpc(name, 'inbox.list', {}))).toEqual(['one', 'three', 'four', 'five']);
    expect((await rpc(name, 'inbox.count', {})).result).toMatchObject({
      unprocessed: 4,
      drafts: 0,
      skipped: 0,
    });
    const undone = itemOf(
      await rpc(name, 'inbox.reopen', { id: second.id, version: ticked.version }),
    );
    expect(undone).toEqual({ ...second, version: undone.version });
    expect(texts(await rpc(name, 'inbox.list', {}))).toEqual([
      'one',
      'two',
      'three',
      'four',
      'five',
    ]);
    expect((await rpc(name, 'inbox.count', {})).result).toMatchObject({
      unprocessed: 5,
      drafts: 1,
      skipped: 1,
    });
  });

  test('from being discarded is where its time puts it, and no longer skipped', async () => {
    const { name, items } = await having(five({ skippedAt, closed: { state: 'discarded' } }));
    const [, second] = items;
    if (second === undefined) throw new Error('There are five');
    const restored = itemOf(
      await rpc(name, 'inbox.restore', { id: second.id, version: second.version }),
    );
    expect(restored).toMatchObject({ state: 'unprocessed', skippedAt: null, closedAt: null });
    expect(texts(await rpc(name, 'inbox.list', {}))).toEqual([
      'one',
      'two',
      'three',
      'four',
      'five',
    ]);
    expect((await rpc(name, 'history.list', {})).result).toMatchObject({ items: [], total: 0 });
  });

  test('keeps its whole past, in order', async () => {
    const { name, first } = await having([standing('discarded')]);
    let { version } = first;
    for (const operation of ['inbox.restore', 'inbox.complete', 'inbox.reopen', 'inbox.complete']) {
      ({ version } = itemOf(await rpc(name, operation, { id: first.id, version })));
    }
    expect(await eventNames(name, first.id)).toEqual([
      'discarded',
      'restored',
      'checked-off',
      'undone',
      'checked-off',
    ]);
  });
});

describe('the Inbox', () => {
  const waiting: SeedCapturesInput['captures'] = [
    { text: 'plain', capturedAt: '2026-11-07T10:00:00.000Z' },
    { text: 'draft', draft: { stage: 'Details', savedAt: '2026-11-09T10:42:00.000Z' } },
    { text: 'skipped', skippedAt: '2026-11-08T08:00:00.000Z' },
    { text: 'both', draft: { stage: 'Meaning' }, skippedAt: '2026-11-08T09:00:00.000Z' },
    { text: 'gone', draft: { stage: 'Meaning' }, closed: { state: 'done' } },
  ];

  test('is narrowed to drafts or to skipped captures, and counts each', async () => {
    const { name, items } = await having(waiting);
    expect(texts(await rpc(name, 'inbox.list', {}))).toEqual(['plain', 'draft', 'skipped', 'both']);
    expect(texts(await rpc(name, 'inbox.list', { filter: 'all' }))).toHaveLength(4);
    expect(texts(await rpc(name, 'inbox.list', { filter: 'drafts' }))).toEqual(['draft', 'both']);
    expect(texts(await rpc(name, 'inbox.list', { filter: 'skipped' }))).toEqual([
      'skipped',
      'both',
    ]);
    expect((await rpc(name, 'inbox.count', {})).result).toMatchObject({
      unprocessed: 4,
      drafts: 2,
      skipped: 2,
      oldestCapturedAt: '2026-11-07T10:00:00.000Z',
      lastClarifiedAt: null,
    });
    expect(items[1]?.draft).toEqual({ stage: 'Details', savedAt: '2026-11-09T10:42:00.000Z' });
    expect(items[2]?.skippedAt).toBe('2026-11-08T08:00:00.000Z');
  });

  test('pages through one filter without skipping or repeating', async () => {
    const { name } = await having(
      Array.from({ length: 7 }, (_, index) =>
        index % 2 === 0
          ? { text: `${index}`, skippedAt: '2026-11-08T08:00:00.000Z' }
          : { text: `${index}` },
      ),
    );
    const first = await rpc(name, 'inbox.list', { filter: 'skipped', limit: 3 });
    expect(texts(first)).toEqual(['0', '2', '4']);
    const cursor = first.result?.['nextCursor'];
    const second = await rpc(name, 'inbox.list', { filter: 'skipped', limit: 3, cursor });
    expect(texts(second)).toEqual(['6']);
    expect(second.result).toMatchObject({ nextCursor: null, before: 3 });
  });

  test('says where the page before starts, unless that is the first', async () => {
    const closed = Array.from({ length: 8 }, (_, index) => ({
      text: `closed ${index}`,
      closed: { state: 'done' as const },
    }));
    const { name } = await having([
      ...Array.from({ length: 8 }, (_, index) => ({ text: `waits ${index}` })),
      ...closed,
    ]);
    const lists: ReadonlyArray<[string, Record<string, unknown>]> = [
      ['inbox.list', {}],
      ['done.list', {}],
      ['history.list', {}],
      ['history.list', { query: 'closed' }],
    ];
    for (const [operation, input] of lists) {
      const read = async (cursor?: unknown) =>
        rpc(name, operation, { ...input, limit: 3, ...(cursor ? { cursor } : {}) });
      const one = await read();
      const two = await read(one.result?.['nextCursor']);
      const three = await read(two.result?.['nextCursor']);
      expect(texts(three)).toHaveLength(2);
      expect(one.result).toMatchObject({ previousCursor: null, before: 0 });
      expect(two.result).toMatchObject({ previousCursor: null, before: 3 });
      expect(texts(await read(three.result?.['previousCursor']))).toEqual(texts(two));
    }
  });

  test('says when a capture was last clarified, and only that', async () => {
    const { name } = await having([
      { text: 'a', closed: { state: 'clarified', at: '2026-11-09T10:00:00.000Z' } },
      { text: 'b', closed: { state: 'clarified', at: '2026-11-07T10:00:00.000Z' } },
      { text: 'c', closed: { state: 'done', at: '2026-11-10T10:00:00.000Z' } },
      { text: 'd', closed: { state: 'discarded', at: '2026-11-11T10:00:00.000Z' } },
    ]);
    expect((await rpc(name, 'inbox.count', {})).result).toMatchObject({
      unprocessed: 0,
      oldestCapturedAt: null,
      lastClarifiedAt: '2026-11-09T10:00:00.000Z',
    });
  });
});

describe('what is done, and capture history', () => {
  const closed: SeedCapturesInput['captures'] = [
    { text: 'Waiting' },
    {
      text: 'Record the **podcast** intro',
      closed: { state: 'done', at: '2026-11-07T10:00:00.000Z' },
    },
    { text: 'ÉCRIRE à Zoë', closed: { state: 'clarified', at: '2026-11-09T10:00:00.000Z' } },
    { text: 'Old Podcast idea', closed: { state: 'discarded', at: '2026-11-08T10:00:00.000Z' } },
    { text: '50% off paint', closed: { state: 'done', at: '2026-11-10T10:00:00.000Z' } },
  ];
  const [record, write, old, paint] = [
    'Record the **podcast** intro',
    'ÉCRIRE à Zoë',
    'Old Podcast idea',
    '50% off paint',
  ];

  test('done is what was checked off or clarified, the last one closed first', async () => {
    const { name } = await having(closed);
    const reply = await rpc(name, 'done.list', {});
    expect(texts(reply)).toEqual([paint, write, record]);
    expect(reply.result).toMatchObject({ total: 3, nextCursor: null });
    const page = catalog['done.list'].output.parse(reply.result);
    expect(page.items.map(({ closedAt }) => closedAt)).toEqual([
      '2026-11-10T10:00:00.000Z',
      '2026-11-09T10:00:00.000Z',
      '2026-11-07T10:00:00.000Z',
    ]);
  });

  const table: ReadonlyArray<[label: string, input: object, found: unknown[]]> = [
    ['everything that left the Inbox', {}, [paint, write, old, record]],
    ['the same with the filter named', { filter: 'all' }, [paint, write, old, record]],
    ['what was clarified', { filter: 'clarified' }, [write]],
    ['what was checked off', { filter: 'done' }, [paint, record]],
    ['what was discarded', { filter: 'discarded' }, [old]],
    ['a word in any case, discarded captures too', { query: 'PODCAST' }, [old, record]],
    ['a word within one filter', { query: 'podcast', filter: 'done' }, [record]],
    ['words the writer made bold', { query: 'the podcast intro' }, [record]],
    ['letters outside English in another case', { query: 'écrire À zOË' }, [write]],
    ['part of a word', { query: 'cast' }, [old, record]],
    ['a percent sign, which is not a wildcard', { query: '%' }, [paint]],
    ['an underscore, which is not one either', { query: '_' }, []],
    ['a quote mark, which ends nothing', { query: "' OR 1=1 --" }, []],
    ['words only an unprocessed capture has', { query: 'waiting' }, []],
    ['a blank search', { query: '  ' }, [paint, write, old, record]],
  ];
  for (const [label, input, found] of table) {
    test(`history finds ${label}`, async () => {
      const { name } = await having(closed);
      const reply = await rpc(name, 'history.list', input);
      expect(texts(reply)).toEqual(found.map(String));
      // Whatever was asked for, an empty answer can be told from an empty history.
      expect(reply.result).toMatchObject({ total: 4, matching: found.length, before: 0 });
    });
  }

  test('both page to the end without skipping or repeating, whatever closes meanwhile', async () => {
    const { name, first } = await having([
      { text: 'Closes while the pages are read' },
      ...Array.from({ length: PAGE_SIZE + 10 }, (_, index) => ({
        text: `Capture ${index}`,
        closed: { state: 'done' as const },
      })),
    ]);
    for (const operation of ['done.list', 'history.list'] as const) {
      const pageOne = catalog[operation].output.parse((await rpc(name, operation, {})).result);
      expect(pageOne.items).toHaveLength(PAGE_SIZE);
      expect(pageOne.total).toBeGreaterThanOrEqual(PAGE_SIZE + 10);
      if (operation === 'done.list') {
        await rpc(name, 'inbox.complete', { id: first.id, version: first.version });
      }
      const pageTwo = catalog[operation].output.parse(
        (await rpc(name, operation, { cursor: pageOne.nextCursor })).result,
      );
      expect(pageTwo.nextCursor).toBeNull();
      // One more closed after the first page was read, and it comes first.
      expect([pageOne.before, pageTwo.before]).toEqual(
        operation === 'done.list' ? [0, PAGE_SIZE + 1] : [0, PAGE_SIZE],
      );
      const seen = [...pageOne.items, ...pageTwo.items].map(({ id: seenId }) => seenId);
      expect(new Set(seen).size).toBe(seen.length);
      expect(seen).toHaveLength(operation === 'done.list' ? PAGE_SIZE + 10 : PAGE_SIZE + 11);
    }
  });

  test('a search pages by what it finds, not by what it passes over', async () => {
    const { name } = await having(
      Array.from({ length: 12 }, (_, index) => ({
        text: index % 3 === 0 ? `keep ${index}` : `drop ${index}`,
        closed: { state: 'done' as const },
      })),
    );
    const one = await rpc(name, 'history.list', { query: 'KEEP', limit: 3 });
    expect(texts(one)).toEqual(['keep 9', 'keep 6', 'keep 3']);
    const cursor = one.result?.['nextCursor'];
    const two = await rpc(name, 'history.list', { query: 'KEEP', limit: 3, cursor });
    expect(texts(two)).toEqual(['keep 0']);
    expect(one.result).toMatchObject({ before: 0, matching: 4 });
    expect(two.result).toMatchObject({ nextCursor: null, before: 3, matching: 4 });
  });
});

describe('a closed capture', () => {
  test('is not found by a caller who may read only open records', async () => {
    const { name, items } = await having([{ text: 'open' }, standing('done')]);
    const reading = (scopes: readonly string[], captureId?: string) =>
      rpcResponse(name, 'inbox.get', { id: captureId }, callerFor(name, scopes)).then(
        async (response) => JSON.stringify(await response.json()),
      );
    const [open, done] = items;
    expect(await reading(['lists:read'], open?.id)).toContain('"text":"open"');
    expect(await reading(['lists:read'], done?.id)).toContain('"NotFound"');
    expect(await reading(['lists:read', 'lists:closed'], done?.id)).toContain('"state":"done"');
    expect(await reading(SCOPES, done?.id)).toContain('"state":"done"');
  });
});

describe('the shortcut setting', () => {
  test('is on until it is turned off, and changing it leaves the others alone', async () => {
    const name = fresh('shortcuts');
    const read = async () => (await rpc(name, 'settings.get', {})).result?.['settings'];
    expect(await read()).toMatchObject({ singleKeyShortcuts: true });
    await rpc(name, 'settings.update', { singleKeyShortcuts: true });
    expect((await inside(name, counts)).version).toBe(0);
    await rpc(name, 'settings.update', { appearance: 'dark', timeZone: 'Europe/London' });
    await rpc(name, 'settings.update', { singleKeyShortcuts: false });
    expect(await read()).toEqual({
      timeZone: 'Europe/London',
      timeZoneKnown: true,
      appearance: 'dark',
      singleKeyShortcuts: false,
    });
    await rpc(name, 'settings.update', { appearance: 'light' });
    expect(await read()).toMatchObject({ singleKeyShortcuts: false, appearance: 'light' });
    const before = await everything(name);
    await rpc(name, 'settings.update', { singleKeyShortcuts: false });
    expect(await everything(name)).toEqual(before);
    await rpc(name, 'settings.update', { singleKeyShortcuts: true });
    expect(await read()).toMatchObject({ singleKeyShortcuts: true });
  });
});

/** Exactly what the Worker before this one runs to save a capture and the settings. */
function writeAsTheOlderWorker(storage: Storage, captureId: string, text: string): void {
  const version = createStore(storage).version() + 1;
  const time = '2026-12-20T09:00:00.000Z';
  storage.sql.exec(
    `INSERT INTO changes (kind, id, time, records) VALUES ('capture', ?, ?, ?)`,
    captureId,
    time,
    JSON.stringify([{ kind: 'capture', id: captureId }]),
  );
  storage.sql.exec(
    `INSERT INTO items (id, kind, state, text, created_at, created_version, version)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    captureId,
    'capture',
    'unprocessed',
    text,
    time,
    version,
    version,
  );
  storage.sql.exec(
    `INSERT INTO settings (id, time_zone, appearance, version) VALUES (1, 'Europe/London', 'dark', ?)
     ON CONFLICT (id) DO UPDATE SET
       time_zone = excluded.time_zone, appearance = excluded.appearance, version = excluded.version`,
    version,
  );
}

describe('records from before this schema', () => {
  test('keep every word, gain the defaults, and work with every operation', async () => {
    const name = fresh('existing');
    const captureId = id();
    const text = '  typed **before**\n';
    deployed.migrations = MIGRATIONS.slice(0, 1);
    try {
      await inside(name, (storage) => {
        expect(storage.kv.get(SCHEMA_VERSION_KEY)).toBe(1);
        writeAsTheOlderWorker(storage, captureId, text);
      });
    } finally {
      deployed.migrations = MIGRATIONS;
    }
    await evictDurableObject(person(name));
    const kept = itemOf(await rpc(name, 'inbox.get', { id: captureId }));
    expect(kept).toEqual({
      id: captureId,
      kind: 'capture',
      state: 'unprocessed',
      text,
      note: '',
      source: 'typed',
      capturedAt: '2026-12-20T09:00:00.000Z',
      closedAt: null,
      skippedAt: null,
      draft: null,
      version: 1,
    });
    expect((await rpc(name, 'settings.get', {})).result?.['settings']).toEqual({
      timeZone: 'Europe/London',
      timeZoneKnown: true,
      appearance: 'dark',
      singleKeyShortcuts: true,
    });

    // Waking again runs nothing again.
    const migrated = await everything(name);
    await evictDurableObject(person(name));
    expect(itemOf(await rpc(name, 'inbox.get', { id: captureId }))).toEqual(kept);
    expect(await everything(name)).toEqual(migrated);
    expect(await inside(name, (storage) => storage.kv.get(SCHEMA_VERSION_KEY))).toBe(
      MIGRATIONS.length,
    );

    // The page's retry of what the older Worker saved is still a retry.
    const again = await rpc(name, 'inbox.capture', { id: captureId, text, source: 'phone' });
    expect(itemOf(again)).toEqual(kept);

    const ticked = itemOf(await rpc(name, 'inbox.complete', { id: captureId, version: 1 }));
    expect(ticked.state).toBe('done');
    expect(texts(await rpc(name, 'done.list', {}))).toEqual([text]);
    await rpc(name, 'inbox.reopen', { id: captureId, version: ticked.version });
    expect(texts(await rpc(name, 'inbox.list', {}))).toEqual([text]);
  });

  test('can still be written by the older Worker while the new one goes out', async () => {
    const name = fresh('existing');
    await rpc(name, 'settings.update', { singleKeyShortcuts: false });
    const captureId = id();
    await inside(name, (storage) =>
      writeAsTheOlderWorker(storage, captureId, 'From the older one'),
    );
    expect(itemOf(await rpc(name, 'inbox.get', { id: captureId }))).toMatchObject({
      note: '',
      source: 'typed',
      closedAt: null,
    });
    // It writes the settings it knows, and leaves the one it doesn't.
    expect((await rpc(name, 'settings.get', {})).result?.['settings']).toMatchObject({
      appearance: 'dark',
      singleKeyShortcuts: false,
    });
  });
});

describe('seeding', () => {
  test('goes through the store: every write has its change row and every closing its event', async () => {
    const { name, items } = await having([
      { text: 'drafted', draft: { stage: 'Details' }, skippedAt: new Date().toISOString() },
      standing('discarded'),
    ]);
    const changes = await inside(name, (storage) => createStore(storage).changesAfter(0, 100));
    expect(changes.map(({ kind }) => kind)).toEqual([
      'capture',
      'capture',
      'draft',
      'capture',
      'capture',
    ]);
    expect(changes[2]?.records.at(1)).toEqual({ kind: 'capture', id: items[0]?.id ?? '' });
    expect((await inside(name, counts)).version).toBe(5);
    expect(await eventNames(name, items[1]?.id ?? '')).toEqual(['discarded']);
  });

  test('with an id that is taken adds nothing', async () => {
    const { name, first } = await having([{ text: 'here' }]);
    const before = await everything(name);
    const outcome = await seed(name, [{ text: 'new' }, { id: first.id, text: 'here' }]).then(
      () => 'added',
      () => 'refused',
    );
    expect(outcome).toBe('refused');
    expect(await everything(name)).toEqual(before);
  });
});
