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
  staleRevisionFault,
  type FaultPolicy,
  type OperationContext,
  type OperationFault,
  type OperationHandlerOptions,
  type OperationInterceptor,
  type Principal,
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
import { isFault } from './failure-log.ts';
import {
  CaptureConflictError,
  CaptureNotFoundError,
  CaptureStaleError,
  CaptureStateError,
  type Store,
} from './store.ts';

/** An operation that failed, for whoever keeps the log: who called it, and what was thrown. */
export type OperationFailure = {
  readonly principal: Principal;
  readonly operation: string;
  readonly transport: string;
  readonly error: unknown;
};

export type ReportFailure = (failure: OperationFailure) => void;

/** What an operation reaches inside the object. */
export type PersonHost = {
  readonly store: Store;
  readonly changeFeed: ChangeFeed;
  /** Tell everyone following live about a write that has committed. */
  readonly publish: (change: Change | undefined) => void;
  /** Write down a failure that happens after an operation has answered, as a feed's can. */
  readonly reportFailure: ReportFailure;
};

/**
 * Wraps every operation so that what one throws is written down before Backchannel turns it into
 * "internal error", which is all a caller is told. A fault is an answer, not a failure, so it
 * passes through unreported.
 */
export function reportingFailures(report: ReportFailure): OperationInterceptor {
  return async ({ principal, name, transport }, next) => {
    try {
      return await next();
    } catch (error) {
      if (!isFault(error)) report({ principal, operation: name, transport, error });
      throw error;
    }
  };
}

/**
 * Anything an operation throws that is not a fault is an internal failure. Without this,
 * Backchannel reads the error's words and answers "not found", "conflict" or "timeout" when it
 * sees those words in them, so a storage failure could be told to a caller as a refusal.
 */
export const faultPolicy: FaultPolicy = {
  classifyError: () => ({ code: 'EngineFailure', message: 'internal error', data: {} }),
};

/** `source`, with a failure partway through it handed to `failed` before it is thrown on. */
async function* watched<Event>(
  source: AsyncIterable<Event>,
  failed: (error: unknown) => void,
): AsyncGenerator<Event> {
  try {
    yield* source;
  } catch (error) {
    failed(error);
    throw error;
  }
}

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

/** What a caller is told when the store refuses a write, or `undefined` when it failed instead. */
function refusalOf(error: unknown): OperationFault | undefined {
  if (error instanceof CaptureConflictError) {
    return {
      code: 'Conflict',
      message: 'A different capture already has this id',
      data: { reason: 'id-in-use' },
    };
  }
  if (error instanceof CaptureNotFoundError) return notFound('capture', error.id);
  if (error instanceof CaptureStaleError) {
    return staleRevisionFault('The capture has changed since it was read', {
      expectedRevision: error.readVersion,
      currentRevision: error.currentVersion,
    });
  }
  if (error instanceof CaptureStateError) {
    return {
      code: 'Conflict',
      message: `This capture is ${error.state}`,
      data: { reason: `capture-${error.state}` },
    };
  }
  return undefined;
}

/** Run a write, tell the followers about it, and turn the store's refusals into faults. */
function written<Result extends { readonly change: Change | undefined }>(
  host: PersonHost,
  write: () => Result,
): Result {
  let result: Result;
  try {
    result = write();
  } catch (error) {
    throw refusalOf(error) ?? error;
  }
  host.publish(result.change);
  return result;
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
      const { item, version } = written(host, () => host.store.capture(input));
      return { item, version };
    }),

    unary(catalog['inbox.split'], async ({ input, host }) => {
      const { items, version } = written(host, () => host.store.split(input));
      return { items, version };
    }),

    unary(catalog['inbox.complete'], async ({ input, host }) => ({
      item: written(host, () => host.store.recordCaptureEvent('checked-off', input)).item,
    })),

    unary(catalog['inbox.reopen'], async ({ input, host }) => ({
      item: written(host, () => host.store.recordCaptureEvent('undone', input)).item,
    })),

    unary(catalog['inbox.restore'], async ({ input, host }) => ({
      item: written(host, () => host.store.recordCaptureEvent('restored', input)).item,
    })),

    unary(catalog['inbox.get'], async ({ input, host, principal }) => {
      const item = host.store.getCapture(input.id);
      // Closed records are a scope of their own, so without it one is as good as absent.
      const visible =
        item?.state === 'unprocessed' ||
        ('hasScope' in principal && principal.hasScope('lists:closed'));
      if (!item || !visible) throw notFound('capture', input.id);
      return { item };
    }),

    unary(catalog['inbox.list'], async ({ input, host }) => host.store.listInbox(input)),

    unary(catalog['inbox.count'], async ({ host }) => host.store.countInbox()),

    unary(catalog['done.list'], async ({ input, host }) => host.store.listDone(input)),

    unary(catalog['history.list'], async ({ input, host }) => host.store.listHistory(input)),

    unary(catalog['settings.get'], async ({ host }) => host.store.settings()),

    unary(catalog['settings.update'], async ({ input, host }) => {
      const { settings, version } = written(host, () => host.store.updateSettings(input));
      return { settings, version };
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
        principal,
        transport,
      }: OperationContext<z.output<typeof changesSubscribe.input>, PersonHost>) => {
        // No place given means "from now": a new follower has just read everything it needs.
        const fromCursor = input.fromCursor ?? cursorOf(host.store.version());
        const stop = new AbortController();
        const ended = signal === undefined ? stop.signal : AbortSignal.any([signal, stop.signal]);
        const subscriptionId = crypto.randomUUID();
        // The feed says when the replay is over, so a follower knows it has caught up. By then the
        // response has started, so a failure in it can only be written down, not answered.
        const iterable = createReplayAwareClosableIterable(
          (onReplayComplete) =>
            watched(
              host.changeFeed.feed.subscribe({ fromCursor, signal: ended, onReplayComplete }),
              (error) => {
                // A follower that left is not a failure, and neither is a fault.
                if (ended.aborted || isFault(error)) return;
                host.reportFailure({
                  principal,
                  operation: changesSubscribe.name,
                  transport,
                  error,
                });
              },
            ),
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
