// What every page tells search engines and link previews. Almost every page is one person's own, so
// none may be indexed unless it says so itself. A page's title and description also go into its
// Open Graph tags, so neither may carry what somebody wrote.
import type { LayoutMetadata } from './$types';

export const metadata = { siteName: 'Barnegat', noindex: true } satisfies LayoutMetadata;
