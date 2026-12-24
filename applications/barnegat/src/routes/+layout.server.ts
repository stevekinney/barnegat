// What the frame around every page needs. Neither read may cost anybody the page they asked for,
// so one that fails is left out: the count isn't shown, and the theme follows the system.
import { instantFromMilliseconds } from '@barnegat/domain';
import { catalog } from '@barnegat/protocol';

import type { LayoutServerLoad } from './$types';

export const load = (async ({ locals, url }) => {
  // A load runs again for a link only when something it read has changed. This one reads the
  // address, so every link asks again who is signed in: another tab may have signed out, or signed
  // in as someone else. The frame marks the open page by it.
  const address = url.href;
  const { session, operations } = locals;
  if (session === undefined || operations === undefined) return { signedIn: undefined };
  const [settings, inboxCount] = await Promise.all([
    locals.settings?.(),
    operations.callIfPossible(catalog['inbox.count'], {}),
  ]);
  return {
    signedIn: {
      address,
      person: { id: session.personId, displayName: session.displayName },
      settings,
      inboxCount,
      // The page says "today" by this until its own clock takes over, so both draw it the same.
      renderedAt: instantFromMilliseconds(Date.now()),
    },
  };
}) satisfies LayoutServerLoad;
