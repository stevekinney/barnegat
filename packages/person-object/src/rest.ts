/**
 * Serves the catalog over REST.
 *
 * Each unary entry names its own route. A request is turned into the entry's input and handed to
 * the same pipeline every other transport uses, so REST adds no rules of its own: it only moves
 * fields between a URL, a body and an operation.
 *
 * @module rest
 */

import type { OperationFault, OperationHandlerMount } from '@lostgradient/backchannel';
import {
  restFaultResponse,
  unaryEntries,
  type RestRoute,
  type UnaryEntry,
} from '@barnegat/protocol';

/** The largest JSON body a REST request may carry. A capture's words fit several times over. */
export const REST_MAXIMUM_BODY_BYTES = 64 * 1024;

const NO_STORE = { 'cache-control': 'no-store' } as const;

function invalid(path: string, message: string): OperationFault {
  return {
    code: 'InvalidParams',
    message,
    data: { issues: [{ path: [path], message, code: 'custom' }] },
  };
}

/** The path parameters when `pathname` fits `pattern`, or `undefined` when it does not. */
export function matchPath(pattern: string, pathname: string): Record<string, string> | undefined {
  const expected = pattern.split('/');
  const actual = pathname.split('/');
  if (expected.length !== actual.length) return undefined;
  const parameters: Record<string, string> = {};
  for (const [index, segment] of expected.entries()) {
    const value = actual[index] ?? '';
    if (!segment.startsWith(':')) {
      if (segment !== value) return undefined;
      continue;
    }
    if (value.length === 0) return undefined;
    try {
      parameters[segment.slice(1)] = decodeURIComponent(value);
    } catch {
      return undefined;
    }
  }
  return parameters;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

type Read<Value> = { ok: true; value: Value } | { ok: false; fault: OperationFault };

const refuse = (fault: OperationFault): Read<never> => ({ ok: false, fault });

async function readJsonBody(request: Request): Promise<Read<Record<string, unknown>>> {
  const contentType = request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
  if (contentType !== 'application/json') {
    return refuse(invalid('body', 'Send the body as application/json'));
  }
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > REST_MAXIMUM_BODY_BYTES) {
    return refuse({
      code: 'PayloadTooLarge',
      message: 'The body is too large',
      data: { maxBytes: REST_MAXIMUM_BODY_BYTES },
    });
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return refuse(invalid('body', 'The body is not JSON'));
  }
  if (!isRecord(parsed)) return refuse(invalid('body', 'The body is a JSON object'));
  return { ok: true, value: parsed };
}

/**
 * The operation input a REST request carries, or the fault that says why it carries none. A field
 * the route does not know is kept, so the operation's own schema refuses it by name.
 */
export async function restInput(
  route: RestRoute,
  request: Request,
  pathParameters: Record<string, string>,
): Promise<Read<Record<string, unknown>>> {
  const sources = Object.entries(route.sources);
  const takesBody = sources.some(([, source]) => source.in === 'body');
  const input: Record<string, unknown> = Object.create(null);

  if (takesBody) {
    const body = await readJsonBody(request);
    if (!body.ok) return body;
    Object.assign(input, body.value);
  }

  for (const [key, values] of groupQuery(new URL(request.url).searchParams)) {
    if (Object.hasOwn(input, key)) return refuse(invalid(key, `Send ${key} once`));
    const source = sources.find(
      ([, candidate]) => candidate.in === 'query' && candidate.name === key,
    );
    const [first] = values;
    if (values.length !== 1 || first === undefined) {
      return refuse(invalid(key, `Send ${key} once`));
    }
    const integer = source?.[1].in === 'query' && source[1].type === 'integer';
    input[source?.[0] ?? key] = integer && /^-?\d{1,15}$/.test(first) ? Number(first) : first;
  }

  for (const [field, source] of sources) {
    if (source.in !== 'path') continue;
    // A path names the record. A body that names another one is a mistake, not a preference.
    if (Object.hasOwn(input, field)) {
      return refuse(invalid(field, `${field} belongs in the path`));
    }
    input[field] = pathParameters[source.name];
  }
  return { ok: true, value: input };
}

function groupQuery(parameters: Iterable<[string, string]>): Map<string, string[]> {
  const grouped = new Map<string, string[]>();
  for (const [key, value] of parameters) grouped.set(key, [...(grouped.get(key) ?? []), value]);
  return grouped;
}

/** The first path segments every route under a mount shares, such as `/v1/inbox`. */
function mountPrefix(route: RestRoute): string {
  return route.path.split('/').slice(0, 3).join('/');
}

/** Whether a REST mount answers `pathname`, in which case the answer is already in REST shape. */
export function isRestPath(
  pathname: string,
  entries: readonly UnaryEntry[] = unaryEntries(),
): boolean {
  return entries.some((entry) => {
    const prefix = mountPrefix(entry.rest);
    return pathname === prefix || pathname.startsWith(`${prefix}/`);
  });
}

/**
 * One mount for each group of routes. Backchannel checks the caller before a mount runs, and
 * `context.dispatch` runs the operation through its access check, schema and fault rules.
 */
export function restMounts(
  entries: readonly UnaryEntry[] = unaryEntries(),
): OperationHandlerMount[] {
  const prefixes = [...new Set(entries.map((entry) => mountPrefix(entry.rest)))];
  return prefixes.map((pathPrefix) => ({
    pathPrefix,
    async fetch(request, context) {
      const { pathname } = new URL(request.url);
      const here = entries
        .map((entry) => ({ entry, parameters: matchPath(entry.rest.path, pathname) }))
        .filter((candidate) => candidate.parameters !== undefined);
      if (here.length === 0) {
        return restFaultResponse({
          code: 'NotFound',
          message: 'No such route',
          data: { resource: 'route' },
        });
      }
      const match = here.find((candidate) => candidate.entry.rest.method === request.method);
      if (!match?.parameters) {
        return Response.json(
          { error: 'method_not_allowed' },
          {
            status: 405,
            headers: {
              ...NO_STORE,
              allow: here.map((candidate) => candidate.entry.rest.method).join(', '),
            },
          },
        );
      }
      const input = await restInput(match.entry.rest, request, match.parameters);
      if (!input.ok) return restFaultResponse(input.fault);
      const result = await context.dispatch(match.entry.name, input.value, {
        transport: 'http-rest',
        signal: request.signal,
      });
      if (!result.ok) return restFaultResponse(result.fault);
      return Response.json(result.value, { status: 200, headers: NO_STORE });
    },
  }));
}
