import { expect, test } from 'bun:test';

import { fetchAsPagePerson, sessionChangeIn } from './session-change.ts';

test.each([
  [401, 'signed-out'],
  [412, 'someone-else'],
] as const)('a %i answer fails as %s and leaves no request open', async (status, change) => {
  let cancelled = false;
  const body = new ReadableStream({
    cancel() {
      cancelled = true;
    },
  });
  const send = fetchAsPagePerson('person', () => Promise.resolve(new Response(body, { status })));

  const failure = await send('https://barnegat.test/').catch((error: unknown) => error);

  expect(sessionChangeIn(failure)).toBe(change);
  expect(cancelled).toBe(true);
});
