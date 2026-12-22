// One structured line for each request, so the operator can find a request by its id, see every
// failure, and see what was slow. Workers Logs keeps what the Worker writes to its console.
import { SERVER_FAULT_HEADER } from '@barnegat/protocol';

/** The header that carries a request's id to the page code and back to the client. */
export const REQUEST_ID_HEADER = 'x-request-id';

/** A request slower than this is worth the operator's attention. */
export const SLOW_REQUEST_MILLISECONDS = 1000;

export interface RequestLogEntry {
  readonly requestId: string;
  readonly method: string;
  /** The path alone: a query string can carry what a person typed. */
  readonly path: string;
  readonly status: number;
  readonly durationMilliseconds: number;
  /**
   * The server fault the answer carries when its status does not show one: JSON-RPC answers 200
   * whatever happened. The person's object names it, and writes the cause down under this id.
   */
  readonly fault?: string;
}

export function requestLogLine(entry: RequestLogEntry): {
  level: 'info' | 'warn' | 'error';
  line: string;
} {
  const slow = entry.durationMilliseconds >= SLOW_REQUEST_MILLISECONDS;
  const failed = entry.status >= 500 || entry.fault !== undefined;
  const level = failed ? 'error' : slow ? 'warn' : 'info';
  return { level, line: JSON.stringify({ message: 'request', level, slow, ...entry }) };
}

function logRequest(entry: RequestLogEntry): void {
  const { level, line } = requestLogLine(entry);
  console[level](line);
}

/**
 * The answer to send for a request, with the request's id on it, and its line written. A person's
 * object marks an answer that carries a server fault inside a 200; the mark is read for the line
 * and taken off, so it never leaves the Worker.
 */
export function answerLogged(
  response: Response,
  request: Omit<RequestLogEntry, 'status' | 'fault'>,
): Response {
  // A response from a binding or a stub has headers that can't be changed.
  const answered = new Response(response.body, response);
  const fault = answered.headers.get(SERVER_FAULT_HEADER);
  answered.headers.delete(SERVER_FAULT_HEADER);
  answered.headers.set(REQUEST_ID_HEADER, request.requestId);
  logRequest({ ...request, status: answered.status, ...(fault === null ? {} : { fault }) });
  return answered;
}

/** A failure nobody handled, with the request it happened in. */
export function logFailure(requestId: string, where: string, error: unknown): void {
  console.error(
    JSON.stringify({
      message: 'request failed',
      level: 'error',
      requestId,
      where,
      error:
        error instanceof Error
          ? { name: error.name, message: error.message, stack: error.stack }
          : { message: String(error) },
    }),
  );
}
