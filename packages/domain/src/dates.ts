/**
 * The two kinds of date Barnegat keeps, which never convert into each other without a time zone.
 *
 * An **instant** is a moment: the same everywhere, written in UTC. A **whole day** is a calendar
 * date with no time, and which moments it covers depends on where the person is. Keeping them as
 * different types stops a date-only deadline from being stored as midnight UTC and then read as
 * the evening before.
 *
 * @module dates
 */

declare const instantBrand: unique symbol;
declare const wholeDayBrand: unique symbol;

/** A moment, as an ISO 8601 UTC timestamp with milliseconds: `2026-12-22T20:53:26.661Z`. */
export type Instant = string & { readonly [instantBrand]: true };

/** A calendar date with no time or zone: `2026-12-22`. */
export type WholeDay = string & { readonly [wholeDayBrand]: true };

const INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const WHOLE_DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The time zone a person gets until their browser reports one. */
export const DEFAULT_TIME_ZONE = 'America/Los_Angeles';

/** Whether `value` is an instant exactly as Barnegat writes them. */
export function isInstant(value: string): value is Instant {
  if (!INSTANT_PATTERN.test(value)) return false;
  const milliseconds = Date.parse(value);
  if (Number.isNaN(milliseconds)) return false;
  // `Date.parse` rolls an impossible date such as 30 February over; the round trip catches it.
  return new Date(milliseconds).toISOString() === value;
}

/** Whether `value` is a real calendar date written as a whole day. */
export function isWholeDay(value: string): value is WholeDay {
  const match = WHOLE_DAY_PATTERN.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

export function instantFromMilliseconds(milliseconds: number): Instant {
  if (!Number.isFinite(milliseconds)) throw new RangeError('An instant needs a finite time');
  const instant = new Date(milliseconds).toISOString();
  if (!isInstant(instant)) throw new RangeError('That time is outside the years an instant covers');
  return instant;
}

function wholeDayFromParts(year: number, month: number, day: number): WholeDay {
  const text = `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
  if (!isWholeDay(text)) throw new RangeError(`${text} is not a calendar date`);
  return text;
}

export function millisecondsOfInstant(instant: Instant): number {
  return Date.parse(instant);
}

/** `value` as an instant, or `undefined` when it is not one exactly as Barnegat writes them. */
export function parseInstant(value: string): Instant | undefined {
  return isInstant(value) ? value : undefined;
}

/** `value` as a whole day, or `undefined` when it is not a real calendar date. */
export function parseWholeDay(value: string): WholeDay | undefined {
  return isWholeDay(value) ? value : undefined;
}

/**
 * Whether `timeZone` is an IANA name the runtime knows, written as IANA writes it. The runtime also
 * takes a fixed offset such as `+05:00`, which has no daylight saving, and a name in any case,
 * which would match nothing in a list of zones.
 */
export function isTimeZone(timeZone: string): boolean {
  if (timeZone.length === 0 || /^[+-]/.test(timeZone)) return false;
  try {
    const known = new Intl.DateTimeFormat('en-US', { timeZone }).resolvedOptions().timeZone;
    // An older name may resolve to its newer one, so only a difference in case alone is refused.
    return known === timeZone || known.toLowerCase() !== timeZone.toLowerCase();
  } catch {
    return false;
  }
}

type WallClock = { year: number; month: number; day: number; hour: number; minute: number };

function wallClockAt(milliseconds: number, timeZone: string): WallClock {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(milliseconds));
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: read('hour'),
    minute: read('minute'),
  };
}

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0');
}

function partsOf(day: WholeDay): { year: number; month: number; date: number } {
  return {
    year: Number(day.slice(0, 4)),
    month: Number(day.slice(5, 7)),
    date: Number(day.slice(8, 10)),
  };
}

/** The calendar date it is in `timeZone` at `instant`. */
export function wholeDayOf(instant: Instant, timeZone: string): WholeDay {
  const clock = wallClockAt(millisecondsOfInstant(instant), timeZone);
  return wholeDayFromParts(clock.year, clock.month, clock.day);
}

/** The whole day after `day`. */
export function nextWholeDay(day: WholeDay): WholeDay {
  const { year, month, date } = partsOf(day);
  const next = new Date(Date.UTC(year, month - 1, date + 1));
  return wholeDayFromParts(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate());
}

/**
 * The first moment of `day` in `timeZone`: when something available on a date opens.
 *
 * A zone's offset changes with daylight saving, so the offset is read at the guess and applied
 * until the guess lands on the day's first minute. Where a zone skips midnight, the day starts at
 * the first moment that exists.
 */
export function startOfWholeDay(day: WholeDay, timeZone: string): Instant {
  const { year, month, date } = partsOf(day);
  const target = Date.UTC(year, month - 1, date);
  let guess = target;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const clock = wallClockAt(guess, timeZone);
    const shown = Date.UTC(clock.year, clock.month - 1, clock.day, clock.hour, clock.minute);
    if (shown === target) break;
    guess += target - shown;
  }
  // A skipped midnight leaves the guess on the previous day; step to the day's first real minute.
  while (wholeDayOf(instantFromMilliseconds(guess), timeZone) < day) guess += 60_000;
  return instantFromMilliseconds(guess);
}

/**
 * The moment `day` ends in `timeZone`, which is when the next day starts. A date-only deadline
 * runs through its day, so it is missed at this moment and not before.
 */
export function endOfWholeDay(day: WholeDay, timeZone: string): Instant {
  return startOfWholeDay(nextWholeDay(day), timeZone);
}
