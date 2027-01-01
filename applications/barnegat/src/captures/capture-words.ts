// The words a list puts beside a capture: when it was caught, where, and what became of it. Times
// are read in the person's time zone, which the caller passes, so a page says the same on the
// server and in the browser.
import {
  parseInstant,
  wholeDayOf,
  type CaptureSource,
  type Instant,
  type WholeDay,
} from '@barnegat/domain';
import type { Capture } from '@barnegat/protocol';

/** Where and when the person is. */
export interface PersonClock {
  readonly timeZone: string;
  readonly now: Instant;
}

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

/** A time a record holds. The protocol has already checked it, so another kind is a mistake here. */
function instantOf(time: string): Instant {
  const instant = parseInstant(time);
  if (instant === undefined) throw new TypeError('A record’s time is an instant');
  return instant;
}

function dayBefore(day: WholeDay): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

/** `Nov 7`, with the year when it isn't this one. No line breaks inside it. */
function dateLabel(day: WholeDay, today: WholeDay): string {
  const [year = '', month = '', date = ''] = day.split('-');
  const label = `${MONTHS[Number(month) - 1] ?? month}\u00a0${String(Number(date))}`;
  return year === today.slice(0, 4) ? label : `${label},\u00a0${year}`;
}

/** `4:10 pm`, which no line breaks inside. */
export function timeLabel(time: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    hourCycle: 'h12',
  }).formatToParts(new Date(instantOf(time)));
  const read = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';
  return `${read('hour')}:${read('minute')}\u00a0${read('dayPeriod').toLowerCase()}`;
}

/** The day something happened: `Today`, `Yesterday` or `Nov 6`. */
export function dayLabel(time: string, { now, timeZone }: PersonClock): string {
  const day = wholeDayOf(instantOf(time), timeZone);
  const today = wholeDayOf(now, timeZone);
  if (day === today) return 'Today';
  return day === dayBefore(today) ? 'Yesterday' : dateLabel(day, today);
}

/** The day in the middle of a sentence: `today` or `Nov 6`. */
function dayInSentence(time: string, { now, timeZone }: PersonClock): string {
  const day = wholeDayOf(instantOf(time), timeZone);
  const today = wholeDayOf(now, timeZone);
  return day === today ? 'today' : dateLabel(day, today);
}

/** `Captured today, 9:12 am` or `Captured Nov 7`. */
export function capturedLabel(capturedAt: string, clock: PersonClock): string {
  const day = dayInSentence(capturedAt, clock);
  return day === 'today'
    ? `Captured today, ${timeLabel(capturedAt, clock.timeZone)}`
    : `Captured ${day}`;
}

export function skippedLabel(skippedAt: string, clock: PersonClock): string {
  return `Skipped ${dayInSentence(skippedAt, clock)}`;
}

/** When a capture left the Inbox: `Today, 9:12 am`, `Yesterday` or `Nov 6`. */
export function closedLabel(closedAt: string, clock: PersonClock): string {
  const day = dayLabel(closedAt, clock);
  return day === 'Today' ? `Today, ${timeLabel(closedAt, clock.timeZone)}` : day;
}

const SOURCE_LABELS: Readonly<Record<CaptureSource, string>> = {
  typed: 'Typed on desktop',
  phone: 'Typed on phone',
};

export function sourceLabel(source: CaptureSource): string {
  return SOURCE_LABELS[source];
}

/** What the Inbox's header says waits: `3 unprocessed, 1 draft in progress, oldest from Oct 28`. */
export function waitingLabel(
  count: { unprocessed: number; drafts: number; oldestCapturedAt: string | null },
  clock: PersonClock,
): string {
  const { unprocessed, drafts, oldestCapturedAt } = count;
  return [
    `${String(unprocessed)} unprocessed`,
    ...(drafts > 0 ? [`${String(drafts)} ${drafts === 1 ? 'draft' : 'drafts'} in progress`] : []),
    ...(oldestCapturedAt === null ? [] : [`oldest from ${dayInSentence(oldestCapturedAt, clock)}`]),
  ].join(', ');
}

/** `Last capture clarified Nov 8, 4:10 pm.` */
export function lastClarifiedLabel(clarifiedAt: string, clock: PersonClock): string {
  const day = dayInSentence(clarifiedAt, clock);
  return `Last capture clarified ${day}, ${timeLabel(clarifiedAt, clock.timeZone)}.`;
}

/** What became of a capture that left the Inbox. */
export interface CaptureOutcome {
  readonly label: string;
  readonly detail: string;
}

const OUTCOMES: Readonly<Record<Capture['state'], CaptureOutcome | undefined>> = {
  unprocessed: undefined,
  done: { label: 'Checked off', detail: 'Checked off in the Inbox' },
  clarified: { label: 'Clarified', detail: 'Clarified, nothing saved' },
  discarded: { label: 'Discarded', detail: 'Discarded, nothing saved' },
};

export function outcomeOf(state: Capture['state']): CaptureOutcome | undefined {
  return OUTCOMES[state];
}

/** `Checked off 4:10 pm`: a row under its day, which already says the date. */
export function finishedLabel(
  { state, closedAt }: Pick<Capture, 'state' | 'closedAt'>,
  timeZone: string,
): string {
  const outcome = outcomeOf(state)?.label ?? '';
  return closedAt === null ? outcome : `${outcome} ${timeLabel(closedAt, timeZone)}`;
}

export interface FinishedDay {
  readonly label: string;
  readonly items: readonly Capture[];
}

/** Captures that are done, under the day each one closed. They keep the order they came in. */
export function byDayClosed(items: readonly Capture[], clock: PersonClock): FinishedDay[] {
  const days: { label: string; items: Capture[] }[] = [];
  for (const item of items) {
    const label = item.closedAt === null ? '' : dayLabel(item.closedAt, clock);
    const last = days.at(-1);
    if (last?.label === label) last.items.push(item);
    else days.push({ label, items: [item] });
  }
  return days;
}
