/**
 * What can happen to a capture, and where captures come from.
 *
 * @module captures
 */

import type { CaptureState } from './record-kinds.ts';

/**
 * The sources a person's own client may name. `phone` is the web app on a phone's screen, and
 * `typed` is everything else.
 */
export const CLIENT_CAPTURE_SOURCES = ['typed', 'phone'] as const;

export type ClientCaptureSource = (typeof CLIENT_CAPTURE_SOURCES)[number];

/**
 * Every source a stored capture can have. One the server decides, such as a connected client's,
 * joins this list and never the one above. The list only grows: it is stored with each capture.
 */
export const CAPTURE_SOURCES = [...CLIENT_CAPTURE_SOURCES] as const;

export type CaptureSource = (typeof CAPTURE_SOURCES)[number];

/** A capture whose source nobody named, which is every one saved before sources were kept. */
export const DEFAULT_CAPTURE_SOURCE: ClientCaptureSource = 'typed';

/**
 * What happens to a capture after it is saved. Each is kept with its time, under this name, so the
 * list only grows.
 */
export const CAPTURE_EVENTS = [
  'checked-off',
  'undone',
  'clarified',
  'discarded',
  'restored',
] as const;

export type CaptureEvent = (typeof CAPTURE_EVENTS)[number];

const MOVES: Readonly<Record<CaptureEvent, { from: CaptureState; into: CaptureState }>> = {
  'checked-off': { from: 'unprocessed', into: 'done' },
  undone: { from: 'done', into: 'unprocessed' },
  clarified: { from: 'unprocessed', into: 'clarified' },
  discarded: { from: 'unprocessed', into: 'discarded' },
  restored: { from: 'discarded', into: 'unprocessed' },
};

/** The state an event leaves a capture in. */
export function captureEventInto(event: CaptureEvent): CaptureState {
  return MOVES[event].into;
}

/**
 * What to do about a request for an event.
 *
 * - `apply`: do it.
 * - `already`: the capture is already where the event leads. This is a retry, a double press or a
 *   second tab, and it has nothing to do.
 * - `stale`: the capture has changed since the caller read it, so they were asking about something
 *   that is no longer there. This is what stops a tick that arrives late from ticking off a
 *   capture whose tick was undone in between.
 * - `refuse`: the event does not apply to a capture in this state.
 */
export type CaptureDecision = 'apply' | 'already' | 'stale' | 'refuse';

/** Decide on `event`, asked for by someone who last read the capture at `readVersion`. */
export function decideCaptureEvent(
  event: CaptureEvent,
  capture: { readonly state: CaptureState; readonly version: number },
  readVersion: number,
): CaptureDecision {
  const { from, into } = MOVES[event];
  // First, so a retry whose first answer was lost is told it worked, though the version moved.
  if (capture.state === into) return 'already';
  if (capture.version !== readVersion) return 'stale';
  return capture.state === from ? 'apply' : 'refuse';
}
