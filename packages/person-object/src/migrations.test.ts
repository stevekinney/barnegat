import { describe, expect, test } from 'bun:test';

import { MIGRATIONS } from '../migrations/index.ts';
import {
  MigrationOrderError,
  SCHEMA_VERSION_KEY,
  assertMigrationOrder,
  migrate,
  removingStatements,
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

  test('only add: none drops or renames anything', () => {
    for (const each of MIGRATIONS) expect(removingStatements(each)).toEqual([]);
  });

  test('make only the tables this issue names', () => {
    const made = MIGRATIONS.flatMap((each) => each.statements)
      .map((statement) => /CREATE TABLE (\w+)/.exec(statement)?.[1])
      .filter((name) => name !== undefined);
    expect(made.toSorted()).toEqual(['changes', 'items', 'settings']);
  });
});

describe('removingStatements', () => {
  test.each([
    'DROP TABLE items',
    'drop table if exists items',
    'ALTER TABLE items DROP COLUMN text',
    'DROP INDEX items_by_state',
    'ALTER TABLE items RENAME TO things',
    'ALTER TABLE items RENAME COLUMN text TO words',
    'DROP   VIEW open_items',
    'DROP TRIGGER on_change',
  ])('finds %s', (statement) => {
    expect(removingStatements(migration(2, 'CREATE TABLE a (b TEXT) STRICT', statement))).toEqual([
      statement,
    ]);
  });

  test.each([
    'CREATE TABLE notes (id TEXT PRIMARY KEY) STRICT',
    'ALTER TABLE items ADD COLUMN note TEXT',
    'CREATE INDEX items_by_state ON items (state)',
    "CREATE TABLE dropped_things (renamed TEXT DEFAULT 'drop') STRICT",
  ])('passes %s', (statement) => {
    expect(removingStatements(migration(2, statement))).toEqual([]);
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
