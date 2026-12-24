import type { PageServerLoad } from './$types';

export const load = (({ locals }) => {
  return {
    signIn: locals.signIn,
    signOutPath: locals.signOutPath,
    indexable: locals.indexable === true,
  };
}) satisfies PageServerLoad;
