/**
 * The kinds of record Barnegat keeps. A record's kind is stored beside it and named in the change
 * feed, so the list only grows: removing or renaming a kind would orphan rows already written.
 *
 * @module record-kinds
 */

export const RECORD_KINDS = [
  'user',
  'capture',
  'action',
  'project',
  'person',
  'agenda-topic',
  'commitment',
  'area',
  'context',
  'resource',
  'attachment',
  'idea',
  'calendar-item',
  'reminder',
  'review',
  'guidance',
  'learned-rule',
  'agent-run',
  'draft',
] as const;

export type RecordKind = (typeof RECORD_KINDS)[number];

export function isRecordKind(value: unknown): value is RecordKind {
  return typeof value === 'string' && (RECORD_KINDS as readonly string[]).includes(value);
}

/**
 * Where a capture stands. A capture starts `unprocessed` and leaves the Inbox once it is
 * clarified into something else, discarded, or done on the spot.
 */
export const CAPTURE_STATES = ['unprocessed', 'clarified', 'discarded', 'done'] as const;

export type CaptureState = (typeof CAPTURE_STATES)[number];

/**
 * What a row in the change feed can name: a record, or the person's settings, which are one row
 * rather than a record with an id of its own.
 */
export const CHANGE_SUBJECT_KINDS = [...RECORD_KINDS, 'settings'] as const;

export type ChangeSubjectKind = (typeof CHANGE_SUBJECT_KINDS)[number];

/** Whether a capture's words say anything. Trimming only decides this: the stored text is untouched. */
export function isBlankCapture(text: string): boolean {
  return text.trim().length === 0;
}
