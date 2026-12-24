// Drives the person object from outside, over each transport, as a client would. Every catalog
// operation has a row in the tables below: its schema, its access and what a second person sees.
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { startWorker, type RunningWorker } from '@lostgradient/workerd-testing';
import {
  OPERATION_NAMES,
  PAGE_SIZE,
  SCOPES,
  catalog,
  requiredScope,
  unaryEntries,
  type OperationName,
  type UnaryOperationName,
} from '@barnegat/protocol';
import type { FaultCode } from '@lostgradient/backchannel';
import { z } from 'zod';
import {
  DEVELOPMENT_SEED_PATH,
  seedCapturesOutputSchema,
  type SeedCapturesInput,
} from './seed-captures.ts';
import { errorOf, itemOf, rpcReplySchema, streamOf, type RpcReply } from './testing/replies.ts';
import { readFrames } from './testing/server-sent-events.ts';

const ORIGIN = 'https://tasks.example.test';
const EVERY_SCOPE = SCOPES.join(' ');

let worker: RunningWorker;

beforeAll(async () => {
  worker = await startWorker({
    entry: new URL('./testing/harness-worker.ts', import.meta.url).pathname,
    durableObjects: { PEOPLE: { className: 'Person', useSQLite: true } },
    bindings: { PUBLIC_ORIGIN: ORIGIN, ENVIRONMENT: 'development' },
  });
});

afterAll(async () => {
  await worker.dispose();
});

type Caller = { person: string; scopes?: string };

let sequence = 0;
/** A person nobody else in this file uses. */
const somebody = (): string => `person-${(sequence += 1)}`;
const newId = (): string => crypto.randomUUID();

async function send(
  caller: Caller,
  path: string,
  init: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<Response> {
  return raw(caller, path, {
    method: init.method ?? 'GET',
    headers: {
      ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
      ...init.headers,
    },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
}

/** Miniflare answers with its own Response class; the tests read it through the standard one. */
async function raw(
  caller: Caller,
  path: string,
  init: { method: string; headers: Record<string, string>; body?: string },
): Promise<Response> {
  const response = await worker.dispatchFetch(`${ORIGIN}${path}`, {
    ...init,
    headers: {
      'x-harness-person': caller.person,
      'x-harness-scopes': caller.scopes ?? EVERY_SCOPE,
      ...init.headers,
    },
  });
  return new Response(response.body, {
    status: response.status,
    headers: [...response.headers],
  });
}

async function rpc(caller: Caller, method: string, params: unknown): Promise<RpcReply> {
  const response = await send(caller, '/jsonrpc', {
    method: 'POST',
    body: { jsonrpc: '2.0', id: 1, method, params },
  });
  expect(response.status).toBe(200);
  return rpcReplySchema.parse(await response.json());
}

const seedRequest = (caller: Caller, body: unknown) =>
  send(caller, DEVELOPMENT_SEED_PATH, { method: 'POST', body });

/** Adds one capture in any state, and returns the input that names it as it stands. */
async function seeded(person: string, closed?: SeedCapturesInput['captures'][number]['closed']) {
  const input: SeedCapturesInput = { captures: [{ text: 'Seeded', closed }] };
  const response = await seedRequest({ person }, input);
  const [item] = seedCapturesOutputSchema.parse(await response.json()).items;
  if (item === undefined) throw new Error('Nothing was seeded');
  return { id: item.id, version: item.version };
}

/** A value as a client would write it into a URL. */
const written = (value: unknown): string =>
  typeof value === 'string' ? value : JSON.stringify(value);

/** The REST request that carries `input` to a unary operation, built from its catalog entry. */
function restRequest(name: UnaryOperationName, input: Record<string, unknown>) {
  const route = catalog[name].rest;
  let path: string = route.path;
  const query = new URLSearchParams();
  const body: Record<string, unknown> = {};
  const known = new Set(Object.keys(route.sources));
  for (const [field, source] of Object.entries(route.sources)) {
    const value = input[field];
    if (source.in === 'path') {
      path = path.replace(`:${source.name}`, encodeURIComponent(written(value)));
    } else if (value === undefined) continue;
    else if (source.in === 'query') query.set(source.name, written(value));
    else body[source.name] = value;
  }
  // A field the route does not know travels where a client would put it.
  for (const [field, value] of Object.entries(input)) {
    if (known.has(field)) continue;
    if (route.method === 'GET') query.set(field, written(value));
    else body[field] = value;
  }
  const search = query.size > 0 ? `?${query.toString()}` : '';
  return {
    path: `${path}${search}`,
    init: route.method === 'GET' ? {} : { method: route.method, body },
  };
}

async function rest(caller: Caller, name: UnaryOperationName, input: Record<string, unknown>) {
  const { path, init } = restRequest(name, input);
  return send(caller, path, init);
}

function subscribe(caller: Caller, input: Record<string, string> = {}) {
  const query = new URLSearchParams(input);
  const search = query.size > 0 ? `?${query.toString()}` : '';
  return send(caller, `/v1/subscriptions/changes.subscribe${search}`, {
    headers: { accept: 'text/event-stream' },
  });
}

const isUnary = (name: OperationName): name is UnaryOperationName => catalog[name].kind === 'unary';

type OperationCase = {
  /** Input the operation accepts for a person who has captured `captureId`. */
  valid: (captureId: string) => Record<string, unknown>;
  /** Inputs its schema refuses. */
  invalid: ReadonlyArray<Record<string, unknown>>;
  /** What a second person gets when they send the first person's valid input. */
  secondPerson: (reply: RpcReply, captureId: string) => void;
  /** Each fault the entry declares, with the input that triggers it. */
  faults: Partial<
    Record<
      FaultCode,
      (
        captureId: string,
        person: string,
      ) => Record<string, unknown> | Promise<Record<string, unknown>>
    >
  >;
};

/** What a second person gets for an operation on one record: the answer for an id nobody has. */
const notTheirs = (reply: RpcReply): void => {
  expect(reply.error?.data).toMatchObject({ weftCode: 'NotFound', httpStatus: 404 });
};

/** Checking off, undoing that and restoring take the same input and answer the same faults. */
const captureChange = (refusedWhen: 'discarded' | 'done'): OperationCase => ({
  valid: (captureId) => ({ id: captureId, version: 1 }),
  invalid: [
    { id: 'not-an-id', version: 1 },
    { id: newId() },
    { id: newId(), version: 0 },
    { id: newId(), version: 1, state: 'done' },
  ],
  secondPerson: notTheirs,
  faults: {
    NotFound: () => ({ id: newId(), version: 1 }),
    Conflict: (_captureId, person) => seeded(person, { state: refusedWhen }),
    // The capture has moved on since the version this names.
    StaleRevision: async (_captureId, person) => ({
      ...(await seeded(person, { state: 'clarified' })),
      version: 1,
    }),
  },
});

const emptyClosedPage = {
  items: [],
  nextCursor: null,
  previousCursor: null,
  before: 0,
  total: 0,
  version: 0,
};
const EMPTY_COUNT = {
  unprocessed: 0,
  drafts: 0,
  skipped: 0,
  oldestCapturedAt: null,
  lastClarifiedAt: null,
  version: 0,
};

const cases: Record<OperationName, OperationCase> = {
  'inbox.capture': {
    valid: () => ({ id: newId(), text: 'Call the dentist' }),
    invalid: [{ id: 'not-an-id', text: 'x' }, { id: newId(), text: '   ' }, { id: newId() }],
    // Ids belong to a person: the same id is a new record of the second person's own.
    secondPerson: (reply) => expect(reply.result?.['version']).toBe(1),
    faults: { Conflict: (captureId) => ({ id: captureId, text: 'Different words' }) },
  },
  'inbox.split': {
    valid: () => ({
      captures: [
        { id: newId(), text: 'Buy stamps' },
        { id: newId(), text: 'Call Ana' },
      ],
    }),
    invalid: [
      {},
      { captures: [] },
      { captures: [{ id: newId(), text: 'Only one' }] },
      { captures: 'Buy stamps' },
    ],
    secondPerson: (reply) => expect(reply.result?.['version']).toBe(1),
    faults: {
      Conflict: (captureId) => ({
        captures: [
          { id: newId(), text: 'New' },
          { id: captureId, text: 'Under a used id' },
        ],
      }),
    },
  },
  'inbox.complete': captureChange('discarded'),
  'inbox.reopen': captureChange('discarded'),
  'inbox.restore': captureChange('done'),
  'done.list': {
    valid: () => ({}),
    invalid: [{ limit: 0 }, { cursor: '41' }, { owner: 'someone' }],
    secondPerson: (reply) => expect(reply.result).toEqual(emptyClosedPage),
    faults: {},
  },
  'history.list': {
    valid: () => ({ filter: 'all', query: 'first person' }),
    invalid: [
      { filter: 'unprocessed' },
      { query: 'a'.repeat(201) },
      { cursor: '41' },
      { owner: 'someone' },
    ],
    secondPerson: (reply) => expect(reply.result).toEqual({ ...emptyClosedPage, matching: 0 }),
    faults: {},
  },
  'inbox.count': {
    valid: () => ({}),
    invalid: [{ limit: 1 }, { person: 'someone' }],
    secondPerson: (reply) => expect(reply.result).toEqual(EMPTY_COUNT),
    faults: {},
  },
  'inbox.get': {
    valid: (captureId) => ({ id: captureId }),
    invalid: [{}, { id: 'not-an-id' }, { id: newId(), extra: true }],
    secondPerson: notTheirs,
    faults: { NotFound: () => ({ id: newId() }) },
  },
  'inbox.list': {
    valid: () => ({}),
    invalid: [{ limit: 0 }, { limit: 51 }, { cursor: '-1' }, { owner: 'someone' }],
    secondPerson: (reply) =>
      expect(reply.result).toEqual({
        items: [],
        nextCursor: null,
        previousCursor: null,
        before: 0,
        version: 0,
      }),
    faults: {},
  },
  'settings.get': {
    valid: () => ({}),
    invalid: [{ person: 'someone' }],
    secondPerson: (reply) => {
      expect(reply.result).toEqual({
        settings: {
          timeZone: 'America/Los_Angeles',
          timeZoneKnown: false,
          appearance: 'system',
          singleKeyShortcuts: true,
        },
        version: 0,
      });
    },
    faults: {},
  },
  'settings.update': {
    valid: () => ({ appearance: 'dark' }),
    invalid: [{}, { appearance: 'sepia' }, { timeZone: 'Mars/Olympus_Mons' }],
    secondPerson: (reply) => expect(reply.result?.['version']).toBe(1),
    faults: {},
  },
  'changes.list': {
    valid: () => ({}),
    invalid: [{ after: 'yesterday' }, { limit: 51 }],
    secondPerson: (reply) => {
      expect(reply.result).toEqual({ type: 'changes', changes: [], cursor: '0', more: false });
    },
    faults: {},
  },
  'changes.subscribe': {
    valid: () => ({}),
    invalid: [{ fromCursor: 'latest' }, { fromCursor: '-1' }],
    secondPerson: () => {},
    faults: {},
  },
};

describe.each(OPERATION_NAMES)('%s', (name) => {
  const entry = catalog[name];
  const scope = requiredScope(entry.permission);
  const withoutScope = SCOPES.filter((candidate) => candidate !== scope).join(' ');

  it('has an input schema and an output schema', () => {
    expect(entry.input.safeParse(cases[name].valid(newId())).success).toBe(true);
    expect(entry.output.safeParse(undefined).success).toBe(false);
  });

  it(`refuses a caller who holds every scope but ${scope}`, async () => {
    const person = somebody();
    const input = cases[name].valid(newId());
    if (isUnary(name)) {
      const overRest = await rest({ person, scopes: withoutScope }, name, input);
      expect(overRest.status).toBe(403);
      expect(await overRest.text()).toBe('{"error":"insufficient_scope"}');
      const overRpc = await rpc({ person, scopes: withoutScope }, name, input);
      expect(overRpc.error?.data).toMatchObject({ weftCode: 'Forbidden', httpStatus: 403 });
    } else {
      const refused = await subscribe({ person, scopes: withoutScope });
      expect(refused.status).toBe(403);
      expect(await refused.text()).toBe('{"error":"insufficient_scope"}');
    }
    // Nothing ran: the refused person still has no records and no version.
    const state = await rpc({ person }, 'inbox.list', {});
    expect(state.result).toEqual({
      items: [],
      nextCursor: null,
      previousCursor: null,
      before: 0,
      version: 0,
    });
  });

  it('accepts a caller who holds only that scope', async () => {
    const person = somebody();
    const input = cases[name].valid(newId());
    if (isUnary(name)) {
      const reply = await rpc({ person, scopes: scope }, name, input);
      // The capture this input names does not exist for a fresh person; being let in is the point.
      if (entry.faults.some((fault) => fault === 'NotFound'))
        expect(reply.error?.data.weftCode).toBe('NotFound');
      else expect(reply.error).toBeUndefined();
    } else {
      const opened = await subscribe({ person, scopes: scope });
      expect(opened.status).toBe(200);
      await opened.body?.cancel();
    }
  });

  it.each(cases[name].invalid)('refuses %j', async (input) => {
    const person = somebody();
    if (isUnary(name)) {
      const overRest = await rest({ person }, name, input);
      expect(overRest.status).toBe(400);
      expect(await errorOf(overRest)).toBe('invalid_params');
      const overRpc = await rpc({ person }, name, input);
      expect(overRpc.error?.code).toBe(-32602);
    } else {
      const refused = await subscribe({ person }, z.record(z.string(), z.string()).parse(input));
      expect(refused.status).toBe(400);
      expect(await errorOf(refused)).toBe('invalid_params');
    }
  });

  it("answers a second person from their own records, never the first person's", async () => {
    const first = somebody();
    const second = somebody();
    const captureId = newId();
    await rpc({ person: first }, 'inbox.capture', { id: captureId, text: 'Only the first person' });
    const input = cases[name].valid(captureId);
    if (isUnary(name)) {
      cases[name].secondPerson(await rpc({ person: second }, name, input), captureId);
    } else {
      const opened = await subscribe({ person: second }, { fromCursor: '0' });
      const frames = readFrames(streamOf(opened));
      expect(await frames.untilReplayComplete()).toEqual([]);
      await frames.close();
    }
    // The first person's capture is exactly as they left it.
    const kept = await rpc({ person: first }, 'inbox.get', { id: captureId });
    expect(itemOf(kept).text).toBe('Only the first person');
  });

  it('declares a case here for every fault its entry names', () => {
    expect(Object.keys(cases[name].faults).toSorted()).toEqual([...entry.faults].toSorted());
  });

  it.each(Object.entries(cases[name].faults))(
    'answers %s when it should',
    async (fault, trigger) => {
      if (!isUnary(name)) throw new Error('Only unary operations declare faults');
      const person = somebody();
      const captureId = newId();
      await rpc({ person }, 'inbox.capture', { id: captureId, text: 'The first words' });
      const input = await trigger(captureId, person);
      const overRpc = await rpc({ person }, name, input);
      expect(overRpc.error?.data.weftCode).toBe(fault);
      const overRest = await rest({ person }, name, input);
      expect(overRest.status).toBe(overRpc.error?.data.httpStatus ?? 0);
    },
  );
});

describe("a second person asking for the first person's record", () => {
  it('cannot check it off, undo that or restore it, on any transport', async () => {
    const first = somebody();
    const second = somebody();
    for (const [name, state] of [
      ['inbox.complete', undefined],
      ['inbox.reopen', 'done'],
      ['inbox.restore', 'discarded'],
    ] as const) {
      const input = await seeded(first, state && { state });
      const before = await rpc({ person: first }, 'inbox.get', { id: input.id });
      const theirs = await rest({ person: second }, name, input);
      expect(theirs.status).toBe(404);
      expect(await theirs.text()).toBe('{"error":"not_found"}');
      expect((await rpc({ person: second }, name, input)).error?.data.weftCode).toBe('NotFound');
      expect(await rpc({ person: first }, 'inbox.get', { id: input.id })).toEqual(before);
    }
  });

  it('finds nothing of it in their own lists, history or search', async () => {
    const first = somebody();
    const second = somebody();
    await seeded(first, { state: 'done' });
    await seeded(first);
    for (const [name, input] of [
      ['inbox.list', {}],
      ['done.list', {}],
      ['history.list', { query: 'Seeded' }],
    ] as const) {
      expect((await rpc({ person: first }, name, input)).result?.['items']).toHaveLength(1);
      expect((await rpc({ person: second }, name, input)).result?.['items']).toEqual([]);
    }
  });

  it('gets 404 over REST and JSON-RPC, the same as for an id nobody has', async () => {
    const first = somebody();
    const second = somebody();
    const captureId = newId();
    await rpc({ person: first }, 'inbox.capture', { id: captureId, text: 'Private' });

    const theirs = await send({ person: second }, `/v1/inbox/${captureId}`);
    const nobodys = await send({ person: second }, `/v1/inbox/${newId()}`);
    expect(theirs.status).toBe(404);
    expect(await theirs.text()).toBe('{"error":"not_found"}');
    expect(nobodys.status).toBe(404);
    expect(await nobodys.text()).toBe('{"error":"not_found"}');

    const overRpc = await rpc({ person: second }, 'inbox.get', { id: captureId });
    expect(overRpc.error?.data).toMatchObject({ weftCode: 'NotFound', httpStatus: 404 });
  });
});

describe('the count of the Inbox', () => {
  it('counts every unprocessed capture, past the end of the first page of the list', async () => {
    const person = somebody();
    const total = PAGE_SIZE + 2;
    for (let made = 0; made < total; made += 1) {
      await rpc({ person }, 'inbox.capture', { id: newId(), text: `Capture ${String(made)}` });
    }
    const listed = await rpc({ person }, 'inbox.list', {});
    expect(listed.result?.['items']).toHaveLength(PAGE_SIZE);
    const counted = await rpc({ person }, 'inbox.count', {});
    expect(counted.result).toMatchObject({ unprocessed: total, version: total });
  });

  it('counts a capture sent twice once', async () => {
    const person = somebody();
    const capture = { id: newId(), text: 'Sent twice' };
    await rpc({ person }, 'inbox.capture', capture);
    await rpc({ person }, 'inbox.capture', capture);
    const counted = await rpc({ person }, 'inbox.count', {});
    expect(counted.result).toMatchObject({ unprocessed: 1, version: 1 });
  });
});

describe('one operation over each transport', () => {
  it('saves a capture over REST and reads it back over JSON-RPC and SSE', async () => {
    const person = somebody();
    const captureId = newId();
    const saved = await send({ person }, `/v1/inbox/${captureId}`, {
      method: 'PUT',
      body: { text: 'Renew the passport' },
    });
    expect(saved.status).toBe(200);
    const body = catalog['inbox.capture'].output.parse(await saved.json());
    expect(body.version).toBe(1);
    expect(body.item).toMatchObject({
      id: captureId,
      kind: 'capture',
      state: 'unprocessed',
      text: 'Renew the passport',
      version: 1,
    });

    const read = await rpc({ person }, 'inbox.get', { id: captureId });
    expect(read.result?.['item']).toEqual(body.item);

    const listed = await send({ person }, '/v1/inbox?limit=1');
    expect(await listed.json()).toEqual({
      items: [body.item],
      nextCursor: null,
      previousCursor: null,
      before: 0,
      version: 1,
    });

    const opened = await subscribe({ person }, { fromCursor: '0' });
    const frames = readFrames(streamOf(opened));
    const [event] = await frames.untilReplayComplete();
    await frames.close();
    expect(event?.json['change']).toMatchObject({ version: 1, kind: 'capture', id: captureId });
  });

  it('answers the same question the same way over REST and JSON-RPC', async () => {
    const person = somebody();
    await rpc({ person }, 'inbox.capture', { id: newId(), text: 'One' });
    await rpc({ person }, 'settings.update', { timeZone: 'Europe/London' });
    for (const [name, input] of [
      ['inbox.list', {}],
      ['inbox.count', {}],
      ['inbox.list', { filter: 'skipped', limit: 1 }],
      ['done.list', {}],
      ['history.list', { filter: 'done', query: 'One & only?', limit: 2 }],
      ['settings.get', {}],
      ['changes.list', { after: '0' }],
    ] as const) {
      const overRest: unknown = await (await rest({ person }, name, input)).json();
      const overRpc = await rpc({ person }, name, input);
      expect(overRest).toEqual(overRpc.result);
    }
  });

  it('reaches a second tab within one second of the capture', async () => {
    const person = somebody();
    const opened = await subscribe({ person });
    const frames = readFrames(streamOf(opened));
    await frames.untilReplayComplete();
    const captureId = newId();
    const started = performance.now();
    const [event, saved] = await Promise.all([
      frames.nextEvent(),
      send({ person }, `/v1/inbox/${captureId}`, {
        method: 'PUT',
        body: { text: 'From the phone' },
      }),
    ]);
    const elapsed = performance.now() - started;
    await frames.close();
    expect(saved.status).toBe(200);
    expect(event.json['change']).toMatchObject({ kind: 'capture', id: captureId });
    expect(elapsed).toBeLessThan(1000);
  });

  it('refuses a unary call to the subscription, and a subscription to a unary operation', async () => {
    const person = somebody();
    const asUnary = await rpc({ person }, 'changes.subscribe', {});
    expect(asUnary.error?.data.weftCode).toBe('Unprocessable');
    const asSubscription = await send({ person }, '/v1/subscriptions/inbox.list', {
      headers: { accept: 'text/event-stream' },
    });
    expect(asSubscription.status).toBe(422);
    expect(await asSubscription.json()).toEqual({ error: 'unprocessable' });
  });
});

describe('seeding', () => {
  it('is offered on a development machine only, and is in no document', async () => {
    const person = somebody();
    const documents = await Promise.all(
      ['/openapi.json', '/openrpc.json'].map(async (path) => (await send({ person }, path)).text()),
    );
    for (const document of documents) expect(document).not.toContain('seed');
    const deployed = await startWorker({
      entry: new URL('./testing/harness-worker.ts', import.meta.url).pathname,
      durableObjects: { PEOPLE: { className: 'Person', useSQLite: true } },
      bindings: { PUBLIC_ORIGIN: ORIGIN, ENVIRONMENT: 'production' },
    });
    try {
      const refused = await deployed.dispatchFetch(`${ORIGIN}${DEVELOPMENT_SEED_PATH}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-harness-person': person,
          'x-harness-scopes': EVERY_SCOPE,
        },
        body: JSON.stringify({ captures: [{ text: 'Seeded' }] }),
      });
      expect(refused.status).toBe(404);
    } finally {
      await deployed.dispose();
    }
  });

  it('refuses what a capture cannot be, and an id that is taken', async () => {
    const person = somebody();
    for (const captures of [
      [],
      [{ text: ' ' }],
      [{ text: 'x', closed: { state: 'unprocessed' } }],
      [{ text: 'x', capturedAt: 'yesterday' }],
    ]) {
      const refused = await seedRequest({ person }, { captures });
      expect(refused.status).toBe(400);
      expect(await errorOf(refused)).toBe('invalid_params');
    }
    const { id } = await seeded(person);
    expect((await seedRequest({ person }, { captures: [{ id, text: 'x' }] })).status).toBe(409);
  });

  it('reaches an open page as any other write does', async () => {
    const person = somebody();
    const frames = readFrames(streamOf(await subscribe({ person })));
    await frames.untilReplayComplete();
    const { id } = await seeded(person, { state: 'clarified' });
    const heard = [await frames.nextEvent(), await frames.nextEvent()];
    await frames.close();
    for (const event of heard) expect(event.json['change']).toMatchObject({ kind: 'capture', id });
  });
});

describe('REST', () => {
  const person = 'rest-person';

  it.each([
    ['a body that is not JSON', { body: '{', type: 'application/json' }, 400],
    ['a body that is a list', { body: '[]', type: 'application/json' }, 400],
    [
      'a body sent as a form',
      { body: 'text=hello', type: 'application/x-www-form-urlencoded' },
      400,
    ],
    [
      'a body too large to be a capture',
      { body: JSON.stringify({ text: 'a'.repeat(70_000) }), type: 'application/json' },
      413,
    ],
    [
      'an id in the body as well as the path',
      { body: JSON.stringify({ id: newId(), text: 'x' }), type: 'application/json' },
      400,
    ],
    [
      'a field nobody asked for',
      { body: JSON.stringify({ text: 'x', owner: 'someone' }), type: 'application/json' },
      400,
    ],
  ])('refuses %s', async (_label, request, status) => {
    const response = await raw({ person }, `/v1/inbox/${newId()}`, {
      method: 'PUT',
      headers: { 'content-type': request.type },
      body: request.body,
    });
    expect(response.status).toBe(status);
    expect(await errorOf(response)).toBe(status === 413 ? 'payload_too_large' : 'invalid_params');
    const state = await rpc({ person }, 'inbox.list', {});
    expect(state.result?.['version']).toBe(0);
  });

  it.each([
    ['a query parameter sent twice', '/v1/inbox?limit=1&limit=2', 400, 'invalid_params'],
    ['a query parameter nobody asked for', '/v1/inbox?person=someone', 400, 'invalid_params'],
    ['a limit that is not a number', '/v1/inbox?limit=ten', 400, 'invalid_params'],
    ['a route under a mount that does not exist', '/v1/inbox/a/b', 404, 'not_found'],
    ['a route nobody serves', '/v1/elsewhere', 404, 'not_found'],
  ])('refuses %s', async (_label, path, status, error) => {
    const response = await send({ person }, path);
    expect(response.status).toBe(status);
    expect(await errorOf(response)).toBe(error);
  });

  it('names the methods a route does take', async () => {
    const response = await send({ person }, '/v1/settings', { method: 'DELETE' });
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('GET, PATCH');
    expect(await response.json()).toEqual({ error: 'method_not_allowed' });
  });

  it('never lets an answer be cached', async () => {
    const response = await send({ person }, '/v1/inbox');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
});

describe('the documents', () => {
  it('serves an OpenAPI document that names every REST route under the public origin', async () => {
    const response = await send({ person: 'reader' }, '/openapi.json');
    expect(response.status).toBe(200);
    const document = z
      .object({
        openapi: z.string(),
        servers: z.array(z.object({ url: z.string() })),
        paths: z.record(
          z.string(),
          z.record(z.string(), z.looseObject({ 'x-operation-name': z.string().optional() })),
        ),
      })
      .parse(await response.json());
    expect(document.openapi).toMatch(/^3\./);
    expect(document.servers[0]?.url).toBe(`${ORIGIN}/api`);
    for (const entry of unaryEntries()) {
      const path = entry.rest.path.replace(/:([A-Za-z]+)/g, '{$1}');
      const operation = document.paths[path]?.[entry.rest.method.toLowerCase()];
      expect(operation?.['x-operation-name']).toBe(entry.name);
    }
  });

  it('serves an OpenRPC document that names every unary operation', async () => {
    const response = await send({ person: 'reader' }, '/openrpc.json');
    expect(response.status).toBe(200);
    const document = z
      .object({
        openrpc: z.string(),
        servers: z.array(z.object({ url: z.string() })),
        methods: z.array(z.looseObject({ name: z.string() })),
      })
      .parse(await response.json());
    expect(document.openrpc).toMatch(/^1\./);
    expect(document.servers[0]?.url.startsWith(ORIGIN)).toBe(true);
    const methods = document.methods.map((method) => method.name);
    for (const entry of unaryEntries()) expect(methods).toContain(entry.name);
  });
});
