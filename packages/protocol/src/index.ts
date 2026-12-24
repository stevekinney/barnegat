/**
 * Barnegat's protocol: the operation catalog and the shapes that cross the wire.
 *
 * @module protocol
 */

export {
  OPERATION_NAMES,
  READS_BY_CHANGE_KIND,
  catalog,
  isOperationName,
  unaryEntries,
  type Catalog,
  type CatalogEntry,
  type ClientOperationTypes,
  type OperationInput,
  type OperationName,
  type OperationOutput,
  type RestRoute,
  type RestSource,
  type SubscriptionEntry,
  type SubscriptionOperationName,
  type UnaryEntry,
  type UnaryOperationName,
} from './catalog.ts';
export {
  REST_FAULTS,
  SERVER_FAULT_HEADER,
  restErrorForStatus,
  restFaultBody,
  restFaultResponse,
  type RestFaultBody,
} from './faults.ts';
export {
  API_PATH,
  PAGE_PERSON_HEADER,
  apiAddress,
  isLoopbackHostname,
  publicOriginSchema,
} from './public-origin.ts';
export {
  APPEARANCES,
  CAPTURE_NOTE_MAXIMUM_LENGTH,
  CAPTURE_TEXT_MAXIMUM_LENGTH,
  HISTORY_FILTERS,
  INBOX_FILTERS,
  PAGE_SIZE,
  SEARCH_MAXIMUM_LENGTH,
  SPLIT_MAXIMUM_CAPTURES,
  captureNoteSchema,
  captureSchema,
  captureTextSchema,
  changeEventSchema,
  changeSchema,
  closedPlaceSchema,
  cursorSchema,
  feedEventSchema,
  inboxPlaceSchema,
  recordIdSchema,
  reloadEventSchema,
  settingsSchema,
  type Capture,
  type Change,
  type ChangeEvent,
  type ChangedRecord,
  type FeedEvent,
  type ReloadEvent,
  type Settings,
} from './schemas.ts';
export {
  CLIENT_SCOPES,
  SCOPES,
  SESSION_SCOPE,
  isScope,
  requiredScope,
  type ClientScope,
  type Permission,
  type Scope,
} from './scopes.ts';
