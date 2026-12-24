import { expect, test } from 'bun:test';

import type { Capture } from '@barnegat/protocol';
import { CatalogClientError } from '@lostgradient/backchannel/client';

import { changeCapture, type CaptureChangeOutcome } from './capture-change.ts';
import { captureSourceHere } from './capture-source.ts';
import { fetchAsPagePerson } from './session-change.ts';

const ID = '8d6a3c1e-6f0e-4c53-9d1b-0c4f3e2b7a10';

const item: Capture = {
  id: ID,
  kind: 'capture',
  state: 'done',
  text: 'Alpha',
  note: '',
  source: 'typed',
  capturedAt: '2026-11-07T18:00:00.000Z',
  closedAt: '2026-11-08T18:00:00.000Z',
  skippedAt: null,
  draft: null,
  version: 7,
};

const fault = (weftCode: string): Error =>
  new CatalogClientError('inbox.complete', {
    code: -32000,
    message: weftCode,
    data: { weftCode },
  });

/** The failure of a call the server refused with this status. */
async function refusedWith(status: number): Promise<unknown> {
  const send = fetchAsPagePerson('person-a', () => Promise.resolve(new Response(null, { status })));
  try {
    await send('https://barnegat.test/api', {});
  } catch (reason) {
    return reason;
  }
  throw new Error('It was not refused');
}

const READ_AGAIN = [['inbox.list', 'inbox.get', 'inbox.count', 'done.list', 'history.list']];

// Every way the answer can come back, and what the page may do about each.
test.each<[string, () => unknown, CaptureChangeOutcome['kind'], readonly (readonly string[])[]]>([
  ['it was done', () => ({ item, version: 7 }), 'changed', READ_AGAIN],
  // The server answers a repeat with the capture as it stands and writes nothing.
  ['it was done already', () => ({ item, version: 9 }), 'changed', READ_AGAIN],
  [
    'another tab changed it first',
    () => Promise.reject(fault('StaleRevision')),
    'overtaken',
    READ_AGAIN,
  ],
  ['it was discarded meanwhile', () => Promise.reject(fault('Conflict')), 'overtaken', READ_AGAIN],
  ['it is gone', () => Promise.reject(fault('NotFound')), 'overtaken', READ_AGAIN],
  ['the answer was lost', () => Promise.reject(new TypeError('Failed to fetch')), 'failed', []],
  ['the server failed', () => Promise.reject(fault('Internal')), 'failed', []],
  ['the answer can’t be read', () => ({ item: {} }), 'failed', []],
])('when %s', async (_, answer, kind, readAgain) => {
  const sent: unknown[] = [];
  const invalidated: (readonly string[])[] = [];
  const outcome = await changeCapture(
    {
      call: async (name, input) => {
        sent.push([name, input]);
        return answer();
      },
      invalidate: (operations) => void invalidated.push(operations),
    },
    'inbox.complete',
    { id: ID, version: 6 },
  );
  expect(outcome.kind).toBe(kind);
  // Once, and at the version the page read: a newer one is never tried on the person's behalf.
  expect(sent).toEqual([['inbox.complete', { id: ID, version: 6 }]]);
  expect(invalidated).toEqual(readAgain.map((names) => [...names]));
});

test.each([
  [401, 'signed-out'],
  [412, 'someone-else'],
] as const)('a session that changed (%i) is told apart from a failure', async (status, change) => {
  const reason = await refusedWith(status);
  const outcome = await changeCapture(
    { call: () => Promise.reject(reason), invalidate: () => undefined },
    'inbox.reopen',
    { id: ID, version: 7 },
  );
  expect(outcome).toEqual({ kind: 'refused', change, reason });
});

test('a capture comes from a phone only when the page is narrow and worked with a finger', () => {
  const asked: string[] = [];
  const where = (matches: boolean) =>
    captureSourceHere((query) => {
      asked.push(query);
      return { matches };
    });
  expect([where(true), where(false)]).toEqual(['phone', 'typed']);
  expect(new Set(asked)).toEqual(new Set(['(width < 760px) and (pointer: coarse)']));
});
