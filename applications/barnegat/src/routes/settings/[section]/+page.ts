import type { PageMetadata } from './$types';

export const metadata = (({ data }) => ({
  title: `${data.section.label}, Settings`,
})) satisfies PageMetadata;
