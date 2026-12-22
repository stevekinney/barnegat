import type { Migration } from '../src/migrations.ts';

/**
 * The first tables. An object holds one person's records, so no table has an owner column.
 *
 * `changes.version` is the person's version. `AUTOINCREMENT` makes SQLite remember the highest one
 * ever used, so the next write gets the next number even after old rows are dropped.
 */
export const firstTables: Migration = {
  version: 1,
  name: 'first-tables',
  statements: [
    `CREATE TABLE items (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      state TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TEXT NOT NULL,
      created_version INTEGER NOT NULL,
      version INTEGER NOT NULL
    ) STRICT`,
    `CREATE INDEX items_by_kind_and_state ON items (kind, state, created_version)`,
    `CREATE TABLE settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      time_zone TEXT,
      appearance TEXT NOT NULL,
      version INTEGER NOT NULL
    ) STRICT`,
    `CREATE TABLE changes (
      version INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      id TEXT NOT NULL,
      time TEXT NOT NULL,
      records TEXT NOT NULL
    ) STRICT`,
  ],
};
