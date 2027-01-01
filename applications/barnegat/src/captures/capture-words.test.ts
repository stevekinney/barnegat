import { describe, expect, it } from 'bun:test';

import { parseInstant } from '@barnegat/domain';
import type { Capture } from '@barnegat/protocol';

import {
  byDayClosed,
  capturedLabel,
  closedLabel,
  dayLabel,
  finishedLabel,
  lastClarifiedLabel,
  skippedLabel,
  sourceLabel,
  timeLabel,
  waitingLabel,
  type PersonClock,
} from './capture-words.ts';

function clockAt(time: string, timeZone: string): PersonClock {
  const now = parseInstant(time);
  if (now === undefined) throw new TypeError('The test’s own time is wrong');
  return { now, timeZone };
}

// 10:00 on 9 November in Los Angeles, and 03:00 on 10 November in Tokyo.
const NOW = '2026-11-09T18:00:00.000Z';
const losAngeles = clockAt(NOW, 'America/Los_Angeles');
const tokyo = clockAt(NOW, 'Asia/Tokyo');

function closed(id: string, closedAt: string, state: Capture['state'] = 'done'): Capture {
  return {
    id,
    kind: 'capture',
    state,
    text: id,
    note: '',
    source: 'typed',
    capturedAt: '2026-11-01T00:00:00.000Z',
    closedAt,
    skippedAt: null,
    draft: null,
    version: 1,
  };
}

describe('a capture’s times', () => {
  it.each([
    ['2026-11-09T17:12:00.000Z', losAngeles, 'Captured today, 9:12\u00a0am'],
    ['2026-11-09T07:30:00.000Z', losAngeles, 'Captured Nov\u00a08'],
    ['2026-11-09T17:12:00.000Z', tokyo, 'Captured today, 2:12\u00a0am'],
    ['2026-11-07T18:00:00.000Z', losAngeles, 'Captured Nov\u00a07'],
    ['2025-11-07T18:00:00.000Z', losAngeles, 'Captured Nov\u00a07,\u00a02025'],
  ])('reads %s as %#', (time, clock, words) => {
    expect(capturedLabel(time, clock)).toBe(words);
  });

  it.each([
    ['2026-11-09T08:05:00.000Z', '12:05\u00a0am'],
    ['2026-11-09T20:00:00.000Z', '12:00\u00a0pm'],
    ['2026-11-10T00:10:00.000Z', '4:10\u00a0pm'],
  ])('writes the clock time of %s in the person’s zone', (time, words) => {
    expect(timeLabel(time, 'America/Los_Angeles')).toBe(words);
  });

  it('counts yesterday by the calendar, across a clock change and a new year', () => {
    // Clocks went back on 1 November 2026, so that day had 25 hours.
    expect(
      dayLabel('2026-11-01T07:30:00.000Z', clockAt('2026-11-02T20:00:00.000Z', 'America/New_York')),
    ).toBe('Yesterday');
    expect(
      dayLabel('2026-12-31T12:00:00.000Z', clockAt('2027-01-01T12:00:00.000Z', 'Europe/London')),
    ).toBe('Yesterday');
  });

  it('gives a closed capture’s time only on the day itself', () => {
    expect(closedLabel('2026-11-09T17:12:00.000Z', losAngeles)).toBe('Today, 9:12\u00a0am');
    expect(closedLabel('2026-11-08T17:12:00.000Z', losAngeles)).toBe('Yesterday');
    expect(closedLabel('2026-11-06T17:12:00.000Z', losAngeles)).toBe('Nov\u00a06');
  });

  it('says when a capture was skipped and last clarified', () => {
    expect(skippedLabel('2026-11-08T17:12:00.000Z', losAngeles)).toBe('Skipped Nov\u00a08');
    expect(lastClarifiedLabel('2026-11-09T00:10:00.000Z', losAngeles)).toBe(
      'Last capture clarified Nov\u00a08, 4:10\u00a0pm.',
    );
  });
});

describe('what waits', () => {
  it.each([
    [{ unprocessed: 9, drafts: 2 }, '9 unprocessed, 2 drafts in progress, oldest from Oct\u00a028'],
    [{ unprocessed: 3, drafts: 1 }, '3 unprocessed, 1 draft in progress, oldest from Oct\u00a028'],
    [{ unprocessed: 1, drafts: 0 }, '1 unprocessed, oldest from Oct\u00a028'],
  ])('sums up %o', (count, words) => {
    const oldestCapturedAt = '2026-10-28T18:00:00.000Z';
    expect(waitingLabel({ ...count, oldestCapturedAt }, losAngeles)).toBe(words);
  });
});

it('names where a capture was typed', () => {
  expect([sourceLabel('typed'), sourceLabel('phone')]).toEqual([
    'Typed on desktop',
    'Typed on phone',
  ]);
});

describe('done captures by day', () => {
  it('groups them under the day they closed, in the order they came', () => {
    const items = [
      closed('a', '2026-11-09T00:10:00.000Z'),
      closed('b', '2026-11-08T17:02:00.000Z', 'clarified'),
      closed('c', '2026-11-07T02:30:00.000Z'),
    ];
    const days = byDayClosed(items, losAngeles);
    expect(days.map((day) => [day.label, day.items.map(({ id }) => id)])).toEqual([
      ['Yesterday', ['a', 'b']],
      ['Nov\u00a06', ['c']],
    ]);
    expect(items.map((item) => finishedLabel(item, 'America/Los_Angeles'))).toEqual([
      'Checked off 4:10\u00a0pm',
      'Clarified 9:02\u00a0am',
      'Checked off 6:30\u00a0pm',
    ]);
  });
});
