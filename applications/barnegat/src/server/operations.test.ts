import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { catalog } from '@barnegat/protocol';

import { operationsFor } from './operations.ts';

const session = {
  personId: '8d6a3c1e-6f0e-4c53-9d1b-0c4f3e2b7a10',
  displayName: 'Ada',
  method: 'browser-session',
} as const;

/** The operations of a person whose object answers every call this way. */
const answering = (answer: (id: unknown) => Response) =>
  operationsFor(
    async (_session, request) => {
      const call: unknown = await request.json();
      return answer(typeof call === 'object' && call !== null && 'id' in call ? call.id : null);
    },
    session,
    'request-1',
  );

describe('a read that a page can do without', () => {
  const logged = spyOn(console, 'error').mockImplementation(() => undefined);
  afterEach(() => {
    logged.mockClear();
  });

  test('answers as any other call does', async () => {
    const count = {
      unprocessed: 3,
      drafts: 1,
      skipped: 0,
      oldestCapturedAt: '2026-12-22T20:53:26.661Z',
      lastClarifiedAt: null,
      version: 7,
    };
    const operations = answering((id) => Response.json({ jsonrpc: '2.0', id, result: count }));
    expect(await operations.callIfPossible(catalog['inbox.count'], {})).toEqual(count);
    expect(logged).not.toHaveBeenCalled();
  });

  test.each([
    ['the object fails', () => new Response('broken', { status: 500 })],
    [
      'the answer is not what the catalog says',
      (id: unknown) => Response.json({ jsonrpc: '2.0', id, result: { unprocessed: 'many' } }),
    ],
  ])('answers nothing and is logged when %s', async (_name, answer) => {
    const operations = answering(answer);
    expect(await operations.callIfPossible(catalog['inbox.count'], {})).toBeUndefined();
    expect(logged).toHaveBeenCalledTimes(1);
    expect(String(logged.mock.calls[0]?.[0])).toContain('"requestId":"request-1"');
    await operations.call(catalog['inbox.count'], {}).then(
      () => expect.unreachable(),
      () => undefined,
    );
  });
});
