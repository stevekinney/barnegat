import { redirect } from '@lostgradient/velveteen/server';

import { FIRST_SECTION, sectionPath } from '../../settings/sections.ts';
import type { PageServerLoad } from './$types';

/** Settings has no page of its own: it opens at its first section. */
export const load = (() => {
  throw redirect(307, sectionPath(FIRST_SECTION));
}) satisfies PageServerLoad;
