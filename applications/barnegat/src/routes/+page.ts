import type { PageMetadata } from './$types';

export const metadata = (({ data }) =>
  data.signedIn
    ? { title: 'Home' }
    : {
        title: 'Barnegat',
        description: 'A personal Getting Things Done app.',
        noindex: !data.indexable,
      }) satisfies PageMetadata;
