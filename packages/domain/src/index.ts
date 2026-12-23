/**
 * Barnegat's rules as plain code: what kinds of record exist, how dates work, and who owns what.
 * Nothing here knows about Cloudflare, HTTP or a database, so every rule runs in a unit test.
 *
 * @module domain
 */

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
