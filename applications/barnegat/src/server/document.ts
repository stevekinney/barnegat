// The HTML around every page. Velveteen's own template can't be told which request it is for, so
// the person's theme is written into the opening tag as the document leaves the Worker. The first
// frame a browser paints then already has it, with or without JavaScript.
import { themeFor, type Appearance } from '../settings/appearance.ts';

/**
 * Velveteen's document, drawn to the edges of a phone's screen: the tab bar then keeps clear of
 * the home indicator itself.
 */
export const DOCUMENT_TEMPLATE = [
  '<!doctype html><html lang="en"><head>',
  '<meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
  '%sveltekit.head%</head><body>%sveltekit.body%</body></html>',
].join('');

export function isDocument(response: Response): boolean {
  return response.headers.get('content-type')?.startsWith('text/html') ?? false;
}

/** `response` with the theme on its `<html>` tag. */
export function withTheme(response: Response, appearance: Appearance | undefined): Response {
  const theme = themeFor(appearance);
  if (theme === undefined || response.body === null) return response;
  return new HTMLRewriter()
    .on('html', {
      element(element) {
        element.setAttribute('data-theme', theme);
      },
    })
    .transform(response);
}
