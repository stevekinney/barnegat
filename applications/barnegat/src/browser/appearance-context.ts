// How the Appearance setting shows a pick before it is saved: the page takes the theme at once,
// and goes back to the saved one if the pick is given up.
import type { Settings } from '@barnegat/protocol';
import { createContext } from 'svelte';

export interface AppearancePreview {
  /** The appearance to show in place of the saved one, while there is one. */
  picked: Settings['appearance'] | undefined;
}

export const [getAppearancePreview, setAppearancePreview] = createContext<AppearancePreview>();
