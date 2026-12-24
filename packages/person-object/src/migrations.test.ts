import { describe, expect, test } from 'bun:test';

import { MIGRATIONS } from '../migrations/index.ts';
import {
  MigrationOrderError,
  SCHEMA_VERSION_KEY,
  assertMigrationOrder,
  migrate,
  statementsThatDoNotAdd,
  type Migration,
  type MigrationStorage,
} from './migrations.ts';

const migration = (version: number, ...statements: string[]): Migration => ({
  version,
  name: `migration ${String(version)}`,
  statements,
});

/** Storage that keeps what a transaction did only when the transaction finishes. */
function storageAt(version?: number, failing?: string) {
  let ran: string[] = [];
  let values = new Map<string, unknown>(
    version === undefined ? [] : [[SCHEMA_VERSION_KEY, version]],
  );
  const storage: MigrationStorage = {
    sql: {
      exec(query) {
        if (query === failing) throw new Error(`${query} failed`);
        ran.push(query);
      },
    },
    kv: {
      get: (key) => values.get(key),
      put(key, value) {
        values.set(key, value);
      },
    },
    transactionSync(closure) {
      const before = { ran: [...ran], values: new Map(values) };
      try {
        return closure();
      } catch (error) {
        ({ ran, values } = before);
        throw error;
      }
    },
  };
  return { storage, ran: () => ran, version: () => values.get(SCHEMA_VERSION_KEY) };
}

describe('the migrations a person object ships with', () => {
  test('are numbered in order from 1', () => {
    expect(() => {
      assertMigrationOrder(MIGRATIONS);
    }).not.toThrow();
    expect(MIGRATIONS.length).toBeGreaterThan(0);
  });

  test('only add: every statement makes a table, an index or a column', () => {
    const statements = MIGRATIONS.flatMap((each) => each.statements);
    expect(statements.length).toBeGreaterThan(0);
    expect(statements.flatMap(statementsThatDoNotAdd)).toEqual([]);
  });

  test('make only these tables', () => {
    const made = MIGRATIONS.flatMap((each) => each.statements)
      .map((statement) => /CREATE TABLE (\w+)/.exec(statement)?.[1])
      .filter((name) => name !== undefined);
    expect(made.toSorted()).toEqual(['capture_events', 'changes', 'drafts', 'items', 'settings']);
  });
});

describe('statementsThatDoNotAdd', () => {
  test.each([
    'DROP TABLE items',
    'drop table if exists items',
    'ALTER TABLE items DROP COLUMN text',
    // SQLite reads this without the word COLUMN.
    'ALTER TABLE items DROP zz',
    'DROP INDEX items_by_state',
    'ALTER TABLE items RENAME TO things',
    'ALTER TABLE items RENAME COLUMN text TO words',
    'ALTER TABLE items RENAME text TO words',
    'ALTER TABLE "items" RENAME "text" TO "words"',
    'DROP   VIEW open_items',
    'DROP TRIGGER on_change',
    'alter\n  table items\n  drop\n  column text',
    'ALTER TABLE items /* ADD */ DROP COLUMN text',
    'ALTER TABLE items -- ADD COLUMN\n DROP COLUMN text',
    'DELETE FROM items',
    "UPDATE items SET state = 'gone'",
    'PRAGMA writable_schema = 1',
    'CREATE TABLE things AS SELECT * FROM items; DROP TABLE items',
  ])('finds %s', (statement) => {
    const found = statementsThatDoNotAdd(`CREATE TABLE a (b TEXT) STRICT; ${statement}`);
    expect(found).toHaveLength(1);
    expect(statement).toEndWith(found[0] ?? 'nothing found');
  });

  test('finds each statement in a string that holds several', () => {
    expect(
      statementsThatDoNotAdd(
        `CREATE TABLE a (b TEXT) STRICT;
         DROP TABLE items; -- gone
         ALTER TABLE a ADD COLUMN c TEXT;
         ALTER TABLE a DROP b;`,
      ),
    ).toEqual(['DROP TABLE items', 'ALTER TABLE a DROP b']);
  });

  test('reads a semicolon inside a string, a name or a comment as part of the statement', () => {
    expect(
      statementsThatDoNotAdd(
        `CREATE TABLE a (b TEXT DEFAULT 'x; DROP TABLE a', "c;d" TEXT, [e;f] TEXT, \`g;h\` TEXT) STRICT;
         /* one; two */ CREATE INDEX a_by_b ON a (b); -- three; four`,
      ),
    ).toEqual([]);
  });

  test.each([
    'CREATE TABLE notes (id TEXT PRIMARY KEY) STRICT',
    'create table if not exists notes (id TEXT PRIMARY KEY) STRICT',
    'ALTER TABLE items ADD COLUMN note TEXT',
    'ALTER TABLE "items" ADD note TEXT',
    'CREATE INDEX items_by_state ON items (state)',
    'CREATE UNIQUE INDEX IF NOT EXISTS items_by_text ON items (text)',
    "CREATE TABLE dropped_things (renamed TEXT DEFAULT 'drop') STRICT",
    `CREATE TABLE "drop" ("rename" TEXT DEFAULT 'it''s; DROP TABLE x') STRICT`,
    '-- DROP TABLE items\nCREATE TABLE notes (id TEXT PRIMARY KEY) STRICT;',
    '',
    ' ;; ',
  ])('passes %s', (statement) => {
    expect(statementsThatDoNotAdd(statement)).toEqual([]);
  });
});

describe('assertMigrationOrder', () => {
  test.each([
    ['a gap', [migration(1), migration(3)]],
    ['a repeat', [migration(1), migration(1)]],
    ['the wrong start', [migration(2)]],
    ['the wrong order', [migration(2), migration(1)]],
  ])('refuses %s', (_label, migrations) => {
    expect(() => {
      assertMigrationOrder(migrations);
    }).toThrow(MigrationOrderError);
  });
});

describe('migrate', () => {
  const all = [migration(1, 'one a', 'one b'), migration(2, 'two'), migration(3, 'three')];

  test.each([
    ['a new object', undefined, ['one a', 'one b', 'two', 'three'], 3],
    ['an object one migration behind', 2, ['three'], 3],
    ['an object that is up to date', 3, [], 3],
    ['an object a newer Worker migrated', 5, [], 5],
  ])('%s', (_label, version, ran, result) => {
    const object = storageAt(version);
    expect(migrate(object.storage, all)).toBe(result);
    expect(object.ran()).toEqual(ran);
    expect(object.version()).toBe(version === undefined || version < 3 ? 3 : version);
  });

  test('a migration that fails keeps the ones before it and none of its own statements', () => {
    const broken = [migration(1, 'one'), migration(2, 'two a', 'two b'), migration(3, 'three')];
    const object = storageAt(undefined, 'two b');
    expect(() => migrate(object.storage, broken)).toThrow('two b failed');
    expect(object.ran()).toEqual(['one']);
    expect(object.version()).toBe(1);
    // The next wake runs it again, from the start of the migration that failed.
    const mended = storageAt(1);
    expect(migrate(mended.storage, broken)).toBe(3);
    expect(mended.ran()).toEqual(['two a', 'two b', 'three']);
  });

  test('runs nothing when the list is out of order', () => {
    const object = storageAt();
    expect(() => migrate(object.storage, [migration(2, 'two')])).toThrow(MigrationOrderError);
    expect(object.ran()).toEqual([]);
  });
});
