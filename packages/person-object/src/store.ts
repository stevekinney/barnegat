/**
 * Reads and writes one person's tables.
 *
 * Every write goes through {@link Store.capture} or {@link Store.updateSettings}, and each does
 * three things in one transaction: change the record, move the person's version forward by one,
 * and add the row that says so to the change feed. Either all three happen or none do.
 *
 * @module store
 */

import {
  DEFAULT_TIME_ZONE,
  instantFromMilliseconds,
  type ChangeSubjectKind,
} from '@barnegat/domain';
import {
  PAGE_SIZE,
  captureSchema,
  changeSchema,
  settingsSchema,
  type Capture,
  type Change,
  type ChangedRecord,
  type Settings,
} from '@barnegat/protocol';

/** The change feed keeps this many rows at most. */
export const CHANGE_FEED_MAXIMUM_ROWS = 1000;

/** The change feed keeps a row for this long at most. */
export const CHANGE_FEED_MAXIMUM_AGE_MILLISECONDS = 7 * 24 * 60 * 60 * 1000;

/** The id the change feed gives the settings, which are one row and not a record. */
export const SETTINGS_ID = 'settings';

/** A capture was sent again under the same id with different words. */
export class CaptureConflictError extends Error {
  constructor(readonly id: string) {
    super('A different capture already has this id');
    this.name = 'CaptureConflictError';
  }
}

/** The part of a Durable Object's SQLite storage the store uses. */
export type StoreStorage = {
  readonly sql: {
    exec<Row extends Record<string, SqlValue>>(
      query: string,
      ...bindings: SqlValue[]
    ): { toArray(): Row[] };
  };
  transactionSync<Result>(closure: () => Result): Result;
};

type SqlValue = string | number | null | ArrayBuffer;

type ItemRow = {
  id: string;
  kind: string;
  state: string;
  text: string;
  created_at: string;
  created_version: number;
  version: number;
};

type ChangeRow = { version: number; kind: string; id: string; time: string; records: string };

type SettingsRow = { time_zone: string | null; appearance: string };

export type CaptureResult = {
  readonly item: Capture;
  /** The person's version the capture was first saved at. */
  readonly version: number;
  /** The row added to the change feed, or `undefined` when this was a repeat and nothing changed. */
  readonly change: Change | undefined;
};

export type SettingsResult = {
  readonly settings: Settings;
  readonly version: number;
  readonly change: Change | undefined;
};

export type InboxPage = {
  readonly items: Capture[];
  readonly nextCursor: string | null;
  readonly version: number;
};

export type Store = ReturnType<typeof createStore>;

// A row is read through the schema it is sent with, so a value the catalog does not know stops
// here, at the table, and never reaches a client as something it cannot parse.

function toCapture(row: ItemRow): Capture {
  return captureSchema.parse({
    id: row.id,
    kind: row.kind,
    state: row.state,
    text: row.text,
    capturedAt: row.created_at,
    version: row.version,
  });
}

function toChange(row: ChangeRow): Change {
  const records: unknown = JSON.parse(row.records);
  return changeSchema.parse({
    version: row.version,
    kind: row.kind,
    id: row.id,
    time: row.time,
    records,
  });
}

function toSettings(row: SettingsRow | undefined): Settings {
  return settingsSchema.parse({
    timeZone: row?.time_zone ?? DEFAULT_TIME_ZONE,
    timeZoneKnown: typeof row?.time_zone === 'string',
    appearance: row?.appearance ?? 'system',
  });
}

export function createStore(storage: StoreStorage, now: () => number = Date.now) {
  const { sql } = storage;

  /** The person's version: the number of the last write, or 0 before the first. */
  function version(): number {
    const [row] = sql
      .exec<{ seq: number }>(`SELECT seq FROM sqlite_sequence WHERE name = 'changes'`)
      .toArray();
    return row?.seq ?? 0;
  }

  /**
   * The oldest version the change feed still holds. When it holds nothing, this is the version the
   * next write will get, so "one before it" is always where a subscriber can continue from.
   */
  function oldestKeptVersion(): number {
    const [row] = sql
      .exec<{ oldest: number | null }>(`SELECT MIN(version) AS oldest FROM changes`)
      .toArray();
    return row?.oldest ?? version() + 1;
  }

  /** Add the row for one write, which is what moves the version, and drop rows past retention. */
  function appendChange(kind: ChangeSubjectKind, id: string, records: ChangedRecord[]): Change {
    const time = instantFromMilliseconds(now());
    const [row] = sql
      .exec<{ version: number }>(
        `INSERT INTO changes (kind, id, time, records) VALUES (?, ?, ?, ?) RETURNING version`,
        kind,
        id,
        time,
        JSON.stringify(records),
      )
      .toArray();
    if (!row) throw new Error('The change feed did not return the new version');
    sql.exec(
      `DELETE FROM changes WHERE version <= ? OR time < ?`,
      row.version - CHANGE_FEED_MAXIMUM_ROWS,
      instantFromMilliseconds(now() - CHANGE_FEED_MAXIMUM_AGE_MILLISECONDS),
    );
    return { version: row.version, kind, id, time, records };
  }

  function readItem(id: string): ItemRow | undefined {
    return sql.exec<ItemRow>(`SELECT * FROM items WHERE id = ?`, id).toArray()[0];
  }

  function readSettingsRow(): SettingsRow | undefined {
    return sql
      .exec<SettingsRow>(`SELECT time_zone, appearance FROM settings WHERE id = 1`)
      .toArray()[0];
  }

  return {
    version,
    oldestKeptVersion,

    /**
     * Save a capture under the id its client made. The same id with the same words is a retry: it
     * returns what the first call saved and writes nothing. The same id with different words is a
     * different capture trying to take a used id, and is refused.
     */
    capture(input: { id: string; text: string }): CaptureResult {
      return storage.transactionSync(() => {
        const existing = readItem(input.id);
        if (existing) {
          if (existing.kind !== 'capture' || existing.text !== input.text) {
            throw new CaptureConflictError(input.id);
          }
          return {
            item: toCapture(existing),
            version: existing.created_version,
            change: undefined,
          };
        }
        const change = appendChange('capture', input.id, [{ kind: 'capture', id: input.id }]);
        const row: ItemRow = {
          id: input.id,
          kind: 'capture',
          state: 'unprocessed',
          text: input.text,
          created_at: change.time,
          created_version: change.version,
          version: change.version,
        };
        sql.exec(
          `INSERT INTO items (id, kind, state, text, created_at, created_version, version)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          row.id,
          row.kind,
          row.state,
          row.text,
          row.created_at,
          row.created_version,
          row.version,
        );
        return { item: toCapture(row), version: change.version, change };
      });
    },

    getCapture(id: string): Capture | undefined {
      const row = readItem(id);
      return row?.kind === 'capture' ? toCapture(row) : undefined;
    },

    /** Unprocessed captures, oldest first, after the capture saved at version `after`. */
    listInbox(input: { after?: number; limit?: number }): InboxPage {
      const limit = input.limit ?? PAGE_SIZE;
      const rows = sql
        .exec<ItemRow>(
          `SELECT * FROM items
           WHERE kind = 'capture' AND state = 'unprocessed' AND created_version > ?
           ORDER BY created_version
           LIMIT ?`,
          input.after ?? 0,
          limit + 1,
        )
        .toArray();
      const page = rows.slice(0, limit);
      const last = page.at(-1);
      return {
        items: page.map(toCapture),
        nextCursor: rows.length > limit && last ? String(last.created_version) : null,
        version: version(),
      };
    },

    /** How many captures are unprocessed, however many pages they fill. */
    countInbox(): { unprocessed: number; version: number } {
      const [row] = sql
        .exec<{ unprocessed: number }>(
          `SELECT COUNT(*) AS unprocessed FROM items
           WHERE kind = 'capture' AND state = 'unprocessed'`,
        )
        .toArray();
      return { unprocessed: row?.unprocessed ?? 0, version: version() };
    },

    settings(): { settings: Settings; version: number } {
      return { settings: toSettings(readSettingsRow()), version: version() };
    },

    /** Save the settings named. Saving values that are already set writes nothing. */
    updateSettings(input: { timeZone?: string; appearance?: string }): SettingsResult {
      return storage.transactionSync(() => {
        const current = readSettingsRow();
        const next: SettingsRow = {
          time_zone: input.timeZone ?? current?.time_zone ?? null,
          appearance: input.appearance ?? current?.appearance ?? 'system',
        };
        const unchanged =
          next.time_zone === (current?.time_zone ?? null) &&
          next.appearance === (current?.appearance ?? 'system');
        if (unchanged) {
          return { settings: toSettings(current), version: version(), change: undefined };
        }
        const change = appendChange('settings', SETTINGS_ID, [
          { kind: 'settings', id: SETTINGS_ID },
        ]);
        sql.exec(
          `INSERT INTO settings (id, time_zone, appearance, version) VALUES (1, ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET
             time_zone = excluded.time_zone,
             appearance = excluded.appearance,
             version = excluded.version`,
          next.time_zone,
          next.appearance,
          change.version,
        );
        return { settings: toSettings(next), version: change.version, change };
      });
    },

    /** Changes after version `after`, oldest first. */
    changesAfter(after: number, limit: number): Change[] {
      return sql
        .exec<ChangeRow>(
          `SELECT version, kind, id, time, records FROM changes
           WHERE version > ? ORDER BY version LIMIT ?`,
          after,
          limit,
        )
        .toArray()
        .map(toChange);
    },
  };
}
