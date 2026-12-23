// The Appearance setting, and what it means for the page's theme.
import type { Settings } from '@barnegat/protocol';

export type Appearance = Settings['appearance'];

/** The value of `data-theme` for a saved appearance. With none, the theme follows the system. */
export function themeFor(appearance: Appearance | undefined): 'light' | 'dark' | undefined {
  return appearance === 'light' || appearance === 'dark' ? appearance : undefined;
}
