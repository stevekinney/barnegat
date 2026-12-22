// One structured line for each request, so the operator can find a request by its id, see every
// failure, and see what was slow. Workers Logs keeps what the Worker writes to its console.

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
}

export function requestLogLine(entry: RequestLogEntry): {
  level: 'info' | 'warn' | 'error';
  line: string;
} {
  const slow = entry.durationMilliseconds >= SLOW_REQUEST_MILLISECONDS;
  const level = entry.status >= 500 ? 'error' : slow ? 'warn' : 'info';
  return { level, line: JSON.stringify({ message: 'request', level, slow, ...entry }) };
}

export function logRequest(entry: RequestLogEntry): void {
  const { level, line } = requestLogLine(entry);
  console[level](line);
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
