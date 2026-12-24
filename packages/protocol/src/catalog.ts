/**
 * The operation catalog: everything a client can ask Barnegat to do, each named once.
 *
 * An entry carries an operation's schemas, who may call it, the faults it can answer with, and
 * where it sits over REST. The person's object binds each entry to the code that runs it, and the
 * pages, the tests and every other client read the same entries, so an operation cannot mean one
 * thing over REST and another over JSON-RPC.
 *
 * @module catalog
 */

import type { FaultCode } from '@lostgradient/backchannel';
import type { z } from 'zod';
import {
  changesListInputSchema,
  changesListOutputSchema,
  changesSubscribeInputSchema,
  changesSubscribeOutputSchema,
  doneListInputSchema,
  doneListOutputSchema,
  feedEventSchema,
  historyListInputSchema,
  historyListOutputSchema,
  inboxCaptureInputSchema,
  inboxCaptureOutputSchema,
  inboxChangeInputSchema,
  inboxChangeOutputSchema,
  inboxCountInputSchema,
  inboxCountOutputSchema,
  inboxGetInputSchema,
  inboxGetOutputSchema,
  inboxListInputSchema,
  inboxListOutputSchema,
  inboxSplitInputSchema,
  inboxSplitOutputSchema,
  settingsGetInputSchema,
  settingsOutputSchema,
  settingsUpdateInputSchema,
} from './schemas.ts';
import type { Permission } from './scopes.ts';

/** Where one input field comes from in a REST request. */
export type RestSource =
  | { readonly in: 'path'; readonly name: string }
  | { readonly in: 'query'; readonly name: string; readonly type?: 'integer' }
  | { readonly in: 'body'; readonly name: string };

/** An operation's place over REST. Paths are relative to the API's root. */
export type RestRoute = {
  readonly method: 'GET' | 'PUT' | 'PATCH' | 'POST' | 'DELETE';
  readonly path: string;
  readonly sources: Readonly<Record<string, RestSource>>;
};

type EntryBase<Name extends string, Input extends z.ZodObject, Output extends z.ZodType> = {
  readonly name: Name;
  readonly summary: string;
  readonly description: string;
  readonly input: Input;
  readonly output: Output;
  readonly permission: Permission;
  /**
   * The faults this operation can answer with beyond the ones every operation can: a missing
   * session, a missing scope and input that fails its schema.
   */
  readonly faults: readonly FaultCode[];
  /** Whether a call changes anything. A read is safe to repeat and to cache. */
  readonly behavior: 'read' | 'command';
  /** Whether the write destroys something the person cannot get back. */
  readonly destructive: boolean;
};

export type UnaryEntry<
  Name extends string = string,
  Input extends z.ZodObject = z.ZodObject,
  Output extends z.ZodType = z.ZodType,
> = EntryBase<Name, Input, Output> & {
  readonly kind: 'unary';
  readonly rest: RestRoute;
};

export type SubscriptionEntry<
  Name extends string = string,
  Input extends z.ZodObject = z.ZodObject,
  Output extends z.ZodType = z.ZodType,
  Event extends z.ZodType = z.ZodType,
> = EntryBase<Name, Input, Output> & {
  readonly kind: 'subscription';
  readonly event: Event;
};

export type CatalogEntry = UnaryEntry | SubscriptionEntry;

const unary = <Name extends string, Input extends z.ZodObject, Output extends z.ZodType>(
  entry: Omit<UnaryEntry<Name, Input, Output>, 'kind'>,
): UnaryEntry<Name, Input, Output> => ({ kind: 'unary', ...entry });

const subscription = <
  Name extends string,
  Input extends z.ZodObject,
  Output extends z.ZodType,
  Event extends z.ZodType,
>(
  entry: Omit<SubscriptionEntry<Name, Input, Output, Event>, 'kind'>,
): SubscriptionEntry<Name, Input, Output, Event> => ({ kind: 'subscription', ...entry });

export const catalog = {
  'inbox.capture': unary({
    name: 'inbox.capture',
    summary: 'Capture something into the Inbox',
    description:
      'Saves the words and an optional note exactly as sent, under an id the client made. Sending the same id, words and note again returns the capture that was saved and writes nothing; the same id with different words or another note is refused.',
    input: inboxCaptureInputSchema,
    output: inboxCaptureOutputSchema,
    permission: { kind: 'scope', scope: 'inbox:capture' },
    faults: ['Conflict'],
    behavior: 'command',
    destructive: false,
    rest: {
      method: 'PUT',
      path: '/v1/inbox/:id',
      sources: {
        id: { in: 'path', name: 'id' },
        text: { in: 'body', name: 'text' },
        note: { in: 'body', name: 'note' },
        source: { in: 'body', name: 'source' },
      },
    },
  }),
  'inbox.split': unary({
    name: 'inbox.split',
    summary: 'Capture each line on its own',
    description:
      'Saves several captures in one write, in the order sent, each under an id the client made and all with the same note. Either every one is saved or none is. Sending the same split again returns the captures that were saved and writes nothing; any of its ids already used for something else refuses the whole split.',
    input: inboxSplitInputSchema,
    output: inboxSplitOutputSchema,
    permission: { kind: 'scope', scope: 'inbox:capture' },
    faults: ['Conflict'],
    behavior: 'command',
    destructive: false,
    rest: {
      method: 'POST',
      path: '/v1/inbox',
      sources: {
        captures: { in: 'body', name: 'captures' },
        note: { in: 'body', name: 'note' },
        source: { in: 'body', name: 'source' },
      },
    },
  }),
  'inbox.complete': unary({
    name: 'inbox.complete',
    summary: 'Check off a capture',
    description:
      'Takes an unprocessed capture out of the Inbox as done. Checking off one that is already done returns it and writes nothing. A capture that has changed since the caller read it is left alone, so a retry that arrives late never repeats what was undone.',
    input: inboxChangeInputSchema,
    output: inboxChangeOutputSchema,
    permission: { kind: 'scope', scope: 'lists:organize' },
    faults: ['NotFound', 'Conflict', 'StaleRevision'],
    behavior: 'command',
    destructive: false,
    rest: {
      method: 'POST',
      path: '/v1/inbox/:id/complete',
      sources: { id: { in: 'path', name: 'id' }, version: { in: 'body', name: 'version' } },
    },
  }),
  'inbox.reopen': unary({
    name: 'inbox.reopen',
    summary: 'Undo checking off a capture',
    description:
      'Makes a checked-off capture unprocessed again, in its original place and with its skipped mark kept. One that is already unprocessed is returned and nothing is written.',
    input: inboxChangeInputSchema,
    output: inboxChangeOutputSchema,
    permission: { kind: 'scope', scope: 'lists:organize' },
    faults: ['NotFound', 'Conflict', 'StaleRevision'],
    behavior: 'command',
    destructive: false,
    rest: {
      method: 'POST',
      path: '/v1/inbox/:id/reopen',
      sources: { id: { in: 'path', name: 'id' }, version: { in: 'body', name: 'version' } },
    },
  }),
  'inbox.restore': unary({
    name: 'inbox.restore',
    summary: 'Restore a discarded capture',
    description:
      'Puts a discarded capture back in the Inbox at the place its time gives it, no longer marked as skipped. One that is already unprocessed is returned and nothing is written.',
    input: inboxChangeInputSchema,
    output: inboxChangeOutputSchema,
    permission: { kind: 'scope', scope: 'lists:organize' },
    faults: ['NotFound', 'Conflict', 'StaleRevision'],
    behavior: 'command',
    destructive: false,
    rest: {
      method: 'POST',
      path: '/v1/inbox/:id/restore',
      sources: { id: { in: 'path', name: 'id' }, version: { in: 'body', name: 'version' } },
    },
  }),
  'inbox.get': unary({
    name: 'inbox.get',
    summary: 'Read one capture',
    description:
      'Returns the capture with this id, whatever has become of it since. A caller without the scope for closed records is told that a closed one is not found.',
    input: inboxGetInputSchema,
    output: inboxGetOutputSchema,
    permission: { kind: 'scope', scope: 'lists:read' },
    faults: ['NotFound'],
    behavior: 'read',
    destructive: false,
    rest: {
      method: 'GET',
      path: '/v1/inbox/:id',
      sources: { id: { in: 'path', name: 'id' } },
    },
  }),
  'inbox.list': unary({
    name: 'inbox.list',
    summary: 'List the Inbox',
    description:
      'Returns the captures nobody has decided on yet, oldest first, a page at a time. A filter leaves only those with a draft, or only those that were skipped.',
    input: inboxListInputSchema,
    output: inboxListOutputSchema,
    permission: { kind: 'scope', scope: 'lists:read' },
    faults: [],
    behavior: 'read',
    destructive: false,
    rest: {
      method: 'GET',
      path: '/v1/inbox',
      sources: {
        filter: { in: 'query', name: 'filter' },
        cursor: { in: 'query', name: 'cursor' },
        limit: { in: 'query', name: 'limit', type: 'integer' },
      },
    },
  }),
  'inbox.count': unary({
    name: 'inbox.count',
    summary: 'Count the Inbox',
    description:
      'Returns how many captures nobody has decided on yet, how many of them have a draft or were skipped, when the oldest was captured and when a capture was last clarified. A page of the list says only how many it holds, so a badge asks this.',
    input: inboxCountInputSchema,
    output: inboxCountOutputSchema,
    permission: { kind: 'scope', scope: 'lists:read' },
    faults: [],
    behavior: 'read',
    destructive: false,
    // Not under `/v1/inbox/`, where the next part of the path is a capture's id.
    rest: { method: 'GET', path: '/v1/inbox-count', sources: {} },
  }),
  'done.list': unary({
    name: 'done.list',
    summary: 'List what is done',
    description:
      'Returns the captures that were checked off or clarified, the last one closed first, a page at a time.',
    input: doneListInputSchema,
    output: doneListOutputSchema,
    permission: { kind: 'scope', scope: 'lists:closed' },
    faults: [],
    behavior: 'read',
    destructive: false,
    rest: {
      method: 'GET',
      path: '/v1/done',
      sources: {
        cursor: { in: 'query', name: 'cursor' },
        limit: { in: 'query', name: 'limit', type: 'integer' },
      },
    },
  }),
  'history.list': unary({
    name: 'history.list',
    summary: 'List capture history',
    description:
      'Returns the captures that have left the Inbox, the last one closed first, a page at a time. A filter leaves one way of leaving, and a search leaves the captures that hold its words, give or take case, accents, punctuation and one wrong letter in a word.',
    input: historyListInputSchema,
    output: historyListOutputSchema,
    permission: { kind: 'scope', scope: 'lists:closed' },
    faults: [],
    behavior: 'read',
    destructive: false,
    rest: {
      method: 'GET',
      path: '/v1/history',
      sources: {
        filter: { in: 'query', name: 'filter' },
        query: { in: 'query', name: 'query' },
        cursor: { in: 'query', name: 'cursor' },
        limit: { in: 'query', name: 'limit', type: 'integer' },
      },
    },
  }),
  'settings.get': unary({
    name: 'settings.get',
    summary: 'Read the settings',
    description: "Returns the person's settings, with defaults for anything never saved.",
    input: settingsGetInputSchema,
    output: settingsOutputSchema,
    permission: { kind: 'session' },
    faults: [],
    behavior: 'read',
    destructive: false,
    rest: { method: 'GET', path: '/v1/settings', sources: {} },
  }),
  'settings.update': unary({
    name: 'settings.update',
    summary: 'Change the settings',
    description:
      'Saves the settings named and leaves the rest. Saving a value that is already set writes nothing.',
    input: settingsUpdateInputSchema,
    output: settingsOutputSchema,
    permission: { kind: 'session' },
    faults: [],
    behavior: 'command',
    destructive: false,
    rest: {
      method: 'PATCH',
      path: '/v1/settings',
      sources: {
        timeZone: { in: 'body', name: 'timeZone' },
        appearance: { in: 'body', name: 'appearance' },
        singleKeyShortcuts: { in: 'body', name: 'singleKeyShortcuts' },
      },
    },
  }),
  'changes.list': unary({
    name: 'changes.list',
    summary: 'List what changed',
    description:
      'Returns the writes after a place in the change feed, oldest first. A place older than the feed keeps answers with `reload` instead, and the place to continue from.',
    input: changesListInputSchema,
    output: changesListOutputSchema,
    permission: { kind: 'scope', scope: 'lists:read' },
    faults: [],
    behavior: 'read',
    destructive: false,
    rest: {
      method: 'GET',
      path: '/v1/changes',
      sources: {
        after: { in: 'query', name: 'after' },
        limit: { in: 'query', name: 'limit', type: 'integer' },
      },
    },
  }),
  'changes.subscribe': subscription({
    name: 'changes.subscribe',
    summary: 'Follow what changes',
    description:
      'Replays every write after a place in the change feed, then sends each new write as it lands. A place older than the feed keeps gets one `reload` event first.',
    input: changesSubscribeInputSchema,
    output: changesSubscribeOutputSchema,
    event: feedEventSchema,
    permission: { kind: 'scope', scope: 'lists:read' },
    faults: [],
    behavior: 'read',
    destructive: false,
  }),
} as const;

export type Catalog = typeof catalog;
export type OperationName = keyof Catalog;

export function isOperationName(value: string): value is OperationName {
  return Object.hasOwn(catalog, value);
}

export const OPERATION_NAMES: OperationName[] = Object.keys(catalog).filter(isOperationName);

export type UnaryOperationName = {
  [Name in OperationName]: Catalog[Name] extends { kind: 'unary' } ? Name : never;
}[OperationName];

export type SubscriptionOperationName = Exclude<OperationName, UnaryOperationName>;

export type OperationInput<Name extends OperationName> = z.output<Catalog[Name]['input']>;
export type OperationOutput<Name extends OperationName> = z.output<Catalog[Name]['output']>;

/** The unary entries, for anything that walks the REST routes. */
export function unaryEntries(): UnaryEntry[] {
  return Object.values(catalog).filter((entry): entry is Extract<typeof entry, UnaryEntry> => {
    return entry.kind === 'unary';
  });
}

/**
 * The input and output of every unary operation, in the shape Backchannel's typed client takes:
 * `createCatalogClient<ClientOperationTypes>(transport)`.
 */
export type ClientOperationTypes = {
  [Name in UnaryOperationName]: {
    readonly input: z.input<Catalog[Name]['input']>;
    readonly output: OperationOutput<Name>;
  };
};

/** The operations a write of each kind makes stale, so a cache knows what to read again. */
export const READS_BY_CHANGE_KIND = {
  capture: ['inbox.list', 'inbox.get', 'inbox.count', 'done.list', 'history.list'],
  // A capture is read with its draft.
  draft: ['inbox.list', 'inbox.get', 'inbox.count', 'done.list', 'history.list'],
  settings: ['settings.get'],
} as const satisfies Partial<Record<string, readonly UnaryOperationName[]>>;
