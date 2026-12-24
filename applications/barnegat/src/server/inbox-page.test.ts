// The Inbox page's server side when the person's records can't be reached. The built Worker's tests
// cover what it does when they can.
import { afterAll, describe, expect, spyOn, test } from 'bun:test';

import { CAPTURE_ID_AND_PERSON_FIELD, writeCaptureIdAndPerson } from '../browser/capture-form.ts';
import { captureFromForm, readInboxPage } from './inbox-page.ts';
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

describe('the Inbox page, when the records can’t be reached', () => {
  const logged = spyOn(console, 'error').mockImplementation(() => undefined);
  afterAll(() => {
    logged.mockRestore();
  });

  test('still opens, with a form that can be used and no list', async () => {
    const page = await readInboxPage({ operations });
    expect(page.inbox).toBeUndefined();
    expect(page.captureId).toMatch(/^[0-9a-f-]{36}$/);
  });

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
      expect(await captureFromForm(formWith(text, value), { session, operations })).toMatchObject({
        status,
        data: { message, text },
      });
      expect(calls).toBe(0);
    },
  );
});
