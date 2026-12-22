// The directory: the people who can sign in. It is ordinary SQL in the `DIRECTORY` database, and
// it is always read from the primary, so a person written a moment ago is found by the next
// lookup wherever that lookup runs.
import { z } from 'zod';

/** A person who can sign in. Any other status is someone who can't. */
export const ACTIVE = 'active';

export const DISPLAY_NAME_MAXIMUM_LENGTH = 80;

const personSchema = z.object({
  id: z.string(),
  display_name: z.string(),
  status: z.string(),
});

export interface DirectoryPerson {
  readonly id: string;
  readonly displayName: string;
  readonly status: string;
}

function toPerson(row: unknown): DirectoryPerson {
  const { id, display_name: displayName, status } = personSchema.parse(row);
  return { id, displayName, status };
}

export interface Directory {
  /** The person with this id, if they can sign in. */
  findActivePerson(id: string): Promise<DirectoryPerson | undefined>;
  /** Everyone who can sign in, by name. */
  listActivePeople(): Promise<DirectoryPerson[]>;
  /** Adds a person who can sign in. */
  addPerson(person: { id: string; displayName: string }): Promise<DirectoryPerson>;
}

export function createDirectory(database: D1Database): Directory {
  // A session that starts at the primary never reads a replica that has yet to hear of a write.
  const primary = () => database.withSession('first-primary');
  return {
    async findActivePerson(id) {
      const row = await primary()
        .prepare('SELECT id, display_name, status FROM people WHERE id = ?1 AND status = ?2')
        .bind(id, ACTIVE)
        .first();
      return row === null ? undefined : toPerson(row);
    },
    async listActivePeople() {
      const { results } = await primary()
        .prepare(
          'SELECT id, display_name, status FROM people WHERE status = ?1 ORDER BY display_name, id',
        )
        .bind(ACTIVE)
        .all();
      return results.map(toPerson);
    },
    async addPerson({ id, displayName }) {
      await primary()
        .prepare('INSERT INTO people (id, display_name, status) VALUES (?1, ?2, ?3)')
        .bind(id, displayName, ACTIVE)
        .run();
      return { id, displayName, status: ACTIVE };
    },
  };
}
