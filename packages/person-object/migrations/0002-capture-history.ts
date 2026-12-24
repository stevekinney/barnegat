import type { Migration } from '../src/migrations.ts';

/**
 * What a capture keeps besides its words, and what happens to it after it is saved.
 *
 * A capture that is already here gets a default for each new column, because a migration changes no
 * rows: no note, typed, never closed and never skipped. The Worker deployed before this one names
 * the columns it writes, so a capture it saves gets the same defaults.
 *
 * - `position` orders captures that were saved in one write. Everything else is ordered by version.
 * - `closed_at` and `closed_version` say when a capture left the Inbox. Both are null while it is
 *   in it, and go back to null when it returns.
 * - `capture_events` keeps every time a capture left or returned, and is only ever added to. The
 *   capture itself says only where it stands now.
 * - `drafts` holds unfinished guided work: whose it is, which kind and how far it got.
 */
export const captureHistory: Migration = {
  version: 2,
  name: 'capture-history',
  statements: [
    `ALTER TABLE items ADD COLUMN note TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE items ADD COLUMN source TEXT NOT NULL DEFAULT 'typed'`,
    `ALTER TABLE items ADD COLUMN position INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE items ADD COLUMN closed_at TEXT`,
    `ALTER TABLE items ADD COLUMN closed_version INTEGER`,
    `ALTER TABLE items ADD COLUMN skipped_at TEXT`,
    `CREATE INDEX items_by_closing ON items (kind, closed_version, created_version, position)`,
    `CREATE TABLE capture_events (
      capture_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      event TEXT NOT NULL,
      time TEXT NOT NULL,
      PRIMARY KEY (capture_id, version)
    ) STRICT`,
    `CREATE TABLE drafts (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      subject_kind TEXT NOT NULL,
      subject_id TEXT NOT NULL,
      stage TEXT NOT NULL,
      saved_at TEXT NOT NULL,
      version INTEGER NOT NULL
    ) STRICT`,
    `CREATE UNIQUE INDEX drafts_by_subject ON drafts (subject_kind, subject_id, kind)`,
    `ALTER TABLE settings ADD COLUMN single_key_shortcuts INTEGER NOT NULL DEFAULT 1`,
  ],
};
