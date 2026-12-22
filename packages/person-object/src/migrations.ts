/**
 * Runs a person object's schema migrations.
 *
 * Each object migrates itself the first time it wakes after a deploy. A migration and the record of
 * having run it commit together, so a migration that fails partway leaves the schema as it was and
 * runs again on the next wake. Migrations only add, because the Worker deployed before this one
 * may still be answering requests against the same tables.
 *
 * @module migrations
 */

export type Migration = {
  /** 1 for the first migration, then one more each time. */
  readonly version: number;
  readonly name: string;
  /** Run in order, in one transaction. */
  readonly statements: readonly string[];
};

/** Where an object records the last migration it ran, beside its tables. */
export const SCHEMA_VERSION_KEY = 'schema-version';

export class MigrationOrderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MigrationOrderError';
  }
}

/** Throws unless `migrations` are numbered 1, 2, 3… in order. */
export function assertMigrationOrder(migrations: readonly Migration[]): void {
  migrations.forEach((migration, index) => {
    if (migration.version !== index + 1) {
      throw new MigrationOrderError(
        `Migration "${migration.name}" is numbered ${migration.version} but is in place ${index + 1}`,
      );
    }
  });
}

const REMOVING_STATEMENT =
  /\b(?:DROP\s+(?:TABLE|COLUMN|INDEX|VIEW|TRIGGER)|RENAME\s+(?:TO|COLUMN))\b/i;

/**
 * The statements in `migration` that take something away: a dropped table, column or index, or a
 * rename, which removes the old name. An empty list means the migration only adds.
 */
export function removingStatements(migration: Migration): string[] {
  return migration.statements.filter((statement) => REMOVING_STATEMENT.test(statement));
}

/** The storage a migration needs, which a Durable Object's storage provides. */
export type MigrationStorage = {
  readonly sql: { exec(query: string): unknown };
  readonly kv: {
    get(key: string): unknown;
    put(key: string, value: unknown): void;
  };
  transactionSync<Result>(closure: () => Result): Result;
};

/**
 * Bring the object's schema up to date and return the version it is at. An object that is already
 * past the newest migration here was migrated by a newer Worker; it is left alone.
 */
export function migrate(storage: MigrationStorage, migrations: readonly Migration[]): number {
  assertMigrationOrder(migrations);
  const stored = storage.kv.get(SCHEMA_VERSION_KEY);
  let current = typeof stored === 'number' ? stored : 0;
  for (const migration of migrations) {
    if (migration.version <= current) continue;
    storage.transactionSync(() => {
      for (const statement of migration.statements) storage.sql.exec(statement);
      storage.kv.put(SCHEMA_VERSION_KEY, migration.version);
    });
    current = migration.version;
  }
  return current;
}
