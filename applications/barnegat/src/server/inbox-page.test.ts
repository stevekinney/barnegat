// The Inbox page's server side when the person's records can't be reached. The built Worker's tests
// cover what it does when they can.
import { afterAll, describe, expect, spyOn, test } from 'bun:test';
import type { Capture } from '@barnegat/protocol';
import { z } from 'zod';

import { captureIdOf, draftAfterForm, type CaptureAnswer } from '../browser/capture-draft.ts';
import {
  CAPTURE_ID_AND_PERSON_FIELD,
  readCaptureIdAndPerson,
  writeCaptureIdAndPerson,
} from '../browser/capture-form.ts';
import { captureFromForm, readInboxPage, type SignedIn } from './inbox-page.ts';
import { operationsFor } from './operations.ts';

const session = {
  personId: '8d6a3c1e-6f0e-4c53-9d1b-0c4f3e2b7a10',
  displayName: 'Ada',
  method: 'browser-session',
} as const;

let calls = 0;

/** The operations of a person whose object fails every call. */
const operations = operationsFor(
  async () => {
    calls += 1;
    return new Response('broken', { status: 500 });
  },
  session,
  'request-1',
);

/** What the page's form sends. */
function formWith(text: string, idAndPerson?: string): FormData {
  const form = new FormData();
  form.set('text', text);
  if (idAndPerson !== undefined) form.set(CAPTURE_ID_AND_PERSON_FIELD, idAndPerson);
  return form;
}

/** A person's records, which lose the answer to the first capture they save. */
function forgetful() {
  const saved = new Map<string, string>();
  let lost = false;
  const router = async (_session: unknown, request: Request) => {
    const call = z
      .object({ id: z.string(), params: z.object({ id: z.string(), text: z.string() }) })
      .parse(await request.json());
    saved.set(call.params.id, call.params.text);
    if (!lost) {
      lost = true;
      throw new Error('The object was reset');
    }
    const item: Capture = {
      ...call.params,
      kind: 'capture',
      state: 'unprocessed',
      note: '',
      source: 'typed',
      capturedAt: '2026-12-23T00:00:00.000Z',
      closedAt: null,
      skippedAt: null,
      draft: null,
      version: 1,
    };
    return Response.json({ jsonrpc: '2.0', id: call.id, result: { item, version: 1 } });
  };
  const signedIn: SignedIn = { session, operations: operationsFor(router, session, 'request-1') };
  return { saved, signedIn };
}

/** The value on the Capture button of the page that shows `answer`, with these words in it. */
function buttonAfter(answer: CaptureAnswer, words?: string): string {
  const draft = draftAfterForm(answer, crypto.randomUUID());
  return writeCaptureIdAndPerson({
    captureId: captureIdOf(words === undefined ? draft : { ...draft, text: words }),
    personId: session.personId,
  });
}

/** Sends a form whose capture is saved and whose answer is lost. */
async function firstTry() {
  const { saved, signedIn } = forgetful();
  const captureId = crypto.randomUUID();
  const value = writeCaptureIdAndPerson({ captureId, personId: session.personId });
  const refused = await captureFromForm(formWith('Water the plants', value), signedIn);
  if (!('status' in refused)) throw new Error('The first try was answered');
  expect(refused.status).toBe(503);
  return { saved, signedIn, captureId, answer: refused.data };
}

describe('the Inbox page, when the records can’t be reached', () => {
  const logged = spyOn(console, 'error').mockImplementation(() => undefined);
  afterAll(() => {
    logged.mockRestore();
  });

  test.each(['all', 'done'] as const)(
    'still opens at %s, with a form that can be used and no list',
    async (show) => {
      const address = new URL(`https://barnegat.test/inbox?show=${show}`);
      const page = await readInboxPage({ operations }, address);
      expect(page).toMatchObject({
        address: { show, after: undefined },
        waiting: undefined,
        done: undefined,
      });
      expect(page.captureId).toMatch(/^[0-9a-f-]{36}$/);
    },
  );

  test('hands back what was typed when it can’t be saved, and writes the failure down', async () => {
    logged.mockClear();
    const form = formWith(
      'Water the plants',
      writeCaptureIdAndPerson({ captureId: crypto.randomUUID(), personId: session.personId }),
    );
    expect(await captureFromForm(form, { session, operations })).toMatchObject({
      status: 503,
      data: { message: 'That couldn’t be saved. Try again in a moment.', text: 'Water the plants' },
    });
    expect(logged).toHaveBeenCalledTimes(1);
  });

  test('saves once a capture whose answer was lost, when the form is sent again', async () => {
    const { saved, signedIn, captureId, answer } = await firstTry();
    const again = formWith(answer.text, buttonAfter(answer));
    const answered = await captureFromForm(again, signedIn);
    expect([...saved]).toEqual([[captureId, 'Water the plants']]);
    expect(answered).toMatchObject({ savedId: captureId });
  });

  test('gives different words written in place of such a capture an id of their own', async () => {
    const { captureId, answer } = await firstTry();
    const other = readCaptureIdAndPerson(buttonAfter(answer, 'Feed the cat'));
    expect(other?.captureId).toMatch(/^[0-9a-f-]{36}$/);
    expect(other?.captureId).not.toBe(captureId);
  });
});

describe('a form the Inbox page can’t save', () => {
  const text = 'Water the plants';
  const captureId = '3f2b8c1d-5a7e-4f90-8b6d-1c2e3a4b5d6f';
  const unreadable = 'That could not be saved. Reload the page and try again.';

  test.each([
    ['says nothing of its id or its person', undefined, 422, unreadable],
    ['names its id and nobody', captureId, 422, unreadable],
    ['names its person and no id', `:${session.personId}`, 422, unreadable],
    ['names an id that is not one', `first:${session.personId}`, 422, unreadable],
    [
      'was drawn for someone else',
      writeCaptureIdAndPerson({ captureId, personId: 'c2a9d3f4-0b1e-4a57-8f36-7e5d4c3b2a19' }),
      409,
      'You’re signed in as Ada now, so that wasn’t saved. Press Capture to save it to this Inbox.',
    ],
  ])(
    'gets its words back when it %s, and nothing is sent',
    async (_label, value, status, message) => {
      calls = 0;
      const answer = await captureFromForm(formWith(text, value), { session, operations });
      // Its id saved nothing, so the next try isn't tied to it.
      expect(answer).toMatchObject({ status, data: { message, text } });
      expect(answer).not.toHaveProperty('data.triedCaptureId');
      expect(calls).toBe(0);
    },
  );
});
