// The Inbox page's server side: `inbox-page.ts`, for whoever is signed in.
import { error, type RequestEvent } from '@lostgradient/velveteen/server';

import { captureFromForm, readInboxPage, type SignedIn } from '../../server/inbox-page.ts';
import type { PageServerLoad } from './$types';

function signedIn({ session, operations }: RequestEvent['locals']): SignedIn {
  // The Worker refuses a signed-out request before this runs; this keeps the types honest.
  if (session === undefined || operations === undefined) {
    throw error(401, 'Sign in to see this page.');
  }
  return { session, operations };
}

export const load = (({ locals, url }) =>
  readInboxPage(signedIn(locals), url)) satisfies PageServerLoad;

export const actions = {
  default: async ({ request, locals }: RequestEvent) => {
    const person = signedIn(locals);
    return captureFromForm(await request.formData(), person);
  },
};
