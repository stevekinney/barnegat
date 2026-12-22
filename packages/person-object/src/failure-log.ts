/**
 * What a person's object writes when something inside it fails.
 *
 * A caller is told only "internal error", so the cause has to be written down here, with the id
 * the Worker gave the request: the operator finds the request's line by that id, and this line
 * beside it. A line never holds what an operation was given, because that is what a person typed.
 *
 * @module failure-log
 */

import { isFaultCode, type OperationFault } from '@lostgradient/backchannel';

/** One failure, as much of it as the place that saw it knows. */
export type Failure = {
  /** The id the Worker gave the request this happened in. */
  readonly requestId: string;
  /** The operation that failed, when one had started. */
  readonly operation?: string;
  /** The transport the operation was called over. */
  readonly transport?: string;
  /** The path asked for, when no operation says more. */
  readonly path?: string;
  /** The HTTP status the caller was given. */
  readonly status?: number;
  /** The fault the caller was given, when the status does not say there was one. */
  readonly fault?: string;
  /** What the fault says, which is all that is known when nothing was thrown. */
  readonly detail?: string;
  /** What was thrown. */
  readonly error?: unknown;
};

/**
 * Whether `value` is a fault: an answer an operation gives on purpose, such as "not found". A
 * fault is thrown, as a failure is, so this is what tells the two apart.
 */
export function isFault(value: unknown): value is OperationFault {
  if (typeof value !== 'object' || value === null) return false;
  if (!('code' in value) || !('message' in value) || !('data' in value)) return false;
  const { code, message, data } = value;
  return (
    typeof code === 'string' &&
    isFaultCode(code) &&
    typeof message === 'string' &&
    typeof data === 'object' &&
    data !== null &&
    !Array.isArray(data)
  );
}

function described(error: unknown): { name?: string; message: string; stack?: string } {
  if (!(error instanceof Error)) return { message: String(error) };
  return {
    name: error.name,
    message: error.message,
    ...(error.stack === undefined ? {} : { stack: error.stack }),
  };
}

/** The line written for `failure`: one JSON object, at the level the operator filters on. */
export function failureLine({ error, ...known }: Failure): string {
  return JSON.stringify({
    message: 'person object failed',
    level: 'error',
    ...known,
    ...(error === undefined ? {} : { error: described(error) }),
  });
}

export function logFailure(failure: Failure): void {
  console.error(failureLine(failure));
}
