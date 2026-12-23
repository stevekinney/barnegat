import type { PageServerLoad } from './$types';

export const load = (({ locals }) => {
  return {
    person: locals.session === undefined ? undefined : { displayName: locals.session.displayName },
    signIn: locals.signIn,
    signOutPath: locals.signOutPath,
  };
}) satisfies PageServerLoad;
