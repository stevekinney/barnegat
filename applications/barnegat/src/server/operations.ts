// How server-side page code calls an operation: the same catalog entry, over the same JSON-RPC
// transport as every other client, through the person router. A load or an action has no other
// way to a person's records.
import { CatalogClientError, httpJsonRpcTransport } from '@lostgradient/backchannel/client';
import { z } from 'zod';

import type { PersonRouter } from '../person-router.ts';
import { logFailure } from './request-log.ts';
import type { Session } from './session.ts';

/** The parts of a catalog entry a call needs. */
interface CallableEntry<Input, Output> {
  readonly name: string;
  readonly kind: 'unary';
  readonly input: z.ZodType<unknown, Input>;
  readonly output: z.ZodType<Output>;
}

export interface ServerOperations {
  /** Calls `entry` as the session's person, and reads the answer through the entry's schema. */
  call<Input, Output>(entry: CallableEntry<Input, Output>, input: Input): Promise<Output>;
  /**
   * Calls `entry` for something a page can do without. A failure is logged and answered with
   * nothing.
   */
  callIfPossible<Input, Output>(
    entry: CallableEntry<Input, Output>,
    input: Input,
  ): Promise<Output | undefined>;
  /** Writes down a failed call that the page answers for itself. */
  reportFailure(entry: Pick<CallableEntry<unknown, unknown>, 'name'>, failure: unknown): void;
  /**
   * The fault a call answered with, when `error` is one. It is asked of the object that made the
   * call: route code is built apart from the Worker entry, so the two have their own copy of
   * every class, and an `instanceof` in a route would never match.
   */
  faultOf(error: unknown): string | undefined;
}

/** Never fetched: the router carries the request to the person's object by RPC. */
const PERSON_OBJECT_ADDRESS = 'https://person.invalid';

export function operationsFor(
  router: PersonRouter,
  session: Session,
  requestId: string,
): ServerOperations {
  const transport = httpJsonRpcTransport({
    baseUrl: PERSON_OBJECT_ADDRESS,
    requestId,
    fetch: (input, init) => router(session, new Request(input, init), requestId),
  });
  async function call<Input, Output>(
    entry: CallableEntry<Input, Output>,
    input: Input,
  ): Promise<Output> {
    return entry.output.parse(await transport(entry.name, input));
  }
  function reportFailure(entry: Pick<CallableEntry<unknown, unknown>, 'name'>, failure: unknown) {
    logFailure(requestId, entry.name, failure);
  }
  return {
    call,
    reportFailure,
    async callIfPossible(entry, input) {
      try {
        return await call(entry, input);
      } catch (failure) {
        reportFailure(entry, failure);
        return undefined;
      }
    },
    faultOf(error) {
      if (!(error instanceof CatalogClientError)) return undefined;
      const data = faultData.safeParse(error.data);
      return data.success ? data.data.weftCode : undefined;
    },
  };
}

const faultData = z.object({ weftCode: z.string() });
