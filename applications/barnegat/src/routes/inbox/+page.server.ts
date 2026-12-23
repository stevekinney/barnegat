// The Inbox page's server side. It reads and writes through the operation catalog, as the
// session's person, exactly as the page's own code and every other client does.
import { CAPTURE_TEXT_MAXIMUM_LENGTH, catalog } from '@barnegat/protocol';
import { error, fail, type RequestEvent } from '@lostgradient/velveteen/server';

import type { PageServerLoad } from './$types';

function signedIn(locals: RequestEvent['locals']) {
  const { session, operations } = locals;
  // The Worker refuses a signed-out request before this runs; this keeps the types honest.
  if (session === undefined || operations === undefined)
    throw error(401, 'Sign in to see this page.');
  return { session, operations };
}

export const load = (async ({ locals }) => {
  const { session, operations } = signedIn(locals);
  return {
    person: { id: session.personId, displayName: session.displayName },
    inbox: await operations.call(catalog['inbox.list'], {}),
    // The id of the capture this page will make. A form sent twice names the same capture, so
    // it is saved once.
    captureId: crypto.randomUUID(),
    signOutPath: locals.signOutPath,
  };
}) satisfies PageServerLoad;

export const actions = {
  default: async ({ request, locals }: RequestEvent) => {
    const { operations } = signedIn(locals);
    const form = await request.formData();
    const entered = form.get('text');
    const text = typeof entered === 'string' ? entered : '';
    const input = catalog['inbox.capture'].input.safeParse({ id: form.get('id'), text });
    if (!input.success) {
      const message =
        text.trim() === ''
          ? 'Write something first.'
          : text.length > CAPTURE_TEXT_MAXIMUM_LENGTH
            ? `A capture is at most ${CAPTURE_TEXT_MAXIMUM_LENGTH.toLocaleString('en-US')} characters.`
            : 'That could not be saved. Reload the page and try again.';
      return fail(422, { message, text });
    }
    try {
      const saved = await operations.call(catalog['inbox.capture'], input.data);
      // The next capture gets its own id.
      return { savedId: saved.item.id, nextCaptureId: crypto.randomUUID() };
    } catch (failure) {
      if (operations.faultOf(failure) !== 'Conflict') throw failure;
      return fail(409, {
        message:
          'That was already saved with different words. Try again to save these words as a new capture.',
        text,
      });
    }
  },
};
