/**
 * Reads and writes one person's tables.
 *
 * Every write does three things in one transaction: change the record, move the person's version
 * forward by one, and add the row that says so to the change feed. Either all three happen or none
 * do. A capture that leaves the Inbox or returns to it also gets a row in `capture_events`, in the
 * same transaction.
 *
 * @module store
 */

import {
  CAPTURE_STATES,
  DEFAULT_CAPTURE_SOURCE,
  DEFAULT_TIME_ZONE,
  captureEventInto,
  decideCaptureEvent,
  instantFromMilliseconds,
  matchesSearch,
  type CaptureEvent,
  type CaptureSource,
  type CaptureState,
  type ChangeSubjectKind,
} from '@barnegat/domain';
import {
  HISTORY_FILTERS,
  INBOX_FILTERS,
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

/** The kind of draft that holds the unfinished clarification of a capture. */
export const CLARIFICATION_DRAFT = 'clarification';

/** A capture was sent again under the same id with different words or another note. */
export class CaptureConflictError extends Error {
  constructor(readonly id: string) {
    super('A different capture already has this id');
    this.name = 'CaptureConflictError';
  }
}

/** Something was asked of a capture this person does not have. */
export class CaptureNotFoundError extends Error {
  constructor(readonly id: string) {
    super('No capture with that id');
    this.name = 'CaptureNotFoundError';
  }
}

/** A capture has changed since the caller read it. */
export class CaptureStaleError extends Error {
  constructor(
    readonly readVersion: number,
    readonly currentVersion: number,
  ) {
    super('The capture has changed since it was read');
    this.name = 'CaptureStaleError';
  }
}

/** What was asked for does not apply to a capture where it stands now. */
export class CaptureStateError extends Error {
  constructor(
    readonly event: CaptureEvent,
    readonly state: CaptureState,
  ) {
    super(`A capture that is ${state} cannot be ${event}`);
    this.name = 'CaptureStateError';
  }
}

/** The part of a Durable Object's SQLite storage the store uses. */
export type StoreStorage = {
  readonly sql: {
    exec<Row extends Record<string, SqlValue>>(
      query: string,
      ...bindings: SqlValue[]
    ): Iterable<Row> & { toArray(): Row[] };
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
  note: string;
  source: string;
  position: number;
  closed_at: string | null;
  closed_version: number | null;
  skipped_at: string | null;
};

/** A capture with what its draft says, when it has one. */
type CaptureRow = ItemRow & { draft_stage: string | null; draft_saved_at: string | null };

type ChangeRow = { version: number; kind: string; id: string; time: string; records: string };

type SettingsRow = {
  time_zone: string | null;
  appearance: string;
  single_key_shortcuts: number;
};

/** What somebody captured, before it is saved. */
export type NewCapture = {
  readonly id: string;
  readonly text: string;
  readonly note?: string;
  readonly source?: CaptureSource;
};

export type CaptureResult = {
  readonly item: Capture;
  /** The person's version the capture was first saved at. */
  readonly version: number;
  /** The row added to the change feed, or `undefined` when this was a repeat and nothing changed. */
  readonly change: Change | undefined;
};

export type SplitResult = {
  readonly items: Capture[];
  readonly version: number;
  readonly change: Change | undefined;
};

/** The capture as an event left it, and the change row it added unless there was nothing to do. */
export type CaptureEventResult = { readonly item: Capture; readonly change: Change | undefined };

export type SettingsResult = {
  readonly settings: Settings;
  readonly version: number;
  readonly change: Change | undefined;
};

export type InboxPage = {
  readonly items: Capture[];
  readonly nextCursor: string | null;
  /** Where the page before starts, unless that is the first page. */
  readonly previousCursor: string | null;
  /** How many of the list come before this page. */
  readonly before: number;
  readonly version: number;
};

export type ClosedPage = InboxPage & { readonly total: number };
export type HistoryPage = ClosedPage & { readonly matching: number };

export type InboxFilter = (typeof INBOX_FILTERS)[number];
export type HistoryFilter = (typeof HISTORY_FILTERS)[number];

export type InboxCount = {
  readonly unprocessed: number;
  readonly drafts: number;
  readonly skipped: number;
  readonly oldestCapturedAt: string | null;
  readonly lastClarifiedAt: string | null;
  readonly version: number;
};

export type Store = ReturnType<typeof createStore>;

/** A capture and its draft. */
const SELECT_CAPTURES = `SELECT items.*, drafts.stage AS draft_stage, drafts.saved_at AS draft_saved_at
  FROM items LEFT JOIN drafts
    ON drafts.subject_kind = 'capture' AND drafts.subject_id = items.id
    AND drafts.kind = '${CLARIFICATION_DRAFT}'
  WHERE items.kind = 'capture'`;

const INBOX_CONDITIONS: Readonly<Record<InboxFilter, string>> = {
  all: '',
  drafts: 'AND drafts.id IS NOT NULL',
  skipped: 'AND items.skipped_at IS NOT NULL',
};

/** What narrows `SELECT_CAPTURES` to captures that left the Inbox for one of `states`. */
const closedIn = (states: readonly CaptureState[]): string =>
  `AND items.state IN (${states.map(() => '?').join(', ')}) AND items.closed_version IS NOT NULL`;

/** Whether one place in a list of closed captures is an earlier closing than another. */
function isEarlier(place: readonly number[], other: readonly number[]): boolean {
  const index = place.findIndex((part, at) => part !== other[at]);
  return index !== -1 && Number(place[index]) < Number(other[index]);
}

/** The states a capture can be in once it has left the Inbox. */
const CLOSED_STATES = CAPTURE_STATES.filter((state) => state !== 'unprocessed');
/** The states "Done" shows. */
const DONE_STATES: readonly CaptureState[] = ['done', 'clarified'];

type InboxPlace = { readonly created_version: number; readonly position: number };
type ClosedPlace = InboxPlace & { readonly closed_version: number | null };

const inboxCursor = (row: InboxPlace): string => `${row.created_version}.${row.position}`;
const closedCursor = (row: ClosedPlace): string =>
  `${String(row.closed_version)}.${row.created_version}.${row.position}`;

/** A cursor's numbers. Its schema has already refused anything that is not one. */
const placeOf = (cursor: string): number[] => cursor.split('.').map(Number);

// A row is read through the schema it is sent with, so a value the catalog does not know stops
// here, at the table, and never reaches a client as something it cannot parse.

function toCapture(row: CaptureRow): Capture {
  return captureSchema.parse({
    id: row.id,
    kind: row.kind,
    state: row.state,
    text: row.text,
    note: row.note,
    source: row.source,
    capturedAt: row.created_at,
    closedAt: row.closed_at,
    skippedAt: row.skipped_at,
    draft:
      row.draft_stage === null ? null : { stage: row.draft_stage, savedAt: row.draft_saved_at },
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
    singleKeyShortcuts: row?.single_key_shortcuts !== 0,
  });
}

/**
 * Whether `row` is what sending `capture` saved. The source is not compared: the page works it out
 * as it sends, so a phone that was turned on its side between two tries names another one, and is
 * still trying to save the same thought.
 */
const isSameCapture = (row: CaptureRow, capture: NewCapture): boolean =>
  row.text === capture.text && row.note === (capture.note ?? '');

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

  function readCapture(id: string): CaptureRow | undefined {
    return sql.exec<CaptureRow>(`${SELECT_CAPTURES} AND items.id = ?`, id).toArray()[0];
  }

  function getCapture(id: string): Capture | undefined {
    const row = readCapture(id);
    return row && toCapture(row);
  }

  /** The capture this person has under `id`, which they must have. */
  function captureAt(id: string): Capture {
    const capture = getCapture(id);
    if (!capture) throw new CaptureNotFoundError(id);
    return capture;
  }

  /** Whether any record at all, of whatever kind, already has `id`. */
  function isTaken(id: string): boolean {
    return sql.exec(`SELECT 1 AS taken FROM items WHERE id = ?`, id).toArray().length > 0;
  }

  function insertCapture(capture: NewCapture, position: number, change: Change): void {
    sql.exec(
      `INSERT INTO items
         (id, kind, state, text, note, source, position, created_at, created_version, version)
       VALUES (?, 'capture', 'unprocessed', ?, ?, ?, ?, ?, ?, ?)`,
      capture.id,
      capture.text,
      capture.note ?? '',
      capture.source ?? DEFAULT_CAPTURE_SOURCE,
      position,
      change.time,
      change.version,
      change.version,
    );
  }

  function readSettingsRow(): SettingsRow | undefined {
    return sql
      .exec<SettingsRow>(
        `SELECT time_zone, appearance, single_key_shortcuts FROM settings WHERE id = 1`,
      )
      .toArray()[0];
  }

  /** How many rows `SELECT_CAPTURES` finds that also meet `conditions`. */
  function countCaptures(conditions: string, ...values: ReadonlyArray<string | number>): number {
    const [row] = sql
      .exec<{ total: number }>(
        `SELECT COUNT(*) AS total FROM (${SELECT_CAPTURES} ${conditions})`,
        ...values,
      )
      .toArray();
    return row?.total ?? 0;
  }

  /** Unprocessed captures, oldest first, after `cursor`. */
  function listInbox(
    input: { filter?: InboxFilter; cursor?: string; limit?: number } = {},
  ): InboxPage {
    const limit = input.limit ?? PAGE_SIZE;
    // A place that is a version alone is after everything saved at that version.
    const [after = 0, position = Number.MAX_SAFE_INTEGER] = placeOf(input.cursor ?? '0');
    const listed = `AND items.state = 'unprocessed' ${INBOX_CONDITIONS[input.filter ?? 'all']}`;
    const rows = sql
      .exec<CaptureRow>(
        `${SELECT_CAPTURES} ${listed}
           AND (items.created_version, items.position) > (?, ?)
         ORDER BY items.created_version, items.position
         LIMIT ?`,
        after,
        position,
        limit + 1,
      )
      .toArray();
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    const passed = `${listed} AND (items.created_version, items.position) <= (?, ?)`;
    // The page before starts after the capture that is one page and one back from here.
    const previous =
      input.cursor === undefined
        ? undefined
        : sql
            .exec<CaptureRow>(
              `${SELECT_CAPTURES} ${passed}
               ORDER BY items.created_version DESC, items.position DESC LIMIT 1 OFFSET ?`,
              after,
              position,
              limit,
            )
            .toArray()[0];
    return {
      items: page.map(toCapture),
      nextCursor: rows.length > limit && last ? inboxCursor(last) : null,
      previousCursor: previous ? inboxCursor(previous) : null,
      before: input.cursor === undefined ? 0 : countCaptures(passed, after, position),
      version: version(),
    };
  }

  /** Captures in `states` that hold `query`, the last one closed first, after `cursor`. */
  function listClosed(
    states: readonly CaptureState[],
    input: { cursor?: string; limit?: number; query?: string },
  ): Omit<HistoryPage, 'total'> {
    const limit = input.limit ?? PAGE_SIZE;
    const query = input.query ?? '';
    const place = input.cursor === undefined ? [] : placeOf(input.cursor);
    const listed = closedIn(states);
    const key = '(items.closed_version, items.created_version, items.position)';
    const followsPlace = place.length === 0 ? '' : `AND ${key} < (?, ?, ?)`;
    const order =
      'ORDER BY items.closed_version DESC, items.created_version DESC, items.position DESC';
    const found: CaptureRow[] = [];
    let before = 0;
    let matching = 0;
    // The page before starts after the capture that is one page and one back from here.
    let previous: ClosedPlace | undefined;
    if (query.trim() === '') {
      matching = countCaptures(listed, ...states);
      const following = countCaptures(`${listed} ${followsPlace}`, ...states, ...place);
      before = matching - following;
      found.push(
        ...sql.exec<CaptureRow>(
          `${SELECT_CAPTURES} ${listed} ${followsPlace} ${order} LIMIT ?`,
          ...states,
          ...place,
          limit + 1,
        ),
      );
      if (place.length > 0) {
        previous = sql
          .exec<CaptureRow>(
            `${SELECT_CAPTURES} ${listed} AND ${key} >= (?, ?, ?)
             ORDER BY items.closed_version, items.created_version, items.position
             LIMIT 1 OFFSET ?`,
            ...states,
            ...place,
            limit,
          )
          .toArray()[0];
      }
    } else {
      const passed: ClosedPlace[] = [];
      // SQLite can't search the way `matchesSearch` does, so a search reads the rows itself. It
      // reads them all, because the page says how many it found.
      for (const row of sql.exec<CaptureRow>(`${SELECT_CAPTURES} ${listed} ${order}`, ...states)) {
        if (!matchesSearch(row.text, query)) continue;
        matching += 1;
        const at = [Number(row.closed_version), row.created_version, row.position];
        if (place.length > 0 && !isEarlier(at, place)) passed.push(row);
        else if (found.length <= limit) found.push(row);
      }
      before = passed.length;
      previous = passed.at(-1 - limit);
    }
    const page = found.slice(0, limit);
    const last = page.at(-1);
    return {
      items: page.map(toCapture),
      nextCursor: found.length > limit && last ? closedCursor(last) : null,
      previousCursor: previous ? closedCursor(previous) : null,
      before,
      matching,
      version: version(),
    };
  }

  return {
    version,
    oldestKeptVersion,
    appendChange,

    /**
     * Save a capture under the id its client made. The same id with the same words and note is a
     * retry: it returns the capture that was saved and writes nothing. The same id with anything
     * else is a different capture trying to take a used id, and is refused.
     */
    capture(input: NewCapture): CaptureResult {
      return storage.transactionSync(() => {
        const existing = readCapture(input.id);
        if (existing && isSameCapture(existing, input)) {
          return {
            item: toCapture(existing),
            version: existing.created_version,
            change: undefined,
          };
        }
        if (existing || isTaken(input.id)) throw new CaptureConflictError(input.id);
        const change = appendChange('capture', input.id, [{ kind: 'capture', id: input.id }]);
        insertCapture(input, 0, change);
        return { item: captureAt(input.id), version: change.version, change };
      });
    },

    /**
     * Save several captures in one write, in the order given, all with the same note. A retry is
     * the very same split: the same ids and words, in the same order, with the same note. Anything
     * else that names a used id is refused whole, so a split is never half saved.
     */
    split(input: {
      readonly captures: ReadonlyArray<{ readonly id: string; readonly text: string }>;
      readonly note?: string;
      readonly source?: CaptureSource;
    }): SplitResult {
      return storage.transactionSync(() => {
        const [first] = input.captures;
        if (first === undefined) throw new RangeError('A split needs captures');
        const captures: NewCapture[] = input.captures.map(({ id, text }) => ({
          id,
          text,
          note: input.note,
          source: input.source,
        }));
        const used = captures.find(({ id }) => isTaken(id));
        if (used !== undefined) {
          const savedAt = readCapture(first.id)?.created_version ?? 0;
          const saved = sql
            .exec<CaptureRow>(
              `${SELECT_CAPTURES} AND items.created_version = ? ORDER BY items.position`,
              savedAt,
            )
            .toArray();
          const isRetry =
            saved.length === captures.length &&
            captures.every((capture, index) => {
              const row = saved[index];
              return row?.id === capture.id && isSameCapture(row, capture);
            });
          if (!isRetry) throw new CaptureConflictError(used.id);
          return { items: saved.map(toCapture), version: savedAt, change: undefined };
        }
        const change = appendChange(
          'capture',
          first.id,
          captures.map(({ id }) => ({ kind: 'capture', id })),
        );
        captures.forEach((capture, position) => {
          insertCapture(capture, position, change);
        });
        return {
          items: captures.map(({ id }) => captureAt(id)),
          version: change.version,
          change,
        };
      });
    },

    getCapture,

    /**
     * Take a capture out of the Inbox or put it back, and keep that it happened. `version` is the
     * capture's as the caller read it: see `decideCaptureEvent` for what is done with it.
     */
    recordCaptureEvent(
      event: CaptureEvent,
      input: { readonly id: string; readonly version: number },
    ): CaptureEventResult {
      return storage.transactionSync(() => {
        const capture = captureAt(input.id);
        const decision = decideCaptureEvent(event, capture, input.version);
        if (decision === 'already') return { item: capture, change: undefined };
        if (decision === 'stale') throw new CaptureStaleError(input.version, capture.version);
        if (decision === 'refuse') throw new CaptureStateError(event, capture.state);

        const change = appendChange('capture', input.id, [{ kind: 'capture', id: input.id }]);
        const into = captureEventInto(event);
        const closes = into !== 'unprocessed';
        sql.exec(
          `UPDATE items SET state = ?, closed_at = ?, closed_version = ?, skipped_at = ?, version = ?
           WHERE id = ?`,
          into,
          closes ? change.time : null,
          closes ? change.version : null,
          // Undoing a tick puts everything back as it was. A restored capture starts afresh.
          event === 'restored' ? null : capture.skippedAt,
          change.version,
          input.id,
        );
        sql.exec(
          `INSERT INTO capture_events (capture_id, version, event, time) VALUES (?, ?, ?, ?)`,
          input.id,
          change.version,
          event,
          change.time,
        );
        return { item: captureAt(input.id), change };
      });
    },

    listInbox,

    /** How many captures are unprocessed, however many pages they fill, and since when. */
    countInbox(): InboxCount {
      const [waiting] = sql
        .exec<{ unprocessed: number; drafts: number; skipped: number }>(
          `SELECT COUNT(*) AS unprocessed, COUNT(draft_stage) AS drafts, COUNT(skipped_at) AS skipped
           FROM (${SELECT_CAPTURES} AND items.state = 'unprocessed')`,
        )
        .toArray();
      const [oldest] = listInbox({ limit: 1 }).items;
      const [clarified] = sql
        .exec<{ closed_at: string }>(
          `SELECT closed_at FROM items
           WHERE kind = 'capture' AND state = 'clarified' AND closed_version IS NOT NULL
           ORDER BY closed_version DESC LIMIT 1`,
        )
        .toArray();
      return {
        unprocessed: waiting?.unprocessed ?? 0,
        drafts: waiting?.drafts ?? 0,
        skipped: waiting?.skipped ?? 0,
        oldestCapturedAt: oldest?.capturedAt ?? null,
        lastClarifiedAt: clarified?.closed_at ?? null,
        version: version(),
      };
    },

    /** What was checked off or clarified, the last one closed first. */
    listDone(input: { cursor?: string; limit?: number } = {}): ClosedPage {
      const { matching, ...page } = listClosed(DONE_STATES, input);
      return { ...page, total: matching };
    },

    /** Every capture that has left the Inbox, or those one filter and one search leave. */
    listHistory(
      input: { filter?: HistoryFilter; query?: string; cursor?: string; limit?: number } = {},
    ): HistoryPage {
      const { filter = 'all' } = input;
      return {
        ...listClosed(filter === 'all' ? CLOSED_STATES : [filter], input),
        total: countCaptures(closedIn(CLOSED_STATES), ...CLOSED_STATES),
      };
    },

    settings(): { settings: Settings; version: number } {
      return { settings: toSettings(readSettingsRow()), version: version() };
    },

    /** Save the settings named. Saving values that are already set writes nothing. */
    updateSettings(input: {
      timeZone?: string;
      appearance?: string;
      singleKeyShortcuts?: boolean;
    }): SettingsResult {
      return storage.transactionSync(() => {
        const current = readSettingsRow() ?? {
          time_zone: null,
          appearance: 'system',
          single_key_shortcuts: 1,
        };
        const next: SettingsRow = {
          time_zone: input.timeZone ?? current.time_zone,
          appearance: input.appearance ?? current.appearance,
          single_key_shortcuts:
            input.singleKeyShortcuts === undefined
              ? current.single_key_shortcuts
              : Number(input.singleKeyShortcuts),
        };
        const unchanged =
          next.time_zone === current.time_zone &&
          next.appearance === current.appearance &&
          next.single_key_shortcuts === current.single_key_shortcuts;
        if (unchanged) {
          return { settings: toSettings(current), version: version(), change: undefined };
        }
        const change = appendChange('settings', SETTINGS_ID, [
          { kind: 'settings', id: SETTINGS_ID },
        ]);
        sql.exec(
          `INSERT INTO settings (id, time_zone, appearance, single_key_shortcuts, version)
           VALUES (1, ?, ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET
             time_zone = excluded.time_zone,
             appearance = excluded.appearance,
             single_key_shortcuts = excluded.single_key_shortcuts,
             version = excluded.version`,
          next.time_zone,
          next.appearance,
          next.single_key_shortcuts,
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
