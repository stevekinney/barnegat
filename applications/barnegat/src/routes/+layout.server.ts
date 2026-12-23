// What the frame around every page needs. Neither read may cost anybody the page they asked for,
// so one that fails is left out: the count isn't shown, and the theme follows the system.
import { catalog } from '@barnegat/protocol';

import type { LayoutServerLoad } from './$types';

export const load = (async ({ locals }) => {
  const { session, operations } = locals;
  if (session === undefined || operations === undefined) return { signedIn: undefined };
  const [settings, inboxCount] = await Promise.all([
    locals.settings?.(),
    operations.callIfPossible(catalog['inbox.count'], {}),
  ]);
  return {
    signedIn: {
      person: { id: session.personId, displayName: session.displayName },
      settings,
      inboxCount,
    },
  };
}) satisfies LayoutServerLoad;
