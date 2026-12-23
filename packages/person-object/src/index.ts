/**
 * The person object: one Durable Object per person, holding their records and serving the
 * operation catalog over them.
 *
 * @module person-object
 */

export { MIGRATIONS } from '../migrations/index.ts';
export { changeEvent, createChangeFeed, cursorOf, type ChangeFeed } from './change-feed.ts';
export {
  MigrationOrderError,
  SCHEMA_VERSION_KEY,
  assertMigrationOrder,
  migrate,
  statementsThatDoNotAdd,
  type Migration,
} from './migrations.ts';
export { bindOperations, scopeVocabulary, type PersonHost } from './operations.ts';
export { Person, type PersonCaller } from './person.ts';
export { REST_MAXIMUM_BODY_BYTES, restMounts } from './rest.ts';
export {
  CHANGE_FEED_MAXIMUM_AGE_MILLISECONDS,
  CHANGE_FEED_MAXIMUM_ROWS,
  CaptureConflictError,
  createStore,
  type Store,
} from './store.ts';
