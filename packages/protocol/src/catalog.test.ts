import { describe, expect, it } from 'bun:test';
import { RECORD_KINDS } from '@barnegat/domain';
import {
  CAPTURE_TEXT_MAXIMUM_LENGTH,
  CLIENT_SCOPES,
  OPERATION_NAMES,
  PAGE_SIZE,
  REST_FAULTS,
  SCOPES,
  SESSION_SCOPE,
  catalog,
  changeSchema,
  cursorSchema,
  feedEventSchema,
  recordIdSchema,
  requiredScope,
  restFaultBody,
  restFaultResponse,
  unaryEntries,
  type OperationName,
} from './index.ts';

const id = '0b8f6f0e-6d0e-4f6f-9d1c-2f1f5f0a9c11';

describe('the catalog', () => {
  it('names exactly the operations this version serves', () => {
    expect(OPERATION_NAMES.toSorted()).toEqual([
      'changes.list',
      'changes.subscribe',
      'inbox.capture',
      'inbox.count',
      'inbox.get',
      'inbox.list',
      'settings.get',
      'settings.update',
    ]);
  });

  it.each(OPERATION_NAMES)('%s carries its schemas, permission and faults', (name) => {
    const entry = catalog[name];
    expect(entry.name).toBe(name);
    expect(entry.name).toMatch(/^[a-z]+\.[a-z]+$/);
    expect(entry.input.safeParse(undefined).success).toBe(false);
    expect(entry.output.safeParse(undefined).success).toBe(false);
    expect(entry.summary.length).toBeGreaterThan(0);
    expect(entry.description.length).toBeGreaterThan(entry.summary.length);
    expect(SCOPES).toContain(requiredScope(entry.permission));
    expect(Array.isArray(entry.faults)).toBe(true);
    for (const fault of entry.faults) expect(Object.keys(REST_FAULTS)).toContain(fault);
    // A read never destroys anything, and nothing this version serves does.
    expect(entry.destructive).toBe(false);
  });

  it('offers the settings to the signed-in person only, and everything else by a client scope', () => {
    const permissions = Object.fromEntries(
      OPERATION_NAMES.map((name) => [name, requiredScope(catalog[name].permission)]),
    );
    expect(permissions).toEqual({
      'inbox.capture': 'inbox:capture',
      'inbox.count': 'lists:read',
      'inbox.get': 'lists:read',
      'inbox.list': 'lists:read',
      'settings.get': SESSION_SCOPE,
      'settings.update': SESSION_SCOPE,
      'changes.list': 'lists:read',
      'changes.subscribe': 'lists:read',
    });
    expect<readonly string[]>(CLIENT_SCOPES).not.toContain(SESSION_SCOPE);
  });

  it('gives every unary operation one REST route nobody else has', () => {
    const routes = unaryEntries().map((entry) => `${entry.rest.method} ${entry.rest.path}`);
    expect(new Set(routes).size).toBe(routes.length);
    expect(routes.toSorted()).toEqual([
      'GET /v1/changes',
      'GET /v1/inbox',
      'GET /v1/inbox-count',
      'GET /v1/inbox/:id',
      'GET /v1/settings',
      'PATCH /v1/settings',
      'PUT /v1/inbox/:id',
    ]);
  });

  it.each(unaryEntries().map((entry) => [entry.name, entry] as const))(
    '%s maps every input field to one place in its REST request',
    (_name, entry) => {
      const fields = Object.keys(entry.input.shape).toSorted();
      expect(Object.keys(entry.rest.sources).toSorted()).toEqual(fields);
      const pathParameters = [...entry.rest.path.matchAll(/:([A-Za-z]+)/g)].map((match) =>
        String(match[1]),
      );
      const fromPath = Object.values(entry.rest.sources)
        .filter((source) => source.in === 'path')
        .map((source) => source.name);
      expect(fromPath.toSorted()).toEqual(pathParameters.toSorted());
      for (const source of Object.values(entry.rest.sources)) {
        // A GET has no body, and a read is always a GET so it can be cached and retried.
        if (entry.rest.method === 'GET') expect(source.in).not.toBe('body');
        else expect(source.in).not.toBe('query');
      }
      expect(entry.rest.method === 'GET').toBe(entry.behavior === 'read');
    },
  );

  it('sends the change feed as a subscription with an event schema', () => {
    const entry = catalog['changes.subscribe'];
    expect(entry.kind).toBe('subscription');
    expect(entry.event).toBe(feedEventSchema);
    expect(Object.keys(entry.input.shape)).toEqual(['fromCursor']);
  });
});

type Case = readonly [label: string, input: unknown, valid: boolean];

const inputCases: Record<OperationName, readonly Case[]> = {
  'inbox.capture': [
    ['an id and words', { id, text: 'Call the dentist' }, true],
    ['words with their spaces kept', { id, text: '  two  spaces  ' }, true],
    ['the longest capture', { id, text: 'a'.repeat(CAPTURE_TEXT_MAXIMUM_LENGTH) }, true],
    ['one character too many', { id, text: 'a'.repeat(CAPTURE_TEXT_MAXIMUM_LENGTH + 1) }, false],
    ['blank words', { id, text: ' \n\t ' }, false],
    ['an emoji, which is a whole surrogate pair', { id, text: 'note \u{1f600}' }, true],
    ['the first half of a surrogate pair', { id, text: 'note \ud83d' }, false],
    ['the second half of a surrogate pair', { id, text: '\ude00 note' }, false],
    ['a surrogate pair the wrong way round', { id, text: 'note \ude00\ud83d' }, false],
    ['no words', { id }, false],
    ['no id', { text: 'Call the dentist' }, false],
    ['an id that is not a UUID', { id: '42', text: 'Call the dentist' }, false],
    ['an uppercase id', { id: id.toUpperCase(), text: 'Call the dentist' }, false],
    ['words that are not text', { id, text: 7 }, false],
  ],
  'inbox.count': [['nothing', {}, true]],
  'inbox.get': [
    ['an id', { id }, true],
    ['no id', {}, false],
    ['a path instead of an id', { id: '../settings' }, false],
  ],
  'inbox.list': [
    ['nothing', {}, true],
    ['a cursor and a limit', { cursor: '41', limit: PAGE_SIZE }, true],
    ['a limit over the page size', { limit: PAGE_SIZE + 1 }, false],
    ['a limit of zero', { limit: 0 }, false],
    ['a fractional limit', { limit: 1.5 }, false],
    ['a negative cursor', { cursor: '-1' }, false],
    ['a cursor that is not a number', { cursor: 'abc' }, false],
  ],
  'settings.get': [['nothing', {}, true]],
  'settings.update': [
    ['a time zone', { timeZone: 'Europe/London' }, true],
    ['an appearance', { appearance: 'dark' }, true],
    ['both', { timeZone: 'America/Los_Angeles', appearance: 'system' }, true],
    ['nothing to change', {}, false],
    ['a time zone nobody has', { timeZone: 'Mars/Olympus_Mons' }, false],
    ['an appearance nobody has', { appearance: 'sepia' }, false],
  ],
  'changes.list': [
    ['nothing', {}, true],
    ['a place and a limit', { after: '0', limit: 1 }, true],
    ['a place with a leading zero', { after: '007' }, false],
    ['a limit over the page size', { limit: PAGE_SIZE + 1 }, false],
  ],
  'changes.subscribe': [
    ['nothing', {}, true],
    ['a place', { fromCursor: '40' }, true],
    ['a place that is not a number', { fromCursor: 'latest' }, false],
  ],
};

describe.each(OPERATION_NAMES)('%s input', (name) => {
  it.each(inputCases[name])('%s', (_label, input, valid) => {
    expect(catalog[name].input.safeParse(input).success).toBe(valid);
  });
});

describe('outputs', () => {
  const capture = {
    id,
    kind: 'capture',
    state: 'unprocessed',
    text: '  as typed  ',
    capturedAt: '2026-12-22T20:53:26.661Z',
    version: 42,
  };

  it('returns a capture with the version it was saved at', () => {
    const output = catalog['inbox.capture'].output;
    expect(output.safeParse({ item: capture, version: 42 }).success).toBe(true);
    expect(output.safeParse({ item: capture }).success).toBe(false);
    expect(output.safeParse({ item: { ...capture, kind: 'action' }, version: 42 }).success).toBe(
      false,
    );
  });

  it('counts in whole captures, with the version the count was read at', () => {
    const output = catalog['inbox.count'].output;
    expect(output.safeParse({ unprocessed: 0, version: 0 }).success).toBe(true);
    expect(output.safeParse({ unprocessed: -1, version: 0 }).success).toBe(false);
    expect(output.safeParse({ unprocessed: 1.5, version: 0 }).success).toBe(false);
    expect(output.safeParse({ unprocessed: 3 }).success).toBe(false);
  });

  it('answers a list of changes with the changes or with a reload, never both', () => {
    const output = catalog['changes.list'].output;
    expect(output.safeParse({ type: 'reload', cursor: '12' }).success).toBe(true);
    expect(
      output.safeParse({ type: 'changes', changes: [], cursor: '0', more: false }).success,
    ).toBe(true);
    expect(output.safeParse({ type: 'reload' }).success).toBe(false);
  });
});

describe('the change row', () => {
  const change = {
    version: 42,
    kind: 'capture',
    id,
    time: '2026-12-22T20:53:26.661Z',
    records: [{ kind: 'capture', id }],
  };

  it('names one write: its version, its main record, when, and every record it changed', () => {
    const parsed: unknown = changeSchema.parse(change);
    expect(parsed).toEqual(change);
    expect(Object.keys(changeSchema.shape)).toEqual(['version', 'kind', 'id', 'time', 'records']);
  });

  it('refuses a change that names no record, an unknown kind or a local time', () => {
    expect(changeSchema.safeParse({ ...change, records: [] }).success).toBe(false);
    expect(changeSchema.safeParse({ ...change, kind: 'mystery' }).success).toBe(false);
    expect(changeSchema.safeParse({ ...change, time: '2026-12-22 20:53' }).success).toBe(false);
  });

  it('can name any record kind, and the settings', () => {
    for (const kind of [...RECORD_KINDS, 'settings']) {
      expect(changeSchema.safeParse({ ...change, kind }).success).toBe(true);
    }
  });
});

describe('the cursor', () => {
  it.each([
    ['0', true],
    ['42', true],
    ['9007199254740991', true],
    ['-1', false],
    ['042', false],
    ['4.2', false],
    ['', false],
    ['99999999999999999', false],
  ])('reads %j as a place in the feed: %j', (value, valid) => {
    expect(cursorSchema.safeParse(value).success).toBe(valid);
  });

  it('is the version of the change it stands at', () => {
    const event = feedEventSchema.parse({
      kind: 'change',
      type: 'change',
      sequence: 42,
      cursor: '42',
      emittedAtMs: 1,
      change: {
        version: 42,
        kind: 'capture',
        id,
        time: '2026-12-22T20:53:26.661Z',
        records: [{ kind: 'capture', id }],
      },
    });
    expect(event.type === 'change' && String(event.change.version)).toBe(event.cursor);
  });
});

describe('the reload message', () => {
  it('has exactly a kind, a type, a sequence, a cursor and a time', () => {
    const reload = { kind: 'reload', type: 'reload', sequence: 11, cursor: '11', emittedAtMs: 5 };
    const parsed: unknown = feedEventSchema.parse(reload);
    expect(parsed).toEqual(reload);
    expect(feedEventSchema.safeParse({ ...reload, cursor: undefined }).success).toBe(false);
  });
});

describe('a fault over REST', () => {
  it("answers another person's record, or one that never existed, with the same bare 404", async () => {
    const response = restFaultResponse({
      code: 'NotFound',
      message: 'No capture with that id',
      data: { resource: 'capture', identifier: id },
    });
    expect(response.status).toBe(404);
    expect(await response.text()).toBe('{"error":"not_found"}');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('answers a missing scope with 403 and insufficient_scope', async () => {
    const response = restFaultResponse({
      code: 'Forbidden',
      message: 'missing scope',
      data: { reason: 'missing scope lists:read' },
    });
    expect(response.status).toBe(403);
    expect(await response.text()).toBe('{"error":"insufficient_scope"}');
  });

  it('names each bad field and the reason for a conflict, and nothing internal', () => {
    expect(
      restFaultBody({
        code: 'InvalidParams',
        message: 'invalid',
        data: {
          issues: [{ path: ['text'], message: 'A capture needs some words', code: 'custom' }],
        },
      }),
    ).toEqual({
      error: 'invalid_params',
      issues: [{ path: 'text', message: 'A capture needs some words' }],
    });
    expect(
      restFaultBody({ code: 'Conflict', message: 'conflict', data: { reason: 'different-words' } }),
    ).toEqual({ error: 'conflict', reason: 'different-words' });
    expect(restFaultBody({ code: 'EngineFailure', message: 'stack trace here', data: {} })).toEqual(
      {
        error: 'internal_error',
      },
    );
  });

  it('never answers a fault with a success status', () => {
    for (const { status } of Object.values(REST_FAULTS)) expect(status).toBeGreaterThanOrEqual(400);
  });

  it('accepts only a lowercase UUID as a record id', () => {
    expect(recordIdSchema.safeParse(id).success).toBe(true);
    expect(recordIdSchema.safeParse(`${id}/../x`).success).toBe(false);
  });
});
