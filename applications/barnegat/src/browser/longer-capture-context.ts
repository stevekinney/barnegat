// How anything on a page opens the capture sheet, which belongs to the frame around every page.
import { createContext } from 'svelte';

import type { HandedWords } from './longer-capture-draft.ts';

export interface LongerCapture {
  /** Opens the sheet with what it was keeping, and with these words after that. */
  readonly open: (handed?: HandedWords) => void;
}

export const [getLongerCapture, setLongerCapture] = createContext<LongerCapture>();
