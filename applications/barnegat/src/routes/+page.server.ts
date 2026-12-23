import type { PageServerLoad } from './$types';

export const load = (({ locals }) => {
  return { signIn: locals.signIn, signOutPath: locals.signOutPath };
}) satisfies PageServerLoad;
