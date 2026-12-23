// The one change feed a page follows, as the frame around the page hands it to what is inside.
import { createContext } from 'svelte';

import type { ChangeSubscription } from './catalog.ts';

export const [getChanges, setChanges] = createContext<Pick<ChangeSubscription, 'version'>>();
