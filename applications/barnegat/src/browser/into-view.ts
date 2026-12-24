/**
 * Brings what just appeared into view, moving the page as little as that takes. A message about a
 * press far down a long list would otherwise appear where nobody is looking.
 */
export function intoView(element: Element): void {
  element.scrollIntoView({ block: 'nearest' });
}
