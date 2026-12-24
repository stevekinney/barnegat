/**
 * The shapes that cross the wire: what each operation takes and returns, and what the change feed
 * sends. Every client, the pages included, reads and writes these and nothing else.
 *
 * @module schemas
 */

import {
  CAPTURE_SOURCES,
  CAPTURE_STATES,
  CHANGE_SUBJECT_KINDS,
  CLIENT_CAPTURE_SOURCES,
  isBlankCapture,
  isTimeZone,
  parseInstant,
} from '@barnegat/domain';
import { z } from 'zod';

/** Longest capture kept, in characters. A capture is a thought, not a document. */
export const CAPTURE_TEXT_MAXIMUM_LENGTH = 10_000;

/** Longest note kept beside a capture, in characters. */
export const CAPTURE_NOTE_MAXIMUM_LENGTH = 10_000;

/** How many rows a list returns at most, and by default. */
export const PAGE_SIZE = 50;

/** The most captures one text splits into: what one page of the Inbox shows. */
export const SPLIT_MAXIMUM_CAPTURES = PAGE_SIZE;

/** Longest search, in characters. */
export const SEARCH_MAXIMUM_LENGTH = 200;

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

/**
 * A place in the Inbox: the version its last capture was saved at, and that capture's place among
 * the ones saved with it. A version alone is after everything saved at it.
 */
export const inboxPlaceSchema = z
  .string()
  .regex(/^(?:0|[1-9]\d{0,15})(?:\.(?:0|[1-9]\d{0,5}))?$/, {
    error: 'A place is a `nextCursor` or a `previousCursor` from another page',
  })
  .meta({ description: 'A place in the Inbox, as another page gave it.' });

/** A place among closed captures: when the last one closed, then its place in the Inbox. */
export const closedPlaceSchema = z
  .string()
  .regex(/^[1-9]\d{0,15}\.[1-9]\d{0,15}\.(?:0|[1-9]\d{0,5})$/, {
    error: 'A place is a `nextCursor` or a `previousCursor` from another page',
  })
  .meta({ description: 'A place among closed captures, as another page gave it.' });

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

export const captureNoteSchema = z
  .string()
  .max(CAPTURE_NOTE_MAXIMUM_LENGTH, {
    error: `A note is at most ${CAPTURE_NOTE_MAXIMUM_LENGTH} characters`,
  })
  .refine((value) => value.isWellFormed(), {
    error: 'A note is text: a surrogate must be half of a pair',
  })
  .meta({ description: 'A note to keep beside the words, stored exactly as sent.' });

const clientSourceSchema = z.enum(CLIENT_CAPTURE_SOURCES).meta({
  description:
    'Where the person captured this. Leave it out for `typed`. A client cannot name any other source.',
});

export const captureSchema = z
  .object({
    id: recordIdSchema,
    kind: z.literal('capture'),
    state: z.enum(CAPTURE_STATES),
    text: z.string().meta({ description: 'The words exactly as they were captured.' }),
    note: z.string().meta({ description: 'The note kept beside the words. Empty when none was.' }),
    source: z.enum(CAPTURE_SOURCES).meta({ description: 'Where it was captured.' }),
    capturedAt: instantSchema,
    closedAt: instantSchema.nullable().meta({
      description: 'When it was clarified, checked off or discarded. Null while it is unprocessed.',
    }),
    skippedAt: instantSchema.nullable().meta({
      description: 'When it was last skipped, or null. A skipped capture stays in the Inbox.',
    }),
    draft: z
      .object({
        stage: z.string().min(1).meta({ description: 'The step its answers stop at.' }),
        savedAt: instantSchema,
      })
      .nullable()
      .meta({ description: 'The unfinished clarification of this capture, if there is one.' }),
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
    singleKeyShortcuts: z.boolean().meta({
      description: 'Whether a single key, such as C, works as a shortcut. On until turned off.',
    }),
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

const captureVersionSchema = z.number().int().positive().meta({
  description: 'The `version` of the capture as the caller last read it.',
});

export const inboxCaptureInputSchema = z.object({
  id: recordIdSchema,
  text: captureTextSchema,
  note: captureNoteSchema.optional(),
  source: clientSourceSchema.optional(),
});
export const inboxCaptureOutputSchema = z.object({
  item: captureSchema,
  version: versionSchema.meta({ description: "The person's version this capture was saved at." }),
});

export const inboxSplitInputSchema = z
  .object({
    captures: z
      .array(z.object({ id: recordIdSchema, text: captureTextSchema }).strict())
      .min(2, { error: 'A split makes at least two captures' })
      .max(SPLIT_MAXIMUM_CAPTURES, {
        error: `A split makes at most ${SPLIT_MAXIMUM_CAPTURES} captures`,
      })
      .meta({ description: 'The new captures in order, each under an id the client made.' }),
    note: captureNoteSchema.optional().meta({ description: 'A note every new capture gets.' }),
    source: clientSourceSchema.optional(),
  })
  .refine(({ captures }) => new Set(captures.map(({ id }) => id)).size === captures.length, {
    error: 'Each new capture needs an id of its own',
    path: ['captures'],
  })
  // The lines of one capture are no longer than that capture could be, so the largest split is
  // also a request that every transport can carry.
  .refine(
    ({ captures }) =>
      captures.reduce((length, { text }) => length + text.length, 0) <= CAPTURE_TEXT_MAXIMUM_LENGTH,
    {
      error: `A split is at most ${CAPTURE_TEXT_MAXIMUM_LENGTH} characters in all`,
      path: ['captures'],
    },
  );
export const inboxSplitOutputSchema = z.object({
  items: z.array(captureSchema).meta({ description: 'The new captures, in the order sent.' }),
  version: versionSchema.meta({ description: "The person's version they were saved at." }),
});

/** Checking off, undoing that and restoring all name a capture and the version the caller read. */
export const inboxChangeInputSchema = z.object({
  id: recordIdSchema,
  version: captureVersionSchema,
});
export const inboxChangeOutputSchema = z.object({ item: captureSchema });

export const inboxGetInputSchema = z.object({ id: recordIdSchema });
export const inboxGetOutputSchema = z.object({ item: captureSchema });

/** What the Inbox can be narrowed to. */
export const INBOX_FILTERS = ['all', 'drafts', 'skipped'] as const;

const countSchema = z.number().int().nonnegative();
const beforeSchema = countSchema.meta({
  description: 'How many of the list come before this page. Zero on the first page.',
});

/** The place to ask for the page before, which only the server can tell. */
const previousCursorOf = <Place extends z.ZodType>(place: Place) =>
  place.nullable().meta({
    description:
      'The `cursor` of the page before. Null when that is the first page, and on the first page itself.',
  });

export const inboxListInputSchema = z.object({
  filter: z.enum(INBOX_FILTERS).optional().meta({
    description:
      'Only the captures with a draft, or only the skipped ones. All of them by default.',
  }),
  cursor: inboxPlaceSchema.optional().meta({
    description:
      'The `nextCursor` of the page before, or the `previousCursor` of the page after. Leave it out for the first page.',
  }),
  limit: pageLimitSchema,
});
export const inboxListOutputSchema = z.object({
  items: z.array(captureSchema).meta({ description: 'Unprocessed captures, oldest first.' }),
  nextCursor: inboxPlaceSchema.nullable().meta({ description: 'Null on the last page.' }),
  previousCursor: previousCursorOf(inboxPlaceSchema),
  before: beforeSchema,
  version: versionSchema.meta({ description: "The person's version when the page was read." }),
});

export const doneListInputSchema = z.object({
  cursor: closedPlaceSchema.optional().meta({
    description:
      'The `nextCursor` of the page before, or the `previousCursor` of the page after. Leave it out for the first page.',
  }),
  limit: pageLimitSchema,
});
export const doneListOutputSchema = z.object({
  items: z
    .array(captureSchema)
    .meta({ description: 'Captures checked off or clarified, the last one closed first.' }),
  nextCursor: closedPlaceSchema.nullable().meta({ description: 'Null on the last page.' }),
  previousCursor: previousCursorOf(closedPlaceSchema),
  before: beforeSchema,
  total: countSchema.meta({ description: 'How many there are, over every page.' }),
  version: versionSchema.meta({ description: "The person's version when the page was read." }),
});

/** What capture history can be narrowed to: everything, or one way out of the Inbox. */
export const HISTORY_FILTERS = ['all', 'clarified', 'done', 'discarded'] as const;

export const historyListInputSchema = z.object({
  filter: z.enum(HISTORY_FILTERS).optional().meta({
    description: 'Only the captures that left the Inbox this way. All of them by default.',
  }),
  query: z
    .string()
    .max(SEARCH_MAXIMUM_LENGTH, {
      error: `A search is at most ${SEARCH_MAXIMUM_LENGTH} characters`,
    })
    .optional()
    .meta({
      description:
        "Only the captures whose words hold this. Case, accents, punctuation and one wrong letter in a word don't matter. A blank one doesn't narrow.",
    }),
  cursor: closedPlaceSchema.optional().meta({
    description:
      'The `nextCursor` of the page before, or the `previousCursor` of the page after. Leave it out for the first page.',
  }),
  limit: pageLimitSchema,
});
export const historyListOutputSchema = z.object({
  items: z
    .array(captureSchema)
    .meta({ description: 'Captures that have left the Inbox, the last one closed first.' }),
  nextCursor: closedPlaceSchema.nullable().meta({ description: 'Null on the last page.' }),
  previousCursor: previousCursorOf(closedPlaceSchema),
  before: beforeSchema,
  total: countSchema.meta({
    description:
      'How many captures have left the Inbox, whatever the filter and the search. It tells an empty history from a search that found nothing.',
  }),
  matching: countSchema.meta({
    description: 'How many the filter and the search leave, over every page.',
  }),
  version: versionSchema.meta({ description: "The person's version when the page was read." }),
});

export const inboxCountInputSchema = z.object({});
export const inboxCountOutputSchema = z.object({
  unprocessed: z
    .number()
    .int()
    .nonnegative()
    .meta({ description: 'How many captures nobody has decided on yet.' }),
  drafts: countSchema.meta({ description: 'How many of those have a draft.' }),
  skipped: countSchema.meta({ description: 'How many of those were skipped.' }),
  oldestCapturedAt: instantSchema.nullable().meta({
    description: 'When the oldest of those was captured, or null when there are none.',
  }),
  lastClarifiedAt: instantSchema.nullable().meta({
    description: 'When a capture was last clarified, or null when none ever was.',
  }),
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
    singleKeyShortcuts: z.boolean().optional(),
  })
  .refine((value) => Object.values(value).some((setting) => setting !== undefined), {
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
