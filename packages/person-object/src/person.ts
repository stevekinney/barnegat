/**
 * One person's records, as a Durable Object.
 *
 * The object holds the person's tables and serves the operation catalog over them. It never decides
 * who is calling: the person router verifies the session and hands over the caller, and the object
 * checks only that the caller is the person it belongs to.
 *
 * @module person
 */

import { DurableObject } from 'cloudflare:workers';
import { checkOwnership } from '@barnegat/domain';
import {
  REST_FAULTS,
  SERVER_FAULT_HEADER,
  apiAddress,
  isScope,
  restErrorForStatus,
  restFaultResponse,
  unaryEntries,
  type Change,
} from '@barnegat/protocol';
import {
  createOperationHandler,
  type AuthenticatedPrincipal,
  type OperationHandler,
  type OperationHandlerMount,
} from '@lostgradient/backchannel';
import { z } from 'zod';
import { MIGRATIONS } from '../migrations/index.ts';
import { createChangeFeed, type ChangeFeed } from './change-feed.ts';
import { resolveEnvironment } from './environment-configuration.ts';
import { logFailure } from './failure-log.ts';
import { migrate, type Migration } from './migrations.ts';
import { openApiPaths } from './open-api.ts';
import {
  bindOperations,
  faultPolicy,
  reportingFailures,
  scopeVocabulary,
  type OperationFailure,
  type PersonHost,
} from './operations.ts';
import { isRestPath, restMounts } from './rest.ts';
import { createStore, type Store } from './store.ts';

/** Who the person router verified a request as. */
export type PersonCaller = {
  /** The person in the verified session or token. Never read from the request itself. */
  readonly personId: string;
  /** What the credential may do. Names the catalog does not know are dropped. */
  readonly scopes: readonly string[];
  readonly method: 'browser-session' | 'connector-token';
  /** The id the Worker gave the request, so the object's log lines can be joined to it. */
  readonly requestId: string;
};

/** Where an object records the person it belongs to. */
const OWNER_KEY = 'person-id';

/** The request id a failure is written down with when it cannot be tied to a request. */
const UNKNOWN_REQUEST = 'unknown';

const DOCUMENT_TITLE = 'Barnegat';
const DOCUMENT_VERSION = '1';

/** JSON-RPC carries faults in its own envelope, so its responses are left as Backchannel wrote them. */
const JSON_RPC_PATH = '/jsonrpc';

/** One request being served: who it is for, and how many failures in it have been written down. */
type Serving = { readonly caller: PersonCaller; reported: number };

/** A JSON-RPC reply that carries a fault, as Backchannel writes one. */
const faultReply = z.object({
  error: z.object({
    message: z.string(),
    data: z.object({ weftCode: z.string(), httpStatus: z.number() }),
  }),
});

/** Every fault of the server's own in a JSON-RPC answer, which is one reply or a batch of them. */
function serverFaultsIn(body: string): Array<{ code: string; message: string }> {
  // Backchannel writes a fault's status this way. Only an answer that could hold one is parsed.
  if (!body.includes('"httpStatus":5')) return [];
  let answer: unknown;
  try {
    answer = JSON.parse(body);
  } catch {
    return [];
  }
  return (Array.isArray(answer) ? answer : [answer]).flatMap((reply) => {
    const fault = faultReply.safeParse(reply);
    if (!fault.success || fault.data.error.data.httpStatus < 500) return [];
    return [{ code: fault.data.error.data.weftCode, message: fault.data.error.message }];
  });
}

/** What is read from one of Backchannel's own refusals: which fields failed, when it says. */
const backchannelRefusal = z.object({
  data: z
    .object({
      issues: z
        .array(z.object({ path: z.array(z.union([z.string(), z.number()])), message: z.string() }))
        .optional(),
    })
    .optional(),
});

const documentSchema = z.record(z.string(), z.unknown());
const pathsSchema = z.record(z.string(), z.unknown()).optional();

/**
 * A refusal in the shape every other REST answer has. Backchannel answers some requests itself,
 * before an operation runs: an unknown route, or a subscription the caller may not open. Those
 * carry its own error body, so they are rewritten here.
 */
async function inBarnegatShape(response: Response): Promise<Response> {
  if (response.ok) return response;
  const body = backchannelRefusal.safeParse(await response.json().catch(() => undefined));
  const issues = body.success ? body.data.data?.issues : undefined;
  return json(
    {
      error: restErrorForStatus(response.status),
      ...(issues === undefined
        ? {}
        : { issues: issues.map(({ path, message }) => ({ path: path.join('.'), message })) }),
    },
    response.status,
    response.headers,
  );
}

function json(body: unknown, status = 200, from?: Headers): Response {
  const allow = from?.get('allow');
  if (allow) {
    return Response.json(body, { status, headers: { 'cache-control': 'no-store', allow } });
  }
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
}

export class Person extends DurableObject<Record<string, unknown>> {
  readonly #store: Store;
  readonly #changeFeed: ChangeFeed;
  readonly #handler: OperationHandler;
  /** The request being served, found by the request itself and by the principal made for it. */
  readonly #serving = new WeakMap<object, Serving>();
  readonly #publicOrigin: string;

  constructor(state: DurableObjectState, bindings: Record<string, unknown>) {
    super(state, bindings);
    this.#publicOrigin = resolveEnvironment(bindings).publicOrigin;
    // The first wake after a deploy brings the schema up to date before any request reads it.
    migrate(state.storage, this.migrations());
    this.#store = createStore(state.storage);
    this.#changeFeed = createChangeFeed(this.#store);
    const host: PersonHost = {
      store: this.#store,
      changeFeed: this.#changeFeed,
      publish: (change: Change | undefined) => {
        if (change) this.#changeFeed.publish(change);
      },
      reportFailure: (failure) => {
        this.#report(failure);
      },
    };
    this.#handler = createOperationHandler<PersonHost>({
      operations: bindOperations(),
      host,
      interceptors: [reportingFailures(host.reportFailure)],
      faultPolicy,
      scopeVocabulary,
      mounts: this.mounts(host),
      // Nothing here is public: the router has already verified whoever reaches this object.
      publicPaths: [],
      discoveryInfo: { title: DOCUMENT_TITLE, version: DOCUMENT_VERSION },
      authenticate: async (request) => {
        const serving = this.#serving.get(request);
        if (!serving) return json({ error: REST_FAULTS.Unauthorized.error }, 401);
        const { caller } = serving;
        const scopes = new Set<string>(caller.scopes.filter(isScope));
        const principal: AuthenticatedPrincipal = {
          method: caller.method,
          scopes,
          claims: undefined,
          subject: caller.personId,
          hasScope: (scope) => scopes.has(scope),
        };
        // Backchannel hands this same principal to every operation the request runs, so a
        // failure in one can be written down with the request it happened in.
        this.#serving.set(principal, serving);
        return { method: caller.method, principal };
      },
    });
  }

  /** The migrations this object runs. A test replaces them to stand in for a later deploy. */
  protected migrations(): readonly Migration[] {
    return MIGRATIONS;
  }

  /** What answers beside the catalog's own routes. The development Worker's object adds to it. */
  protected mounts(_host: PersonHost): OperationHandlerMount[] {
    return restMounts();
  }

  /**
   * Answer one API request for `caller`. The path is relative to the API's root, so `/jsonrpc`
   * here is `/api/jsonrpc` outside.
   */
  async serve(request: Request, caller: PersonCaller): Promise<Response> {
    if (this.#claim(caller.personId) !== 'owned') {
      return restFaultResponse({
        code: 'NotFound',
        message: 'Not found',
        data: { resource: 'person' },
      });
    }
    const serving: Serving = { caller, reported: 0 };
    const { pathname } = new URL(request.url);
    try {
      this.#serving.set(request, serving);
      const answer = await this.#answer(request, pathname, serving);
      // A failure that nothing threw, such as an answer its operation may not give, has no cause
      // to write down. It is still written down, so no failed request goes unseen.
      if (answer.status >= 500 && serving.reported === 0) {
        logFailure({ requestId: caller.requestId, path: pathname, status: answer.status });
      }
      return answer;
    } catch (error) {
      logFailure({ requestId: caller.requestId, path: pathname, error });
      return json({ error: REST_FAULTS.EngineFailure.error }, 500);
    }
  }

  async #answer(request: Request, pathname: string, serving: Serving): Promise<Response> {
    if (pathname === '/openapi.json' || pathname === '/openrpc.json') {
      return this.#document(request, pathname);
    }
    const response = await this.#handler(request);
    if (pathname === JSON_RPC_PATH) return this.#checkedForFaults(response, serving);
    // The REST routes already answer in their own shape.
    return isRestPath(pathname) ? response : inBarnegatShape(response);
  }

  /** Write down an operation's failure with the request it happened in. */
  #report({ principal, operation, transport, error }: OperationFailure): void {
    const serving = this.#serving.get(principal);
    if (serving) serving.reported += 1;
    logFailure({
      requestId: serving?.caller.requestId ?? UNKNOWN_REQUEST,
      operation,
      transport,
      error,
    });
  }

  /**
   * A JSON-RPC answer, marked when it carries a fault of the server's own. The answer is a 200
   * either way, so the Worker cannot tell from the status that the request failed: the header
   * tells it, and the Worker takes the header off again.
   */
  async #checkedForFaults(response: Response, serving: Serving): Promise<Response> {
    if (response.body === null) return response;
    const body = await response.text();
    const faults = serverFaultsIn(body);
    const headers = new Headers(response.headers);
    const [first] = faults;
    if (first !== undefined) {
      headers.set(SERVER_FAULT_HEADER, first.code);
      if (faults.length > serving.reported) {
        serving.reported += 1;
        logFailure({
          requestId: serving.caller.requestId,
          path: JSON_RPC_PATH,
          status: response.status,
          fault: first.code,
          detail: first.message,
        });
      }
    }
    return new Response(body, { status: response.status, headers });
  }

  /**
   * Whether this object is `personId`'s. An object belongs to the first person it serves and to
   * nobody else afterwards, so a router that picked the wrong object is told "not found".
   */
  #claim(personId: string): 'owned' | 'not-found' {
    const { kv } = this.ctx.storage;
    const owner = kv.get<string>(OWNER_KEY);
    if (owner === undefined) {
      if (personId.length === 0) return 'not-found';
      kv.put(OWNER_KEY, personId);
      return 'owned';
    }
    return checkOwnership(owner, personId);
  }

  /**
   * Backchannel's own document, with what Barnegat adds: the address every link starts from, and
   * in the OpenAPI document the REST routes this object mounts.
   */
  async #document(request: Request, pathname: string): Promise<Response> {
    const response = await this.#handler(request);
    if (!response.ok) return response;
    const document = documentSchema.parse(await response.json());
    document['servers'] = [{ url: apiAddress(this.#publicOrigin), name: DOCUMENT_TITLE }];
    if (pathname === '/openapi.json') {
      document['paths'] = {
        ...pathsSchema.parse(document['paths']),
        ...openApiPaths(unaryEntries()),
      };
    }
    return json(document);
  }
}
