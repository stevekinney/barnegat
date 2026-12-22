/**
 * How a fault looks over REST. A fault is the same wherever it is raised; this is only its HTTP
 * dress, and it says no more than the caller needs.
 *
 * @module faults
 */

import type { FaultCode, OperationFault } from '@lostgradient/backchannel';

/** The HTTP status and the `error` word for each fault an operation can answer with. */
export const REST_FAULTS = {
  Unauthorized: { status: 401, error: 'unauthorized' },
  Forbidden: { status: 403, error: 'insufficient_scope' },
  NotFound: { status: 404, error: 'not_found' },
  Conflict: { status: 409, error: 'conflict' },
  Unprocessable: { status: 422, error: 'unprocessable' },
  Timeout: { status: 504, error: 'timeout' },
  PayloadTooLarge: { status: 413, error: 'payload_too_large' },
  NotImplemented: { status: 501, error: 'not_implemented' },
  UnsupportedTransport: { status: 400, error: 'unsupported_transport' },
  SubscriptionOverflow: { status: 409, error: 'subscription_overflow' },
  InvalidParams: { status: 400, error: 'invalid_params' },
  MethodNotFound: { status: 404, error: 'not_found' },
  StaleRevision: { status: 409, error: 'stale_revision' },
  RateLimited: { status: 429, error: 'rate_limited' },
  Unavailable: { status: 503, error: 'unavailable' },
  UnsupportedCapability: { status: 400, error: 'unsupported_capability' },
  EngineFailure: { status: 500, error: 'internal_error' },
} as const satisfies Record<FaultCode, { status: number; error: string }>;

/**
 * A header a person's object puts on an answer whose status hides a server fault, as JSON-RPC's
 * 200 does. It names the fault for the Worker's request log, and the Worker takes it off before
 * the answer leaves, so no client ever sees it.
 */
export const SERVER_FAULT_HEADER = 'x-barnegat-server-fault';

export type RestFaultBody = {
  readonly error: string;
  readonly issues?: ReadonlyArray<{ readonly path: string; readonly message: string }>;
  readonly reason?: string;
};

/**
 * The body a REST caller gets for `fault`. A missing record says only that, so the answer is the
 * same whether the id is unused or belongs to someone else. Invalid input names each bad field,
 * and a conflict says why, because the caller has to act on both.
 */
export function restFaultBody(fault: OperationFault): RestFaultBody {
  const { error } = REST_FAULTS[fault.code];
  if (fault.code === 'InvalidParams') {
    return {
      error,
      issues: fault.data.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    };
  }
  if (fault.code === 'Conflict') return { error, reason: fault.data.reason };
  return { error };
}

export function restFaultResponse(fault: OperationFault): Response {
  return Response.json(restFaultBody(fault), {
    status: REST_FAULTS[fault.code].status,
    headers: { 'cache-control': 'no-store' },
  });
}

const ERROR_BY_STATUS: Readonly<Record<number, string>> = {
  400: REST_FAULTS.InvalidParams.error,
  401: REST_FAULTS.Unauthorized.error,
  403: REST_FAULTS.Forbidden.error,
  404: REST_FAULTS.NotFound.error,
  405: 'method_not_allowed',
  406: 'not_acceptable',
  409: REST_FAULTS.Conflict.error,
  413: REST_FAULTS.PayloadTooLarge.error,
  422: REST_FAULTS.Unprocessable.error,
  429: REST_FAULTS.RateLimited.error,
  503: REST_FAULTS.Unavailable.error,
  504: REST_FAULTS.Timeout.error,
};

/**
 * The `error` word for a refusal known only by its HTTP status, for a route that answers before
 * any operation runs. A status with no word of its own is a client mistake or a server failure.
 */
export function restErrorForStatus(status: number): string {
  return (
    ERROR_BY_STATUS[status] ?? (status >= 500 ? REST_FAULTS.EngineFailure.error : 'bad_request')
  );
}
