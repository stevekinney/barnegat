import { sitemap } from '@lostgradient/velveteen/server';

import { isIndexed, resolveEnvironment } from '../../environment-configuration.ts';

// The root layout keeps every page out. Name a page here only when anybody may see it and its own
// metadata turns `noindex` off.
export const GET = sitemap({
  entries: ({ platform }) => (isIndexed(resolveEnvironment(platform)) ? ['/'] : []),
});
