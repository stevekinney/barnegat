// Ticking a capture off, taking the tick back, and restoring a discarded one. Each names the version
// of the capture the page last read, so a late one can't undo what somebody did since. It is sent
// once: another try is the person's to make, and sends exactly the same thing.
import { catalog, type OperationOutput } from '@barnegat/protocol';
import type { CatalogHost } from '@lostgradient/backchannel-svelte';

import { isFault } from './catalog.ts';
import { readsChangedBy } from './live-updates.ts';
import { sessionChangeIn, type SessionChange } from './session-change.ts';

export type CaptureChangeName = 'inbox.complete' | 'inbox.reopen' | 'inbox.restore';

export type CaptureChangeOutcome =
  /** It is done, now or already. `item` is the capture as it stands. */
  | { readonly kind: 'changed'; readonly item: OperationOutput<'inbox.complete'>['item'] }
  /** Somebody changed the capture since the page read it, so nothing was done. The lists are read again. */
  | { readonly kind: 'overtaken' }
  /** The session ended or is someone else's. */
  | { readonly kind: 'refused'; readonly change: SessionChange; readonly reason: unknown }
  /** It may or may not have been done. Sending it again is safe. */
  | { readonly kind: 'failed' };

const OVERTAKEN = ['StaleRevision', 'Conflict', 'NotFound'] as const;

export async function changeCapture(
  host: Pick<CatalogHost, 'call' | 'invalidate'>,
  name: CaptureChangeName,
  { id, version }: { readonly id: string; readonly version: number },
): Promise<CaptureChangeOutcome> {
  try {
    const { item } = catalog[name].output.parse(await host.call(name, { id, version }));
    host.invalidate(readsChangedBy('capture'));
    return { kind: 'changed', item };
  } catch (reason) {
    const change = sessionChangeIn(reason);
    if (change !== undefined) return { kind: 'refused', change, reason };
    if (OVERTAKEN.some((code) => isFault(reason, code))) {
      host.invalidate(readsChangedBy('capture'));
      return { kind: 'overtaken' };
    }
    return { kind: 'failed' };
  }
}
