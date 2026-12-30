// The Worker's request handler. Every request takes the same path: it gets an id, it must have
// been sent to an address this Worker answers at, a write must come from a page of ours, and then
// it is the health check, a call on the operation catalog, or a page. A person's records are
// reached only through the person router, with the person a verified session names.
import { API_PATH, PAGE_PERSON_HEADER, catalog, type OperationOutput } from '@barnegat/protocol';
import {
  createApplication,
  error,
  fetchAssetSource,
  type RequestEvent,
  type ServerHooks,
} from '@lostgradient/velveteen/server';

import {
  isIndexed,
  resolveEnvironment,
  type WorkerBindings,
} from '../environment-configuration.ts';
import { createPersonRouter } from '../person-router.ts';
import { DOCUMENT_TEMPLATE, isDocument, withTheme } from './document.ts';
import { asBrowserSentIt, isRecognizedHost, isSameOriginWrite, isWrite } from './guards.ts';
import { operationsFor, type ServerOperations } from './operations.ts';
import { REQUEST_ID_HEADER, answerLogged, logFailure } from './request-log.ts';
import {
  isDrawnFor,
  type Session,
  type SessionContext,
  type SessionProvider,
  type SignInLink,
} from './session.ts';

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
    /**
     * The person's settings, read once for a request however often they are asked for. Every page
     * needs the theme, so a failed read answers with nothing instead of refusing the page.
     */
    settings?: () => Promise<OperationOutput<'settings.get'> | undefined>;
    /** Where a signed-out person can sign in, if anywhere. */
    signIn?: SignInLink;
    /** Where a signed-in person signs out. */
    signOutPath?: string;
    /** Whether search engines may index the page this request gets. Without it, they may not. */
    indexable?: boolean;
  }
}

export const HEALTH_PATH = '/health';

/** The routes a signed-out person may see. Every other route needs a session. */
const PUBLIC_ROUTES = new Set(['/', '/robots.txt', '/sitemap.xml']);

/** Where a signed-out person is told that they are, and how to sign in. */
const SIGNED_OUT_PATH = '/';

function json(status: number, body: Record<string, unknown>, headers?: HeadersInit): Response {
  const response = Response.json(body, { status, headers });
  response.headers.set('cache-control', 'no-store');
  return response;
}

function isApiPath(pathname: string): boolean {
  return pathname === API_PATH || pathname.startsWith(`${API_PATH}/`);
}

/** Whether a browser is loading a whole page, not fetching the data for one or sending a form. */
function isDocumentLoad(request: Request): boolean {
  return (
    (request.method === 'GET' || request.method === 'HEAD') &&
    (request.headers.get('accept') ?? '*/*').includes('text/html')
  );
}

/**
 * Answers a signed-out request for a page that needs a session. A page load gets the signed-out
 * page, and so does a link followed inside the application: its answer isn't page data, so the
 * browser loads the address instead. Anything else, such as a form, gets a 401.
 */
async function refuse(
  event: RequestEvent,
  resolve: (event?: RequestEvent) => Promise<Response>,
): Promise<Response> {
  if (isWrite(event.request.method)) throw error(401, 'Sign in to see this page.');
  if (!isDocumentLoad(event.request)) return json(401, { error: 'unauthorized' });
  const page = await resolve({ ...event, url: new URL(SIGNED_OUT_PATH, event.url) });
  return new Response(page.body, { status: 401, headers: page.headers });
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
          if (event.route.id === null || PUBLIC_ROUTES.has(event.route.id)) {
            // Not set for a refusal below, which draws the same page at a private address.
            event.locals.indexable = isIndexed(context.settings);
            return resolve(event);
          }
          // A route that exists and is not public is refused here, before any of its code runs.
          return refuse(event, resolve);
        }
        const requestId = event.request.headers.get(REQUEST_ID_HEADER) ?? '';
        const operations = operationsFor(router, session, requestId);
        event.locals.session = session;
        event.locals.operations = operations;
        const signOutPath = options.session?.signOutPath(event.request, context);
        if (signOutPath !== undefined) event.locals.signOutPath = signOutPath;
        let settings: Promise<OperationOutput<'settings.get'> | undefined> | undefined;
        event.locals.settings = () =>
          (settings ??= operations.callIfPossible(catalog['settings.get'], {}));
        const response = await resolve(event);
        if (!isDocument(response)) return response;
        return withTheme(response, (await event.locals.settings())?.settings.appearance);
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
      // The one address pages are served at.
      publicOrigin: context.settings.publicOrigin,
      // The address that canonical links, Open Graph tags and the sitemap name.
      origin: context.settings.publicOrigin,
      hooks,
      template: DOCUMENT_TEMPLATE,
      // A link that can't be followed inside the page is followed by the browser instead.
      documentFallback: true,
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
      // A page that was drawn for someone else reads and saves nothing as this person.
      if (!isDrawnFor(session, request.headers.get(PAGE_PERSON_HEADER))) {
        return json(412, { error: 'another_person' });
      }
      // The person's object serves the catalog from its own root.
      const inner = new URL(url);
      inner.pathname = url.pathname.slice(API_PATH.length) || '/';
      return createPersonRouter(bindings.PEOPLE)(session, new Request(inner, request), requestId);
    }

    // Page code reads the id from this header, so a caller's own value never reaches it.
    const page = new Request(asBrowserSentIt(request, settings));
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
      return answerLogged(response, {
        requestId,
        method: request.method,
        path: new URL(request.url).pathname,
        durationMilliseconds: Date.now() - started,
      });
    },
  };
}
