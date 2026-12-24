/**
 * Barnegat's rules as plain code: what kinds of record exist, how dates work, and who owns what.
 * Nothing here knows about Cloudflare, HTTP or a database, so every rule runs in a unit test.
 *
 * @module domain
 */

export { CAPTURE_LINE_MAXIMUM_LENGTH, captureLine, plainTextOf } from './capture-text.ts';
export {
  CAPTURE_EVENTS,
  CAPTURE_SOURCES,
  CLIENT_CAPTURE_SOURCES,
  DEFAULT_CAPTURE_SOURCE,
  captureEventInto,
  decideCaptureEvent,
  type CaptureDecision,
  type CaptureEvent,
  type CaptureSource,
  type ClientCaptureSource,
} from './captures.ts';
export {
  DEFAULT_TIME_ZONE,
  endOfWholeDay,
  instantFromMilliseconds,
  isInstant,
  isTimeZone,
  isWholeDay,
  millisecondsOfInstant,
  nextWholeDay,
  parseInstant,
  parseWholeDay,
  startOfWholeDay,
  wholeDayOf,
  type Instant,
  type WholeDay,
} from './dates.ts';
export { checkOwnership, type OwnershipResult } from './ownership.ts';
export {
  CAPTURE_STATES,
  CHANGE_SUBJECT_KINDS,
  RECORD_KINDS,
  isBlankCapture,
  isRecordKind,
  type CaptureState,
  type ChangeSubjectKind,
  type RecordKind,
} from './record-kinds.ts';
export { matchesSearch, searchExcerpt, type ExcerptPart } from './search.ts';
