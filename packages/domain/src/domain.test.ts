import { describe, expect, it } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CAPTURE_STATES,
  CHANGE_SUBJECT_KINDS,
  RECORD_KINDS,
  checkOwnership,
  endOfWholeDay,
  instantFromMilliseconds,
  isBlankCapture,
  isRecordKind,
  isTimeZone,
  nextWholeDay,
  parseInstant,
  parseWholeDay,
  startOfWholeDay,
  wholeDayOf,
  type Instant,
  type WholeDay,
} from './index.ts';

function instant(value: string): Instant {
  const parsed = parseInstant(value);
  if (parsed === undefined) throw new Error(`${value} is not an instant`);
  return parsed;
}

function day(value: string): WholeDay {
  const parsed = parseWholeDay(value);
  if (parsed === undefined) throw new Error(`${value} is not a whole day`);
  return parsed;
}

describe('record kinds', () => {
  it('names every kind once, in lowercase words joined by hyphens', () => {
    expect(new Set(RECORD_KINDS).size).toBe(RECORD_KINDS.length);
    for (const kind of RECORD_KINDS) expect(kind).toMatch(/^[a-z]+(-[a-z]+)*$/);
  });

  it('knows a capture and refuses anything unlisted', () => {
    expect(isRecordKind('capture')).toBe(true);
    expect(isRecordKind('Capture')).toBe(false);
    expect(isRecordKind('settings')).toBe(false);
    expect(isRecordKind(undefined)).toBe(false);
  });

  it('lets the change feed name settings as well as every record kind', () => {
    expect(CHANGE_SUBJECT_KINDS).toEqual([...RECORD_KINDS, 'settings']);
  });

  it('starts a capture unprocessed and gives it three ways out of the Inbox', () => {
    expect(CAPTURE_STATES).toEqual(['unprocessed', 'clarified', 'discarded', 'done']);
  });

  it.each([
    ['', true],
    ['   \n\t', true],
    ['  call the dentist ', false],
  ])('decides whether %j is blank without changing it', (text, blank) => {
    expect(isBlankCapture(text)).toBe(blank);
  });
});

describe('dates', () => {
  it.each([
    ['2026-12-22T20:53:26.661Z', true],
    ['2026-12-22T20:53:26Z', false],
    ['2026-12-22T20:53:26.661+00:00', false],
    ['2026-02-30T00:00:00.000Z', false],
    ['2026-12-22', false],
    ['', false],
  ])('reads %j as an instant: %j', (value, valid) => {
    expect(parseInstant(value) !== undefined).toBe(valid);
  });

  it.each([
    ['2026-12-22', true],
    ['2028-02-29', true],
    ['2026-02-29', false],
    ['2026-13-01', false],
    ['2026-12-22T00:00:00.000Z', false],
    ['22/12/2026', false],
  ])('reads %j as a whole day: %j', (value, valid) => {
    expect(parseWholeDay(value) !== undefined).toBe(valid);
  });

  it('keeps an instant and a whole day apart in the type system', () => {
    const moment = instantFromMilliseconds(0);
    const date = day('2026-12-22');
    // @ts-expect-error a whole day is not an instant
    const wrongInstant: Instant = date;
    // @ts-expect-error an instant is not a whole day
    const wrongDay: WholeDay = moment;
    expect([wrongInstant, wrongDay]).toHaveLength(2);
  });

  it('writes an instant in UTC with milliseconds', () => {
    expect(instantFromMilliseconds(Date.UTC(2026, 11, 22, 20, 53, 26, 661))).toBe(
      instant('2026-12-22T20:53:26.661Z'),
    );
    expect(() => instantFromMilliseconds(Number.NaN)).toThrow(RangeError);
  });

  it.each([
    // One moment is two different dates, depending on where the person is.
    ['2026-12-23T04:30:00.000Z', 'America/Los_Angeles', '2026-12-22'],
    ['2026-12-23T04:30:00.000Z', 'Europe/London', '2026-12-23'],
    ['2026-12-23T04:30:00.000Z', 'Pacific/Kiritimati', '2026-12-23'],
    ['2026-12-22T09:59:59.999Z', 'Pacific/Kiritimati', '2026-12-22'],
  ])('finds the date at %s in %s', (moment, timeZone, date) => {
    expect(wholeDayOf(instant(moment), timeZone)).toBe(day(date));
  });

  it.each([
    ['2026-12-22', 'America/Los_Angeles', '2026-12-22T08:00:00.000Z'],
    ['2026-07-01', 'America/Los_Angeles', '2026-07-01T07:00:00.000Z'],
    ['2026-12-22', 'UTC', '2026-12-22T00:00:00.000Z'],
    ['2026-12-22', 'Asia/Kolkata', '2026-12-21T18:30:00.000Z'],
    // Clocks go forward at 02:00 on this day, so it still starts at midnight Pacific Standard Time.
    ['2026-03-08', 'America/Los_Angeles', '2026-03-08T08:00:00.000Z'],
    // Midnight does not exist here on this day: clocks jump from 00:00 to 01:00.
    ['2026-03-29', 'Asia/Beirut', '2026-03-28T22:00:00.000Z'],
  ])('opens %s in %s at %s', (date, timeZone, moment) => {
    expect(startOfWholeDay(day(date), timeZone)).toBe(instant(moment));
  });

  it('runs a date-only deadline through the whole day, daylight saving included', () => {
    const date = day('2026-03-08');
    const zone = 'America/Los_Angeles';
    expect(endOfWholeDay(date, zone)).toBe(instant('2026-03-09T07:00:00.000Z'));
    const length = Date.parse(endOfWholeDay(date, zone)) - Date.parse(startOfWholeDay(date, zone));
    expect(length).toBe(23 * 60 * 60 * 1000);
  });

  it('steps a whole day across a month and a year', () => {
    expect(nextWholeDay(day('2026-12-31'))).toBe(day('2027-01-01'));
    expect(nextWholeDay(day('2028-02-28'))).toBe(day('2028-02-29'));
  });

  it.each([
    ['America/Los_Angeles', true],
    ['UTC', true],
    ['Asia/Kolkata', true],
    ['Asia/Calcutta', true],
    ['Etc/GMT+5', true],
    ['Mars/Olympus_Mons', false],
    ['+05:00', false],
    ['-0800', false],
    ['america/los_angeles', false],
    ['', false],
  ])('knows whether %j is a time zone: %j', (timeZone, known) => {
    expect(isTimeZone(timeZone)).toBe(known);
  });
});

describe('ownership', () => {
  it.each([
    ['person-a', 'person-a', 'owned'],
    ['person-a', 'person-b', 'not-found'],
    ['person-a', '', 'not-found'],
    ['', '', 'not-found'],
    ['person-a', 'PERSON-A', 'not-found'],
  ] as const)('object of %j asked by %j is %s', (owner, caller, result) => {
    expect(checkOwnership(owner, caller)).toBe(result);
  });
});

describe('the package', () => {
  it('imports no Cloudflare code, so its rules run anywhere', () => {
    const directory = import.meta.dir;
    const sources = readdirSync(directory).filter((name) => name.endsWith('.ts'));
    expect(sources.length).toBeGreaterThan(3);
    for (const name of sources.filter((source) => !source.endsWith('.test.ts'))) {
      const text = readFileSync(join(directory, name), 'utf8');
      expect(text).not.toMatch(/from\s+['"](?:cloudflare:|@cloudflare\/)/);
    }
    const manifest = readFileSync(join(directory, '..', 'package.json'), 'utf8');
    expect(manifest).not.toContain('cloudflare');
  });
});
