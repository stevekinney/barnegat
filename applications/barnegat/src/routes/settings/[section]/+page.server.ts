import { error } from '@lostgradient/velveteen/server';

import { shippedSection } from '../../../settings/sections.ts';
import type { PageServerLoad } from './$types';

export const load = (({ params }) => {
  const section = shippedSection(params.section);
  if (section === undefined) throw error(404, 'Not Found');
  return { section };
}) satisfies PageServerLoad;
