/**
 * The shapes that cross the wire: what each operation takes and returns, and what the change feed
 * sends. Every client, the pages included, reads and writes these and nothing else.
 *
 * @module schemas
 */

import {
  CAPTURE_STATES,
  CHANGE_SUBJECT_KINDS,
  isBlankCapture,
  isTimeZone,
  parseInstant,
} from '@barnegat/domain';
import { z } from 'zod';

/** Longest capture kept, in characters. A capture is a thought, not a document. */
export const CAPTURE_TEXT_MAXIMUM_LENGTH = 10_000;

/** How many rows a list returns at most, and by default. */
export const PAGE_SIZE = 50;

/**
 * An id the client makes before it sends a record, so a retried request names the same record.
 * A lowercase UUID, as `crypto.randomUUID()` writes it.
 */
export const recordIdSchema = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/, {
    error: 'An id is a lowercase UUID',
  })
  .meta({ description: 'A client-made record id: a lowercase UUID.' });

/**
 * A place in the change feed: the person's version as a decimal number. `0` is before the first
 * write.
 */
export const cursorSchema = z
  .string()
  .regex(/^(?:0|[1-9]\d{0,15})$/, { error: 'A cursor is a version number' })
  .meta({ description: "A place in the change feed: the person's version at that point." });

const instantSchema = z
  .string()
  .refine((value) => parseInstant(value) !== undefined, {
    error: 'A time is an ISO 8601 UTC timestamp with milliseconds',
  })
  .meta({ description: 'A moment, as an ISO 8601 UTC timestamp with milliseconds.' });

const versionSchema = z
  .number()
  .int()
  .nonnegative()
  .meta({ description: "The person's version: it goes up by one with every write." });

export const captureTextSchema = z
  .string()
  .max(CAPTURE_TEXT_MAXIMUM_LENGTH, {
    error: `A capture is at most ${CAPTURE_TEXT_MAXIMUM_LENGTH} characters`,
  })
  // Half of a surrogate pair cannot be written as UTF-8, which is what the store keeps. Saved, it
  // would read back as other words, and the same request again would no longer match the first.
  .refine((value) => value.isWellFormed(), {
    error: 'A capture is text: a surrogate must be half of a pair',
  })
  .refine((value) => !isBlankCapture(value), { error: 'A capture needs some words' })
  .meta({ description: 'The words as typed. They are stored exactly as sent.' });

export const captureSchema = z
  .object({
    id: recordIdSchema,
    kind: z.literal('capture'),
    state: z.enum(CAPTURE_STATES),
    text: z.string().meta({ description: 'The words exactly as they were captured.' }),
    capturedAt: instantSchema,
    version: versionSchema.meta({
      description: "The person's version when this capture last changed.",
    }),
  })
  .meta({ id: 'Capture', description: 'Something caught in the Inbox, not yet decided on.' });

export type Capture = z.infer<typeof captureSchema>;

export const APPEARANCES = ['system', 'light', 'dark'] as const;

export const timeZoneSchema = z
  .string()
  .refine(isTimeZone, { error: 'A time zone is an IANA name such as America/Los_Angeles' })
  .meta({ description: 'An IANA time zone name.' });

export const settingsSchema = z
  .object({
    timeZone: timeZoneSchema,
    timeZoneKnown: z.boolean().meta({
      description:
        'False until a time zone has been saved. Until then `timeZone` is the default, not a choice.',
    }),
    appearance: z.enum(APPEARANCES),
  })
  .meta({ id: 'Settings', description: "The person's settings." });

export type Settings = z.infer<typeof settingsSchema>;

export const changedRecordSchema = z.object({
  kind: z.enum(CHANGE_SUBJECT_KINDS),
  id: z.string(),
});

export type ChangedRecord = z.infer<typeof changedRecordSchema>;

export const changeSchema = z
  .object({
    version: versionSchema.meta({ description: "The person's version after this write." }),
    kind: z.enum(CHANGE_SUBJECT_KINDS).meta({ description: 'The kind of the main record.' }),
    id: z.string().meta({ description: 'The id of the main record.' }),
    time: instantSchema,
    records: z
      .array(changedRecordSchema)
      .min(1)
      .meta({ description: 'Every record this write changed, the main one first.' }),
  })
  .meta({ id: 'Change', description: 'One write, as the change feed records it.' });

export type Change = z.infer<typeof changeSchema>;

const envelopeFields = {
  sequence: z.number().int().meta({ description: 'The version this event stands at.' }),
  cursor: cursorSchema,
  emittedAtMs: z.number().meta({ description: 'When the server sent this, in milliseconds.' }),
};

/** One write, as it travels down the live feed. The page re-reads what the change names. */
export const changeEventSchema = z.object({
  kind: z.literal('change'),
  type: z.literal('change'),
  ...envelopeFields,
  change: changeSchema,
});

/**
 * Sent when a subscriber asks to resume from a place the feed no longer keeps. Events were missed
 * and cannot be replayed, so the client re-reads everything and continues from `cursor`.
 */
export const reloadEventSchema = z.object({
  kind: z.literal('reload'),
  type: z.literal('reload'),
  ...envelopeFields,
});

export const feedEventSchema = z.discriminatedUnion('type', [changeEventSchema, reloadEventSchema]);

export type ChangeEvent = z.infer<typeof changeEventSchema>;
export type ReloadEvent = z.infer<typeof reloadEventSchema>;
export type FeedEvent = z.infer<typeof feedEventSchema>;

const pageLimitSchema = z
  .number()
  .int()
  .min(1)
  .max(PAGE_SIZE)
  .optional()
  .meta({ description: `How many rows to return: ${PAGE_SIZE} at most, and by default.` });

export const inboxCaptureInputSchema = z.object({ id: recordIdSchema, text: captureTextSchema });
export const inboxCaptureOutputSchema = z.object({
  item: captureSchema,
  version: versionSchema.meta({ description: "The person's version this capture was saved at." }),
});

export const inboxGetInputSchema = z.object({ id: recordIdSchema });
export const inboxGetOutputSchema = z.object({ item: captureSchema });

export const inboxListInputSchema = z.object({
  cursor: cursorSchema.optional().meta({
    description: 'The `nextCursor` of the page before. Leave it out for the first page.',
  }),
  limit: pageLimitSchema,
});
export const inboxListOutputSchema = z.object({
  items: z.array(captureSchema).meta({ description: 'Unprocessed captures, oldest first.' }),
  nextCursor: cursorSchema.nullable().meta({ description: 'Null on the last page.' }),
  version: versionSchema.meta({ description: "The person's version when the page was read." }),
});

export const inboxCountInputSchema = z.object({});
export const inboxCountOutputSchema = z.object({
  unprocessed: z
    .number()
    .int()
    .nonnegative()
    .meta({ description: 'How many captures nobody has decided on yet.' }),
  version: versionSchema.meta({ description: "The person's version when they were counted." }),
});

export const settingsGetInputSchema = z.object({});
export const settingsOutputSchema = z.object({
  settings: settingsSchema,
  version: versionSchema.meta({ description: "The person's version when this was read or saved." }),
});

export const settingsUpdateInputSchema = z
  .object({
    timeZone: timeZoneSchema.optional(),
    appearance: z.enum(APPEARANCES).optional(),
  })
  .refine((value) => value.timeZone !== undefined || value.appearance !== undefined, {
    error: 'Name at least one setting to change',
  });

export const changesListInputSchema = z.object({
  after: cursorSchema.optional().meta({
    description: 'Return changes after this place. Leave it out to start from the oldest kept.',
  }),
  limit: pageLimitSchema,
});
export const changesListOutputSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('changes'),
    changes: z.array(changeSchema),
    cursor: cursorSchema.meta({ description: 'Where to continue from.' }),
    more: z.boolean().meta({ description: 'Whether another page follows.' }),
  }),
  z.object({
    type: z.literal('reload'),
    cursor: cursorSchema.meta({
      description: 'Changes after `after` were dropped. Re-read everything, then continue here.',
    }),
  }),
]);

export const changesSubscribeInputSchema = z.object({
  fromCursor: cursorSchema.optional().meta({
    description:
      'Replay every change after this place, then stay live. Leave it out to start from now.',
  }),
});
export const changesSubscribeOutputSchema = z.object({
  subscriptionId: z.string(),
  cursor: cursorSchema,
});
