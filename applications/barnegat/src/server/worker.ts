// The Worker's request handler. Every request takes the same path: it gets an id, it must have
// been sent to an address this Worker answers at, a write must come from a page of ours, and then
// it is the health check, a call on the operation catalog, or a page. A person's records are
// reached only through the person router, with the person a verified session names.
import { API_PATH } from '@barnegat/protocol';
import {
  createApplication,
  error,
  fetchAssetSource,
  type ServerHooks,
} from '@lostgradient/velveteen/server';

import { resolveEnvironment, type WorkerBindings } from '../environment-configuration.ts';
import { createPersonRouter } from '../person-router.ts';
import { isRecognizedHost, isSameOriginWrite, isWrite } from './guards.ts';
import { operationsFor, type ServerOperations } from './operations.ts';
import { REQUEST_ID_HEADER, logFailure, logRequest } from './request-log.ts';
import type { Session, SessionContext, SessionProvider, SignInLink } from './session.ts';

type ApplicationOptions = Parameters<typeof createApplication>[0];

export interface WorkerOptions {
  /** The two modules Velveteen generates beside the Worker entry. */
  readonly manifest: ApplicationOptions['generation']['manifest'];
  readonly registry: NonNullable<ApplicationOptions['registry']>;
  /** How people sign in. Without one, every request is signed out. */
  readonly session?: SessionProvider;
}

declare global {
  /** What a load or an action finds on `locals`. */
  interface VelveteenLocals {
    /** The verified person, when the request has one. */
    session?: Session;
    /** The operation catalog, called as that person. */
    operations?: ServerOperations;
    /** Where a signed-out person can sign in, if anywhere. */
    signIn?: SignInLink;
    /** Where a signed-in person signs out. */
    signOutPath?: string;
  }
}

export const HEALTH_PATH = '/health';

/** The page routes a signed-out person may see. Every other route needs a session. */
const PUBLIC_ROUTES = new Set(['/']);

function json(status: number, body: Record<string, unknown>, headers?: HeadersInit): Response {
  const response = Response.json(body, { status, headers });
  response.headers.set('cache-control', 'no-store');
  return response;
}

function isApiPath(pathname: string): boolean {
  return pathname === API_PATH || pathname.startsWith(`${API_PATH}/`);
}

export function createWorker(options: WorkerOptions): ExportedHandler<WorkerBindings> {
  let application: ReturnType<typeof createApplication> | undefined;

  /** The Velveteen application. A binding record lives as long as its isolate, as this does. */
  function pages(bindings: WorkerBindings): ReturnType<typeof createApplication> {
    const context: SessionContext = { bindings, settings: resolveEnvironment(bindings) };
    const router = createPersonRouter(bindings.PEOPLE);
    const hooks: ServerHooks = {
      async handle({ event, resolve }) {
        const session = await options.session?.verify(event.request, context);
        if (session === undefined) {
          const signIn = options.session?.signIn(event.request, context);
          if (signIn !== undefined) event.locals.signIn = signIn;
          // A route that exists and is not public is refused here, before any of its code runs.
          if (event.route.id !== null && !PUBLIC_ROUTES.has(event.route.id)) {
            throw error(401, 'Sign in to see this page.');
          }
        } else {
          const requestId = event.request.headers.get(REQUEST_ID_HEADER) ?? '';
          event.locals.session = session;
          event.locals.operations = operationsFor(router, session, requestId);
          const signOutPath = options.session?.signOutPath(event.request, context);
          if (signOutPath !== undefined) event.locals.signOutPath = signOutPath;
        }
        return resolve(event);
      },
      handleError({ event, error: failure }) {
        logFailure(event.request.headers.get(REQUEST_ID_HEADER) ?? '', event.url.pathname, failure);
        return { message: 'Something went wrong.' };
      },
    };
    application ??= createApplication({
      generation: { directory: '', manifest: options.manifest },
      registry: options.registry,
      assets: fetchAssetSource(bindings.ASSETS),
      platform: bindings,
      hooks,
    });
    return application;
  }

  async function respond(
    request: Request,
    bindings: WorkerBindings,
    requestId: string,
  ): Promise<Response> {
    const settings = resolveEnvironment(bindings);
    const context: SessionContext = { bindings, settings };
    const url = new URL(request.url);

    if (!isRecognizedHost(url, settings)) return json(421, { error: 'unrecognized_host' });

    if (url.pathname === HEALTH_PATH) {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return json(405, { error: 'method_not_allowed' }, { allow: 'GET, HEAD' });
      }
      return json(200, {
        status: 'ok',
        commit: settings.commit,
        environment: settings.environment,
      });
    }

    if (isWrite(request.method) && !isSameOriginWrite(request, settings)) {
      return json(403, { error: 'cross_origin' });
    }

    const provided = await options.session?.handle(request, context);
    if (provided !== undefined) return provided;

    if (isApiPath(url.pathname)) {
      const session = await options.session?.verify(request, context);
      if (session === undefined) return json(401, { error: 'unauthorized' });
      // The person's object serves the catalog from its own root.
      const inner = new URL(url);
      inner.pathname = url.pathname.slice(API_PATH.length) || '/';
      return createPersonRouter(bindings.PEOPLE)(session, new Request(inner, request), requestId);
    }

    // Page code reads the id from this header, so a caller's own value never reaches it.
    const page = new Request(request);
    page.headers.set(REQUEST_ID_HEADER, requestId);
    return (await pages(bindings)).fetch(page);
  }

  return {
    async fetch(request, bindings) {
      const requestId = crypto.randomUUID();
      const started = Date.now();
      let response: Response;
      try {
        response = await respond(request, bindings, requestId);
      } catch (failure) {
        logFailure(requestId, new URL(request.url).pathname, failure);
        response = json(500, { error: 'internal_error' });
      }
      // A response from a binding or a stub has headers that can't be changed.
      const answered = new Response(response.body, response);
      answered.headers.set(REQUEST_ID_HEADER, requestId);
      logRequest({
        requestId,
        method: request.method,
        path: new URL(request.url).pathname,
        status: answered.status,
        durationMilliseconds: Date.now() - started,
      });
      return answered;
    },
  };
}
