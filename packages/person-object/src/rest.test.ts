import { describe, expect, test } from 'bun:test';
import type { RestRoute } from '@barnegat/protocol';

import { REST_MAXIMUM_BODY_BYTES, isRestPath, matchPath, restInput } from './rest.ts';

describe('matchPath', () => {
  test.each([
    ['/v1/inbox', '/v1/inbox', {}],
    ['/v1/inbox/:id', '/v1/inbox/abc', { id: 'abc' }],
    ['/v1/inbox/:id', '/v1/inbox/a%20b', { id: 'a b' }],
    ['/v1/:kind/:id', '/v1/inbox/abc', { kind: 'inbox', id: 'abc' }],
  ])('%s fits %s', (pattern, pathname, parameters) => {
    expect(matchPath(pattern, pathname)).toEqual(parameters);
  });

  test.each([
    ['/v1/inbox', '/v1/inbox/'],
    ['/v1/inbox', '/v1/inboxes'],
    ['/v1/inbox/:id', '/v1/inbox'],
    ['/v1/inbox/:id', '/v1/inbox/'],
    ['/v1/inbox/:id', '/v1/inbox/abc/more'],
    ['/v1/inbox/:id', '/v1/settings/abc'],
    ['/v1/inbox/:id', '/v1/inbox/%E0%A4%A'],
  ])('%s does not fit %s', (pattern, pathname) => {
    expect(matchPath(pattern, pathname)).toBeUndefined();
  });
});

const put: RestRoute = {
  method: 'PUT',
  path: '/v1/inbox/:id',
  sources: { id: { in: 'path', name: 'id' }, text: { in: 'body', name: 'text' } },
};
const list: RestRoute = {
  method: 'GET',
  path: '/v1/inbox',
  sources: {
    cursor: { in: 'query', name: 'cursor' },
    limit: { in: 'query', name: 'limit', type: 'integer' },
  },
};

const json = (body: unknown, type = 'application/json'): RequestInit => ({
  method: 'PUT',
  headers: { 'content-type': type },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});

async function read(route: RestRoute, address: string, init?: RequestInit, path = {}) {
  return restInput(route, new Request(`https://example.test${address}`, init), path);
}

/** A JSON body of exactly this many bytes. */
const padding = (bytes: number) => `{"text":"${'a'.repeat(bytes - 11)}"}`;

describe('restInput', () => {
  test('takes a field from the path and the rest from the body', async () => {
    expect(await read(put, '/v1/inbox/abc', json({ text: 'Words' }), { id: 'abc' })).toEqual({
      ok: true,
      value: { id: 'abc', text: 'Words' },
    });
  });

  test('reads a JSON body whose type names a character set', async () => {
    const result = await read(
      put,
      '/v1/inbox/abc',
      json({ text: 'Words' }, 'Application/JSON; charset=utf-8'),
      { id: 'abc' },
    );
    expect(result.ok).toBe(true);
  });

  test('takes query fields, and makes a number of one the route says is a whole number', async () => {
    expect(await read(list, '/v1/inbox?cursor=12&limit=5')).toEqual({
      ok: true,
      value: { cursor: '12', limit: 5 },
    });
  });

  test.each([
    ['not a number', 'limit=five', 'five'],
    ['a fraction', 'limit=1.5', '1.5'],
    ['too long to be exact', 'limit=12345678901234567890', '12345678901234567890'],
    ['empty', 'limit=', ''],
  ])('leaves a whole number that is %s for the schema to refuse', async (_label, query, kept) => {
    expect(await read(list, `/v1/inbox?${query}`)).toEqual({ ok: true, value: { limit: kept } });
  });

  test('keeps a field the route does not know, so the schema can refuse it by name', async () => {
    expect(await read(list, '/v1/inbox?personId=someone')).toEqual({
      ok: true,
      value: { personId: 'someone' },
    });
    const withBody = await read(put, '/v1/inbox/abc', json({ text: 'Words', owner: 'someone' }), {
      id: 'abc',
    });
    expect(withBody).toEqual({ ok: true, value: { id: 'abc', text: 'Words', owner: 'someone' } });
  });

  test('never lets a body field named like a built-in reach the input as one', async () => {
    const result = await read(put, '/v1/inbox/abc', json('{"text":"Words","__proto__":{"a":1}}'), {
      id: 'abc',
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(Object.getPrototypeOf(result.value)).toBeNull();
  });

  const refused: Array<[string, RestRoute, string, RequestInit | undefined, string]> = [
    ['a field sent twice in the query', list, '/v1/inbox?limit=1&limit=2', undefined, 'limit'],
    [
      'a path field repeated in the body',
      put,
      '/v1/inbox/abc',
      json({ id: 'other', text: 'W' }),
      'id',
    ],
    [
      'a path field repeated in the query',
      put,
      '/v1/inbox/abc?id=other',
      json({ text: 'W' }),
      'id',
    ],
    [
      'a body field repeated in the query',
      put,
      '/v1/inbox/abc?text=other',
      json({ text: 'W' }),
      'text',
    ],
    ['a body that is not JSON', put, '/v1/inbox/abc', json('{"text":'), 'body'],
    ['a body that is a list', put, '/v1/inbox/abc', json(['Words']), 'body'],
    ['a body that is a string', put, '/v1/inbox/abc', json('"Words"'), 'body'],
    [
      'a body sent as a form',
      put,
      '/v1/inbox/abc',
      json('text=Words', 'application/x-www-form-urlencoded'),
      'body',
    ],
    [
      'a body with no type',
      put,
      '/v1/inbox/abc',
      { method: 'PUT', body: new Blob(['{}']) },
      'body',
    ],
    ['no body', put, '/v1/inbox/abc', { method: 'PUT' }, 'body'],
  ];

  test.each(refused)('refuses %s', async (_label, route, address, init, path) => {
    const result = await read(route, address, init, { id: 'abc' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.fault.code).toBe('InvalidParams');
    expect(result.fault.data).toMatchObject({ issues: [{ path: [path] }] });
  });

  test('refuses a body over the limit, and takes one at it', async () => {
    const over = await read(put, '/v1/inbox/abc', json(padding(REST_MAXIMUM_BODY_BYTES + 1)), {
      id: 'abc',
    });
    expect(over).toMatchObject({
      ok: false,
      fault: { code: 'PayloadTooLarge', data: { maxBytes: REST_MAXIMUM_BODY_BYTES } },
    });
    const at = await read(put, '/v1/inbox/abc', json(padding(REST_MAXIMUM_BODY_BYTES)), {
      id: 'abc',
    });
    expect(at.ok).toBe(true);
  });
});

describe('isRestPath', () => {
  test.each([
    ['/v1/inbox', true],
    ['/v1/inbox/abc', true],
    ['/v1/settings', true],
    ['/v1/changes', true],
    ['/v1/inboxes', false],
    ['/v1/subscriptions/changes.subscribe', false],
    ['/jsonrpc', false],
    ['/openapi.json', false],
  ])('%s: %p', (pathname, expected) => {
    expect(isRestPath(pathname)).toBe(expected);
  });
});
