import type { PageServerLoad } from './$types';

import { resolveEnvironment } from '../environment-configuration.ts';

export const load = (({ platform }) => {
  const { environment } = resolveEnvironment(platform);
  return { environment };
}) satisfies PageServerLoad;
