import { describe, expect, it } from 'bun:test';
import {
  CAPTURE_EVENTS,
  CAPTURE_SOURCES,
  CAPTURE_STATES,
  CLIENT_CAPTURE_SOURCES,
  captureEventInto,
  decideCaptureEvent,
  type CaptureDecision,
  type CaptureEvent,
  type CaptureState,
} from './index.ts';

// The capture is at version 7. A caller who read it then says 7; a late retry says 6.
const CURRENT = 7;

type Row = readonly [
  event: CaptureEvent,
  state: CaptureState,
  upToDate: CaptureDecision,
  late: CaptureDecision,
];

const table: readonly Row[] = [
  // A tick. The late retry of one that was undone since must not tick the capture off again.
  ['checked-off', 'unprocessed', 'apply', 'stale'],
  ['checked-off', 'done', 'already', 'already'],
  ['checked-off', 'clarified', 'refuse', 'stale'],
  ['checked-off', 'discarded', 'refuse', 'stale'],
  // Undo. The late retry of one whose capture was ticked off again must not undo the second tick.
  ['undone', 'done', 'apply', 'stale'],
  ['undone', 'unprocessed', 'already', 'already'],
  ['undone', 'clarified', 'refuse', 'stale'],
  ['undone', 'discarded', 'refuse', 'stale'],
  // A discarded capture put back in the Inbox.
  ['restored', 'discarded', 'apply', 'stale'],
  ['restored', 'unprocessed', 'already', 'already'],
  ['restored', 'done', 'refuse', 'stale'],
  ['restored', 'clarified', 'refuse', 'stale'],
  ['discarded', 'unprocessed', 'apply', 'stale'],
  ['discarded', 'discarded', 'already', 'already'],
  ['discarded', 'done', 'refuse', 'stale'],
  ['discarded', 'clarified', 'refuse', 'stale'],
  ['clarified', 'unprocessed', 'apply', 'stale'],
  ['clarified', 'clarified', 'already', 'already'],
  ['clarified', 'done', 'refuse', 'stale'],
  ['clarified', 'discarded', 'refuse', 'stale'],
];

describe('what may happen to a capture', () => {
  it('is decided for every event in every state', () => {
    const covered = table.map(([event, state]) => `${event} ${state}`);
    const every = CAPTURE_EVENTS.flatMap((event) =>
      CAPTURE_STATES.map((state) => `${event} ${state}`),
    );
    expect(covered.toSorted()).toEqual(every.toSorted());
  });

  it.each([...table])(
    '%s on a capture that is %s: %s, or %s when late',
    (event, state, now, late) => {
      const capture = { state, version: CURRENT };
      expect(decideCaptureEvent(event, capture, CURRENT)).toBe(now);
      expect(decideCaptureEvent(event, capture, CURRENT - 1)).toBe(late);
      // A version nobody was given yet is no better than an old one.
      expect(decideCaptureEvent(event, capture, CURRENT + 1)).toBe(late);
    },
  );

  it('leaves a capture where the event says', () => {
    expect(CAPTURE_EVENTS.map((event) => [event, captureEventInto(event)])).toEqual([
      ['checked-off', 'done'],
      ['undone', 'unprocessed'],
      ['clarified', 'clarified'],
      ['discarded', 'discarded'],
      ['restored', 'unprocessed'],
    ]);
  });
});

describe('where a capture comes from', () => {
  it('is typed or from the phone, which are also all a client may say', () => {
    expect([...CLIENT_CAPTURE_SOURCES]).toEqual(['typed', 'phone']);
    expect([...CAPTURE_SOURCES]).toEqual(['typed', 'phone']);
  });
});
