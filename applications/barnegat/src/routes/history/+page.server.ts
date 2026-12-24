import { error } from '@lostgradient/velveteen/server';

import { readHistoryPage } from '../../server/history-page.ts';
import type { PageServerLoad } from './$types';

export const load = (({ locals: { operations }, url }) => {
  // The Worker refuses a signed-out request before this runs; this keeps the types honest.
  if (operations === undefined) throw error(401, 'Sign in to see this page.');
  return readHistoryPage(operations, url);
}) satisfies PageServerLoad;
