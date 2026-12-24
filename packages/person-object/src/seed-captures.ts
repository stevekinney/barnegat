/**
 * Puts captures in states that nothing in production leads to yet: with a draft, skipped,
 * clarified or discarded. Tests and the development Worker use it to show the screens that draw
 * them.
 *
 * Only `seedable-person.ts` offers this to a caller, and only the development Worker is built with
 * that. The build fails if {@link DEVELOPMENT_SEED_PATH} is in the production bundle.
 *
 * @module seed-captures
 */

import { CAPTURE_STATES, millisecondsOfInstant, parseInstant } from '@barnegat/domain';
import {
  captureNoteSchema,
  captureSchema,
  captureTextSchema,
  recordIdSchema,
  type Capture,
  type Change,
} from '@barnegat/protocol';
import { z } from 'zod';
import {
  CLARIFICATION_DRAFT,
  CaptureConflictError,
  createStore,
  type StoreStorage,
} from './store.ts';

/** Where the development Worker's person object takes captures to seed, under the API's root. */
export const DEVELOPMENT_SEED_PATH = '/development/seed-captures';

const timeSchema = z.string().transform((value, context) => {
  const instant = parseInstant(value);
  if (instant !== undefined) return millisecondsOfInstant(instant);
  context.addIssue({ code: 'custom', message: 'A time is an ISO 8601 UTC timestamp' });
  return z.NEVER;
});

const seededCaptureSchema = z.strictObject({
  id: recordIdSchema.optional(),
  text: captureTextSchema,
  note: captureNoteSchema.optional(),
  source: captureSchema.shape.source.optional(),
  capturedAt: timeSchema.optional(),
  skippedAt: timeSchema.optional(),
  draft: z.strictObject({ stage: z.string().min(1), savedAt: timeSchema.optional() }).optional(),
  closed: z
    .strictObject({
      state: z.enum(CAPTURE_STATES).exclude(['unprocessed']),
      at: timeSchema.optional(),
    })
    .optional(),
});

/** The captures to add, oldest first: this is the order they join the Inbox in. */
export const seedCapturesInputSchema = z.strictObject({
  captures: z.array(seededCaptureSchema).min(1).max(500),
});

export type SeedCapturesInput = z.input<typeof seedCapturesInputSchema>;

export const seedCapturesOutputSchema = z.object({ items: z.array(captureSchema) });

const EVENT_FOR = {
  done: 'checked-off',
  clarified: 'clarified',
  discarded: 'discarded',
} as const;

/**
 * Add `input`'s captures as if each had been captured, skipped, drafted and closed at the times it
 * gives, through the same store every other write goes through. Either all are added or none is.
 */
export function seedCaptures(
  storage: StoreStorage,
  input: z.output<typeof seedCapturesInputSchema>,
  now: () => number = Date.now,
): { items: Capture[]; changes: Change[] } {
  let clock = now();
  const store = createStore(storage, () => clock);
  const at = (time: number | undefined): void => {
    clock = time ?? now();
  };
  return storage.transactionSync(() => {
    const changes: Change[] = [];
    const seeds = input.captures.map((seed) => ({ ...seed, id: seed.id ?? crypto.randomUUID() }));
    for (const seed of seeds) {
      const capture = { kind: 'capture', id: seed.id } as const;
      at(seed.capturedAt);
      const { change } = store.capture(seed);
      // Seeding is not a retry: a capture that is already there may have moved on since.
      if (change === undefined) throw new CaptureConflictError(seed.id);
      changes.push(change);
      if (seed.skippedAt !== undefined) {
        at(seed.skippedAt);
        const skipped = store.appendChange('capture', seed.id, [capture]);
        storage.sql.exec(
          `UPDATE items SET skipped_at = ?, version = ? WHERE id = ?`,
          skipped.time,
          skipped.version,
          seed.id,
        );
        changes.push(skipped);
      }
      if (seed.draft !== undefined) {
        at(seed.draft.savedAt);
        const draftId = crypto.randomUUID();
        const drafted = store.appendChange('draft', draftId, [
          { kind: 'draft', id: draftId },
          capture,
        ]);
        storage.sql.exec(
          `INSERT INTO drafts (id, kind, subject_kind, subject_id, stage, saved_at, version)
           VALUES (?, ?, 'capture', ?, ?, ?, ?)`,
          draftId,
          CLARIFICATION_DRAFT,
          seed.id,
          seed.draft.stage,
          drafted.time,
          drafted.version,
        );
        changes.push(drafted);
      }
    }
    // Closed lists follow the order captures closed in, whatever order they were captured in.
    const closing = seeds
      .flatMap(({ id, closed }) =>
        closed === undefined ? [] : [{ id, state: closed.state, time: closed.at ?? now() }],
      )
      .toSorted((one, other) => one.time - other.time);
    for (const { id, state, time } of closing) {
      at(time);
      const version = store.getCapture(id)?.version ?? 0;
      const { change } = store.recordCaptureEvent(EVENT_FOR[state], { id, version });
      if (change !== undefined) changes.push(change);
    }
    const items = seeds.flatMap(({ id }) => store.getCapture(id) ?? []);
    return { items, changes };
  });
}
