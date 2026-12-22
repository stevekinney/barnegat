/**
 * Runs a person object's schema migrations.
 *
 * Each object migrates itself the first time it wakes after a deploy. A migration and the record of
 * having run it commit together, so a migration that fails partway leaves the schema as it was and
 * runs again on the next wake. Migrations only add, because the Worker deployed before this one
 * may still be answering requests against the same tables. {@link statementsThatDoNotAdd} is how
 * a test holds every migration, the directory's SQL files included, to that.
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

/** How a quoted string or a quoted name ends, by the character that opens it. */
const CLOSING_QUOTE: Readonly<Record<string, string>> = { "'": "'", '"': '"', '`': '`', '[': ']' };

/** Where the quoted text that opens at `from` ends. A doubled quote inside it is one character. */
function endOfQuoted(sql: string, from: number, close: string): number {
  let search = from + 1;
  for (;;) {
    const at = sql.indexOf(close, search);
    if (at === -1) return sql.length;
    if (close === ']' || sql[at + 1] !== close) return at + 1;
    search = at + 2;
  }
}

type Statement = {
  /** The statement as it was written. */
  readonly written: string;
  /** The same statement with its comments gone and everything quoted emptied: keywords only. */
  readonly bare: string;
};

/**
 * Split SQL into its statements, as SQLite would: a semicolon ends one, except inside a comment,
 * a quoted string or a quoted name. `exec` runs every statement in a string, so one string can
 * hold several.
 */
function statementsIn(sql: string): Statement[] {
  const statements: Statement[] = [];
  let bare = '';
  /** Where the statement being read starts, once anything but space or a comment has been read. */
  let begin: number | undefined;
  let index = 0;
  const finish = (end: number): void => {
    const text = bare.replaceAll(/\s+/g, ' ').trim();
    if (begin !== undefined && text !== '') {
      statements.push({ written: sql.slice(begin, end).trim(), bare: text });
    }
    bare = '';
    begin = undefined;
  };
  while (index < sql.length) {
    const character = sql.charAt(index);
    const close = CLOSING_QUOTE[character];
    if (sql.startsWith('--', index)) {
      const lineEnd = sql.indexOf('\n', index);
      index = lineEnd === -1 ? sql.length : lineEnd;
      bare += ' ';
    } else if (sql.startsWith('/*', index)) {
      const commentEnd = sql.indexOf('*/', index + 2);
      index = commentEnd === -1 ? sql.length : commentEnd + 2;
      bare += ' ';
    } else if (character === ';') {
      finish(index);
      index += 1;
    } else {
      if (character.trim() !== '') begin ??= index;
      if (close === undefined) {
        bare += character;
        index += 1;
      } else {
        index = endOfQuoted(sql, index, close);
        // A string stays a string and a name stays a name, with nothing in either to read.
        bare += character === "'" ? "''" : '"quoted"';
      }
    }
  }
  finish(sql.length);
  return statements;
}

/**
 * The only statements a migration may hold: a new table, a new index, or a new column on a table
 * that exists. Everything else is refused, so a statement nobody thought of is refused too.
 */
const ADDING_STATEMENT =
  /^(?:CREATE TABLE (?:IF NOT EXISTS )?\S|CREATE (?:UNIQUE )?INDEX (?:IF NOT EXISTS )?\S|ALTER TABLE \S+ ADD )/i;

/**
 * The statements in `sql` that do anything but add: a drop, a rename (which removes the old
 * name), a change to rows, or anything else that is not a new table, index or column. An empty
 * list means the SQL only adds.
 */
export function statementsThatDoNotAdd(sql: string): string[] {
  return statementsIn(sql)
    .filter(({ bare }) => !ADDING_STATEMENT.test(bare))
    .map(({ written }) => written);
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
