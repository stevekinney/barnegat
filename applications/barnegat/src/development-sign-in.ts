// The development sign-in: pick a person, or add one, with no credential at all. It exists so the
// application can be used on a development machine before real sign-in ships.
//
// Only `worker.development.ts` imports this module, so the production Worker is built without it,
// and the build fails if its name or its cookie turns up in the production bundle. Even where it
// is built in, it answers only a development Worker reached at one of the machine's own names.
import { recordIdSchema } from '@barnegat/protocol';

import {
  DISPLAY_NAME_MAXIMUM_LENGTH,
  createDirectory,
  type DirectoryPerson,
} from './server/directory.ts';
import { isLocalRequest } from './server/guards.ts';
import type { SessionContext, SessionProvider } from './server/session.ts';

export const DEVELOPMENT_SESSION_COOKIE = 'barnegat-development-session';
export const DEVELOPMENT_SIGN_IN_PATH = '/development/sign-in';
export const DEVELOPMENT_SIGN_OUT_PATH = '/development/sign-out';

/** Strings the production bundle must not contain. The build searches for each. */
export const DEVELOPMENT_SIGN_IN_MARKERS: readonly string[] = [
  'development-sign-in',
  DEVELOPMENT_SESSION_COOKIE,
  DEVELOPMENT_SIGN_IN_PATH,
];

function isOffered(request: Request, { settings }: SessionContext): boolean {
  return isLocalRequest(new URL(request.url), settings);
}

function cookieValue(request: Request, name: string): string | undefined {
  for (const pair of (request.headers.get('cookie') ?? '').split(';')) {
    const separator = pair.indexOf('=');
    if (separator > 0 && pair.slice(0, separator).trim() === name) {
      return pair.slice(separator + 1).trim();
    }
  }
  return undefined;
}

function sessionCookie(request: Request, value: string, maximumAgeSeconds: number): string {
  // The proxy in front of a development server speaks HTTPS and says so in this header.
  const secure =
    new URL(request.url).protocol === 'https:' ||
    request.headers.get('x-forwarded-proto') === 'https';
  return [
    `${DEVELOPMENT_SESSION_COOKIE}=${value}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${String(maximumAgeSeconds)}`,
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}

function redirect(location: string, cookie?: string): Response {
  const headers = new Headers({ location, 'cache-control': 'no-store' });
  if (cookie !== undefined) headers.set('set-cookie', cookie);
  return new Response(null, { status: 303, headers });
}

const ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => ESCAPES[character] ?? character);
}

/** The page carries its own few styles, since the application's belong to the routes. */
const STYLES = `
      :root { color-scheme: light dark; scrollbar-gutter: stable; font: 14px/1.5 system-ui, sans-serif; }
      body { margin: 0; }
      main { box-sizing: border-box; max-width: 440px; margin: 0 auto; padding: 40px 16px; }
      h1 { margin: 0; font-size: 24px; line-height: 1.25; }
      h2 { margin: 32px 0 8px; font-size: 16px; }
      p { margin: 4px 0 0; }
      ul { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
      label { display: block; margin-bottom: 4px; font-weight: 500; }
      input, button { box-sizing: border-box; width: 100%; min-height: 44px; padding: 8px 16px; border: 1px solid GrayText; font: inherit; }
      input { border-radius: 8px; font-size: 16px; }
      button { border-radius: 22px; font-weight: 500; overflow-wrap: anywhere; cursor: pointer; }
      input + button { margin-top: 8px; }
    `;

/** A plain page, since a route under `src/routes` would be built into production. */
function signInPage(people: readonly DirectoryPerson[], problem?: string): Response {
  const choices = people
    .map(
      (person) => `<li>
        <form method="post" action="${DEVELOPMENT_SIGN_IN_PATH}">
          <input type="hidden" name="personId" value="${escapeHtml(person.id)}">
          <button type="submit">Sign in as ${escapeHtml(person.displayName)}</button>
        </form>
      </li>`,
    )
    .join('\n');
  const body = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex">
    <title>Development sign-in</title>
    <style>${STYLES}</style>
  </head>
  <body>
    <main>
      <h1>Development sign-in</h1>
      <p>This page exists only on a development machine. It asks for no password.</p>
      ${problem === undefined ? '' : `<p role="alert">${escapeHtml(problem)}</p>`}
      ${people.length === 0 ? '' : `<h2>People</h2>\n<ul>\n${choices}\n</ul>`}
      <h2>Add a person</h2>
      <form method="post" action="${DEVELOPMENT_SIGN_IN_PATH}">
        <label for="display-name">Name</label>
        <input id="display-name" name="displayName" required maxlength="${String(DISPLAY_NAME_MAXIMUM_LENGTH)}" autocomplete="off">
        <button type="submit">Add and sign in</button>
      </form>
    </main>
  </body>
</html>
`;
  return new Response(body, {
    status: problem === undefined ? 200 : 422,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
  });
}

const ONE_WEEK_SECONDS = 7 * 24 * 60 * 60;

async function signIn(request: Request, context: SessionContext): Promise<Response> {
  const directory = createDirectory(context.bindings.DIRECTORY);
  const form = await request.formData();
  const personId = form.get('personId');
  if (typeof personId === 'string') {
    const person = recordIdSchema.safeParse(personId).success
      ? await directory.findActivePerson(personId)
      : undefined;
    if (person === undefined) {
      return signInPage(await directory.listActivePeople(), 'That person is not in the directory.');
    }
    return redirect('/inbox', sessionCookie(request, person.id, ONE_WEEK_SECONDS));
  }
  const entered = form.get('displayName');
  const displayName = typeof entered === 'string' ? entered.trim() : '';
  if (displayName === '' || displayName.length > DISPLAY_NAME_MAXIMUM_LENGTH) {
    return signInPage(
      await directory.listActivePeople(),
      `A name is 1 to ${String(DISPLAY_NAME_MAXIMUM_LENGTH)} characters.`,
    );
  }
  const person = await directory.addPerson({ id: crypto.randomUUID(), displayName });
  return redirect('/inbox', sessionCookie(request, person.id, ONE_WEEK_SECONDS));
}

export const developmentSignIn: SessionProvider = {
  signIn(request, context) {
    return isOffered(request, context)
      ? { path: DEVELOPMENT_SIGN_IN_PATH, label: 'Development sign-in' }
      : undefined;
  },

  signOutPath(request, context) {
    return isOffered(request, context) ? DEVELOPMENT_SIGN_OUT_PATH : undefined;
  },

  async handle(request, context) {
    if (!isOffered(request, context)) return undefined;
    const { pathname } = new URL(request.url);
    if (pathname === DEVELOPMENT_SIGN_IN_PATH) {
      if (request.method === 'POST') return signIn(request, context);
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response(null, { status: 405, headers: { allow: 'GET, HEAD, POST' } });
      }
      const people = await createDirectory(context.bindings.DIRECTORY).listActivePeople();
      return signInPage(people);
    }
    if (pathname === DEVELOPMENT_SIGN_OUT_PATH) {
      if (request.method !== 'POST') {
        return new Response(null, { status: 405, headers: { allow: 'POST' } });
      }
      return redirect('/', sessionCookie(request, '', 0));
    }
    return undefined;
  },

  async verify(request, context) {
    if (!isOffered(request, context)) return undefined;
    const personId = cookieValue(request, DEVELOPMENT_SESSION_COOKIE);
    if (personId === undefined || !recordIdSchema.safeParse(personId).success) return undefined;
    const person = await createDirectory(context.bindings.DIRECTORY).findActivePerson(personId);
    if (person === undefined) return undefined;
    return { personId: person.id, displayName: person.displayName, method: 'browser-session' };
  },
};
