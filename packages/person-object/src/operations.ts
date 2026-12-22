/**
 * Binds each catalog entry to the code that runs it inside a person's object.
 *
 * The entry says what an operation takes, returns and may answer with; this module adds only what
 * it does. Nothing here knows which transport a call came in on.
 *
 * @module operations
 */

import {
  createReplayAwareClosableIterable,
  createScopeVocabulary,
  defineOperation,
  type OperationContext,
  type OperationFault,
  type OperationHandlerOptions,
} from '@lostgradient/backchannel';
import {
  PAGE_SIZE,
  SCOPES,
  catalog,
  requiredScope,
  type CatalogEntry,
  type Change,
  type Permission,
  type UnaryEntry,
} from '@barnegat/protocol';
import type { z } from 'zod';
import { cursorOf, type ChangeFeed } from './change-feed.ts';
import { CaptureConflictError, type Store } from './store.ts';

/** What an operation reaches inside the object. */
export type PersonHost = {
  readonly store: Store;
  readonly changeFeed: ChangeFeed;
  /** Tell everyone following live about a write that has committed. */
  readonly publish: (change: Change | undefined) => void;
};

/** The scopes a credential can carry. A scope name outside this list is dropped. */
export const scopeVocabulary = createScopeVocabulary(SCOPES);

type AccessPolicy = Parameters<typeof defineOperation>[0]['access'];

function accessFor(permission: Permission): AccessPolicy {
  return { kind: 'scoped', scopes: { kind: 'anyOf', scopes: [requiredScope(permission)] } };
}

/** What every entry contributes to its operation, whatever it does. */
function described(entry: CatalogEntry) {
  const subscription = entry.kind === 'subscription';
  return {
    name: entry.name,
    summary: entry.summary,
    description: entry.description,
    tags: [entry.name.split('.')[0] ?? entry.name],
    access: accessFor(entry.permission),
    producibleFaults: entry.faults,
    destructive: entry.destructive,
    // The documents are served only to a verified caller, so they can list every operation.
    discoverable: true,
    // Not offered to connected clients until a connection can be granted: that arrives with MCP.
    mcpExposable: false,
    transports: {
      http: true,
      jsonRpcHttp: !subscription,
      jsonRpcWebSocket: false,
      jsonRpcStdio: false,
    },
    unknownKeyPolicy: { http: 'reject', jsonRpc: 'reject' },
  } as const;
}

function notFound(resource: string, identifier: string): OperationFault {
  return {
    code: 'NotFound',
    message: `No ${resource} with that id`,
    data: { resource, identifier },
  };
}

/** Bind a unary catalog entry to what it does. */
function unary<Input extends z.ZodObject, Output extends z.ZodType>(
  entry: UnaryEntry<string, Input, Output>,
  invoke: (context: OperationContext<z.output<Input>, PersonHost>) => Promise<z.input<Output>>,
) {
  return defineOperation<Input, Output, PersonHost>({
    ...described(entry),
    inputSchema: entry.input,
    outputSchema: entry.output,
    invoke,
  });
}

export function bindOperations(): OperationHandlerOptions<PersonHost>['operations'] {
  const changesSubscribe = catalog['changes.subscribe'];

  return [
    unary(catalog['inbox.capture'], async ({ input, host }) => {
      try {
        const result = host.store.capture(input);
        host.publish(result.change);
        return { item: result.item, version: result.version };
      } catch (error) {
        if (!(error instanceof CaptureConflictError)) throw error;
        const fault: OperationFault = {
          code: 'Conflict',
          message: 'A different capture already has this id',
          data: { reason: 'id-in-use' },
        };
        throw fault;
      }
    }),

    unary(catalog['inbox.get'], async ({ input, host }) => {
      const item = host.store.getCapture(input.id);
      if (!item) throw notFound('capture', input.id);
      return { item };
    }),

    unary(catalog['inbox.list'], async ({ input, host }) =>
      host.store.listInbox({
        ...(input.cursor === undefined ? {} : { after: Number(input.cursor) }),
        ...(input.limit === undefined ? {} : { limit: input.limit }),
      }),
    ),

    unary(catalog['settings.get'], async ({ host }) => host.store.settings()),

    unary(catalog['settings.update'], async ({ input, host }) => {
      const result = host.store.updateSettings({
        ...(input.timeZone === undefined ? {} : { timeZone: input.timeZone }),
        ...(input.appearance === undefined ? {} : { appearance: input.appearance }),
      });
      host.publish(result.change);
      return { settings: result.settings, version: result.version };
    }),

    unary(catalog['changes.list'], async ({ input, host }) => {
      const { store, changeFeed } = host;
      const limit = input.limit ?? PAGE_SIZE;
      const oldestCursor = cursorOf(store.oldestKeptVersion() - 1);
      const place =
        input.after === undefined
          ? { sequence: Number(oldestCursor) }
          : changeFeed.locate(input.after);
      // The schema has already refused anything that is not a cursor, so this is a dropped place.
      if (place === 'gap' || place === 'invalid') {
        return { type: 'reload' as const, cursor: oldestCursor };
      }
      const rows = store.changesAfter(place.sequence, limit + 1);
      const changes = rows.slice(0, limit);
      return {
        type: 'changes' as const,
        changes,
        cursor: cursorOf(changes.at(-1)?.version ?? place.sequence),
        more: rows.length > limit,
      };
    }),

    defineOperation({
      ...described(changesSubscribe),
      kind: 'subscription',
      inputSchema: changesSubscribe.input,
      outputSchema: changesSubscribe.output,
      eventSchema: changesSubscribe.event,
      invoke: async ({
        input,
        host,
        signal,
      }: OperationContext<z.output<typeof changesSubscribe.input>, PersonHost>) => {
        // No place given means "from now": a new follower has just read everything it needs.
        const fromCursor = input.fromCursor ?? cursorOf(host.store.version());
        const stop = new AbortController();
        const subscriptionId = crypto.randomUUID();
        // The feed says when the replay is over, so a follower knows it has caught up.
        const iterable = createReplayAwareClosableIterable(
          (onReplayComplete) =>
            host.changeFeed.feed.subscribe({
              fromCursor,
              signal: signal === undefined ? stop.signal : AbortSignal.any([signal, stop.signal]),
              onReplayComplete,
            }),
          { close: () => stop.abort() },
        );
        return {
          subscriptionId,
          envelope: { subscriptionId, cursor: fromCursor },
          iterable,
          close: () => iterable.close(),
        };
      },
    }),
  ];
}
