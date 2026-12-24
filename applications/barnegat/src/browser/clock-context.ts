// Where and when the person is, as the frame hands it to the pages inside.
import { createContext } from 'svelte';

import type { PersonClock } from '../captures/capture-words.ts';

export const [getClock, setClock] = createContext<PersonClock>();
