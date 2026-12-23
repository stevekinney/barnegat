// The Inbox page's server side when the person's records can't be reached. The built Worker's tests
// cover what it does when they can.
import { afterAll, describe, expect, spyOn, test } from 'bun:test';

import { captureFromForm, readInboxPage } from './inbox-page.ts';
import { operationsFor } from './operations.ts';

const session = {
  personId: '8d6a3c1e-6f0e-4c53-9d1b-0c4f3e2b7a10',
  displayName: 'Ada',
  method: 'browser-session',
} as const;

/** The operations of a person whose object fails every call. */
const operations = operationsFor(
  async () => new Response('broken', { status: 500 }),
  session,
  'request-1',
);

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
    const form = new FormData();
    form.set('id', crypto.randomUUID());
    form.set('text', 'Water the plants');
    expect(await captureFromForm(form, { session, operations })).toMatchObject({
      status: 503,
      data: { message: 'That couldn’t be saved. Try again in a moment.', text: 'Water the plants' },
    });
    expect(logged).toHaveBeenCalledTimes(1);
  });
});
