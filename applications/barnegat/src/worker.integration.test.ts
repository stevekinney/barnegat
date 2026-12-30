// Drives the built Worker under workerd the way a browser does: over HTTP, with a cookie. The
// development Worker is the one `velveteen dev` serves; the production Worker is the one that is
// deployed. Both are built here exactly as `bun run build` builds them.
import { afterAll, describe, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import {
  API_PATH,
  OPERATION_NAMES,
  catalog,
  changeEventSchema,
  unaryEntries,
} from '@barnegat/protocol';
import {
  DEVELOPMENT_SEED_PATH,
  seedCapturesOutputSchema,
  type SeedCapturesInput,
} from '@barnegat/person-object/seed-captures';
import type { CatalogFetch } from '@lostgradient/backchannel/client';
import { createCatalogHost, createSubscription } from '@lostgradient/backchannel-svelte';
import { QueryObserver } from '@tanstack/svelte-query';
import { z } from 'zod';

import {
  DEVELOPMENT_ENTRY,
  PRODUCTION_ENTRY,
  developmentMarkersIn,
} from '../scripts/build-worker.ts';
import {
  CAPTURE_ID_AND_PERSON_FIELD,
  readCaptureIdAndPerson,
  writeCaptureIdAndPerson,
} from './browser/capture-form.ts';
import { catalogTransports, changeSubscription } from './browser/catalog.ts';
import { sessionChangeIn } from './browser/session-change.ts';
import { applyFeedEvent } from './browser/live-updates.ts';
import { createPersonCaches } from './browser/person-cache.ts';
import {
  DEVELOPMENT_SESSION_COOKIE,
  DEVELOPMENT_SIGN_IN_PATH,
  DEVELOPMENT_SIGN_OUT_PATH,
} from './development-sign-in.ts';
import { REQUEST_ID_HEADER } from './server/request-log.ts';
import {
  TEST_COMMIT,
  buildTestWorker,
  runTestWorker,
  type TestRequestInit,
  type TestWorker,
} from './testing/built-worker.ts';

const [developmentBuild, productionBuild] = await Promise.all([
  buildTestWorker(DEVELOPMENT_ENTRY),
  buildTestWorker(PRODUCTION_ENTRY),
]);

/** The Worker `velveteen dev` serves, behind the proxy that gives it its named address. */
const development = await runTestWorker(developmentBuild, {
  environment: 'development',
  publicOrigin: 'https://main.barnegat.localhost',
  address: 'http://main.barnegat.localhost',
});
/** The Worker that is deployed. */
const production = await runTestWorker(productionBuild, {
  environment: 'production',
  publicOrigin: 'https://tasks.example.test',
  address: 'http://tasks.example.test',
});
/** The same Worker, deployed as the preview. */
const preview = await runTestWorker(productionBuild, {
  environment: 'preview',
  publicOrigin: 'https://preview.example.test',
  address: 'http://preview.example.test',
});
/** A mistake: the development Worker deployed to production. */
const misdeployed = await runTestWorker(developmentBuild, {
  environment: 'production',
  publicOrigin: 'https://tasks.example.test',
  address: 'http://tasks.example.test',
});

afterAll(async () => {
  await Promise.all(
    [development, production, preview, misdeployed].map(({ worker }) => worker.dispose()),
  );
});

const FORM = 'application/x-www-form-urlencoded';
const JSON_BODY = 'application/json';
const newId = (): string => crypto.randomUUID();

interface SignedIn {
  name: string;
  personId: string;
  cookie: string;
}

let people = 0;

/** Signs a new person in through the development sign-in, as its page's form does. */
async function signIn(name = `Person ${String((people += 1))}`): Promise<SignedIn> {
  const response = await development.request(DEVELOPMENT_SIGN_IN_PATH, {
    method: 'POST',
    headers: { 'content-type': FORM, origin: development.address },
    body: new URLSearchParams({ displayName: name }).toString(),
  });
  expect(response.status).toBe(303);
  const cookie = (response.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
  const [row] = await development.directory<{ id: string }>(
    'SELECT id FROM people WHERE display_name = ?1',
    name,
  );
  if (row === undefined) throw new Error(`${name} is not in the directory`);
  return { name, personId: row.id, cookie };
}

/** A request from a signed-in person's browser, which sends its origin with every write. */
function from(person: SignedIn, path: string, init: TestRequestInit = {}): Promise<Response> {
  const write = init.method !== undefined && init.method !== 'GET' && init.method !== 'HEAD';
  return development.request(path, {
    ...init,
    headers: {
      cookie: person.cookie,
      ...(write ? { origin: development.address } : {}),
      ...init.headers,
    },
  });
}

const rpcReply = z.object({
  result: z.record(z.string(), z.unknown()).optional(),
  error: z.object({ code: z.number(), data: z.looseObject({ weftCode: z.string() }) }).optional(),
});

async function rpc(person: SignedIn, method: string, params: unknown, headers = {}) {
  const response = await from(person, `${API_PATH}/jsonrpc`, {
    method: 'POST',
    headers: { 'content-type': JSON_BODY, ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  expect(response.status).toBe(200);
  return rpcReply.parse(await response.json());
}

async function capture(person: SignedIn, text: string): Promise<string> {
  const id = newId();
  const reply = await rpc(person, 'inbox.capture', { id, text });
  expect(reply.error).toBeUndefined();
  return id;
}

/** Adds captures in states nothing in production leads to yet, as the development Worker allows. */
async function seed(person: SignedIn, captures: SeedCapturesInput['captures']) {
  const response = await from(person, `${API_PATH}${DEVELOPMENT_SEED_PATH}`, {
    method: 'POST',
    headers: { 'content-type': JSON_BODY },
    body: JSON.stringify({ captures }),
  });
  expect(response.status).toBe(200);
  return seedCapturesOutputSchema.parse(await response.json()).items;
}

/** What the Inbox page's own form sends, for the person the page was drawn for. */
const captureForm = (page: SignedIn, text: string, id = newId()) => ({
  [CAPTURE_ID_AND_PERSON_FIELD]: writeCaptureIdAndPerson({
    captureId: id,
    personId: page.personId,
  }),
  text,
});

/** Sends the Inbox page's form without the page's script, from whoever is signed in. */
const sendForm = (person: SignedIn, form: Record<string, string>, headers = {}) =>
  from(person, '/inbox', {
    method: 'POST',
    headers: { 'content-type': FORM, ...headers },
    body: new URLSearchParams(form).toString(),
  });

/** The form as the Inbox page sends it with these words, read from the page's own markup. */
async function drawnForm(person: SignedIn, text: string): Promise<Record<string, string>> {
  const fields: Record<string, string> = {};
  await new HTMLRewriter()
    .on('main form [name]', {
      element: (field) => {
        fields[field.getAttribute('name') ?? ''] = field.getAttribute('value') ?? '';
      },
    })
    .transform(await from(person, '/inbox'))
    .text();
  return { ...fields, text };
}

const inboxOf = async (person: SignedIn) =>
  catalog['inbox.list'].output.parse(await (await from(person, `${API_PATH}/v1/inbox`)).json());

const textsOf = async (person: SignedIn) => (await inboxOf(person)).items.map((item) => item.text);

/** `fetch` for the page's own client modules, sent from a signed-in person's browser. */
function browserFetch(person: SignedIn | null, seen: Headers[] = []): CatalogFetch {
  return (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const headers = new Headers(init?.headers);
    seen.push(headers);
    return from(person ?? { name: '', personId: '', cookie: '' }, `${url.pathname}${url.search}`, {
      method: init?.method ?? 'GET',
      headers: Object.fromEntries(headers),
      ...(typeof init?.body === 'string' ? { body: init.body } : {}),
      ...(init?.signal ? { signal: init.signal } : {}),
    });
  };
}

/**
 * The catalog host of a page drawn for one person, as the layout makes it. The browser sends
 * whichever session it has now, which is that person's unless `session` says otherwise: someone else's, or none.
 */
function pageFor(person: SignedIn, seen: Headers[] = [], session: SignedIn | null = person) {
  const transports = catalogTransports(person.personId, {
    baseUrl: `${development.address}${API_PATH}`,
    fetch: browserFetch(session, seen),
  });
  return createCatalogHost({
    scope: person.personId,
    cache: createPersonCaches().for(person.personId),
    ...transports,
  });
}

/** What a page's call says has happened to its session. */
const sessionChangeOf = (call: Promise<unknown>) =>
  call.then(
    () => 'answered',
    (failure: unknown) => sessionChangeIn(failure),
  );

/** The theme a document names on its `<html>` tag. */
async function themeOf(response: Response): Promise<string | undefined> {
  const opening = /<html[^>]*>/.exec(await response.text())?.[0] ?? '';
  return /data-theme="([^"]*)"/.exec(opening)?.[1];
}

/** What a document's head says about it: its titles, its canonical links and its named tags. */
async function headOf(response: Response) {
  const titles: string[] = [];
  const canonical: string[] = [];
  const tags: Record<string, string[]> = {};
  await new HTMLRewriter()
    .on('head title', {
      element: () => void titles.push(''),
      text: ({ text }) => void titles.push(`${titles.pop() ?? ''}${text}`),
    })
    .on('head link[rel="canonical"]', {
      element: (link) => void canonical.push(link.getAttribute('href') ?? ''),
    })
    .on('head meta', {
      element: (tag) => {
        const name = tag.getAttribute('name') ?? tag.getAttribute('property');
        if (name !== null) (tags[name] ??= []).push(tag.getAttribute('content') ?? '');
      },
    })
    .transform(response)
    .text();
  return { titles, canonical, tags };
}

const DOCUMENT = { headers: { accept: 'text/html' } };

/** Waits for `condition`, and says how long it took. Gives up after a second. */
async function within<Value>(
  condition: () => Value | undefined,
): Promise<{ value: Value; milliseconds: number }> {
  const started = performance.now();
  for (;;) {
    const value = condition();
    const milliseconds = performance.now() - started;
    if (value !== undefined) return { value, milliseconds };
    if (milliseconds > 1000) throw new Error('Nothing arrived within one second');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

describe('pages', () => {
  test('the Worker serves the signed-out page, and offers the development sign-in', async () => {
    const response = await development.request('/');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/html');
    const page = await response.text();
    expect(page).toContain('<title>Barnegat</title>');
    expect(page).toContain('You’re signed out.');
    expect(page).toContain(`href="${DEVELOPMENT_SIGN_IN_PATH}"`);
    expect(page).toContain('Development sign-in');
  });

  test('the home page gives its header the full width', async () => {
    const page = await (await development.request('/')).text();
    // A page header is a size container, so it has no width of its own. In a stack that lines its
    // children up at the start it collapses, and its title breaks after every letter.
    const count = (selector: string): number => {
      let found = 0;
      new HTMLRewriter().on(selector, { element: () => void (found += 1) }).transform(page);
      return found;
    };
    expect(count('.cinder-page-header')).toBe(1);
    expect(count('.cinder-stack[data-cinder-align="start"] > .cinder-page-header')).toBe(0);
  });

  test('a built bundle and a stylesheet are served as static assets', async () => {
    const page = await (await development.request('/')).text();
    // Stylesheets are linked; the scripts are imported by the page's own inline module.
    const assets = [...new Set(page.match(/\/_assets\/[\w./-]+\.(?:css|js)/g))];
    expect(assets.some((path) => path.endsWith('.css'))).toBe(true);
    expect(assets.some((path) => path.endsWith('.js'))).toBe(true);
    for (const path of assets) {
      const asset = await development.request(path);
      expect(asset.status).toBe(200);
      expect((await asset.arrayBuffer()).byteLength).toBeGreaterThan(0);
    }
  });

  test('a route nobody serves answers 404', async () => {
    expect((await development.request('/nowhere')).status).toBe(404);
  });

  test('the health check reports the commit the Worker was built from', async () => {
    const response = await development.request('/health');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({
      status: 'ok',
      commit: TEST_COMMIT,
      environment: 'development',
    });
    expect((await development.request('/health', { method: 'DELETE' })).status).toBe(405);
  });

  test('every request gets an id, and its log line carries that id', async () => {
    development.worker.clearLogs();
    const page = await development.request('/');
    const call = await development.request(`${API_PATH}/v1/inbox`);
    for (const [response, path, status] of [
      [page, '/', 200],
      [call, `${API_PATH}/v1/inbox`, 401],
    ] as const) {
      const requestId = response.headers.get(REQUEST_ID_HEADER) ?? '';
      expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
      const lines = development.worker
        .logs()
        .filter(({ message }) => message.includes(requestId))
        .map(({ message }) => z.record(z.string(), z.unknown()).parse(JSON.parse(message)));
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({
        message: 'request',
        requestId,
        method: 'GET',
        path,
        status,
      });
    }
    expect(page.headers.get(REQUEST_ID_HEADER)).not.toBe(call.headers.get(REQUEST_ID_HEADER));
  });

  test("a caller's own request id is never used", async () => {
    const response = await development.request('/', { headers: { [REQUEST_ID_HEADER]: 'mine' } });
    expect(response.headers.get(REQUEST_ID_HEADER)).not.toBe('mine');
  });
});

describe('the directory', () => {
  test('has a people table with an id, a display name and a status', async () => {
    const tables = await development.directory<{ name: string }>(
      "SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'd1_%'",
    );
    expect(tables).toEqual([{ name: 'people' }]);
    const columns = await development.directory<{
      name: string;
      type: string;
      notnull: number;
      pk: number;
    }>('SELECT name, type, "notnull", pk FROM pragma_table_info(\'people\')');
    expect(columns).toEqual([
      { name: 'id', type: 'TEXT', notnull: 1, pk: 1 },
      { name: 'display_name', type: 'TEXT', notnull: 1, pk: 0 },
      { name: 'status', type: 'TEXT', notnull: 1, pk: 0 },
    ]);
  });
});

describe('the development sign-in', () => {
  test('lists the people in the directory and adds one', async () => {
    const ada = await signIn('Ada of the sign-in page');
    const page = await development.request(DEVELOPMENT_SIGN_IN_PATH);
    expect(page.status).toBe(200);
    const body = await page.text();
    expect(body).toContain('Sign in as Ada of the sign-in page');
    expect(body).toContain(`value="${ada.personId}"`);
  });

  test('writes the person to the directory, where the next request finds them at once', async () => {
    const ada = await signIn('Ada, found at once');
    expect(
      await development.directory(
        'SELECT id, display_name, status FROM people WHERE id = ?1',
        ada.personId,
      ),
    ).toEqual([{ id: ada.personId, display_name: 'Ada, found at once', status: 'active' }]);
    const home = await from(ada, '/');
    expect(home.status).toBe(200);
    expect(await home.text()).toContain('Signed in as Ada, found at once.');
  });

  test('signs an existing person in again by their id', async () => {
    const ada = await signIn();
    const again = await development.request(DEVELOPMENT_SIGN_IN_PATH, {
      method: 'POST',
      headers: { 'content-type': FORM, origin: development.address },
      body: new URLSearchParams({ personId: ada.personId }).toString(),
    });
    expect(again.status).toBe(303);
    expect(again.headers.get('location')).toBe('/inbox');
    expect(again.headers.get('set-cookie')).toContain(
      `${DEVELOPMENT_SESSION_COOKIE}=${ada.personId}`,
    );
    expect(again.headers.get('set-cookie')).toContain('HttpOnly');
    expect(again.headers.get('set-cookie')).toContain('SameSite=Lax');
  });

  test.each([
    ['a name that is blank', { displayName: '   ' }],
    ['a name that is too long', { displayName: 'a'.repeat(81) }],
    ['a person who is not in the directory', { personId: newId() }],
    ['an id that is not an id', { personId: "' OR 1=1 --" }],
  ])('refuses %s', async (_label, form) => {
    const before = await development.directory('SELECT id FROM people');
    const response = await development.request(DEVELOPMENT_SIGN_IN_PATH, {
      method: 'POST',
      headers: { 'content-type': FORM, origin: development.address },
      body: new URLSearchParams(form).toString(),
    });
    expect(response.status).toBe(422);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(await development.directory('SELECT id FROM people')).toEqual(before);
  });

  test('escapes a name on its page', async () => {
    await signIn('<script>alert(1)</script>');
    const body = await (await development.request(DEVELOPMENT_SIGN_IN_PATH)).text();
    expect(body).not.toContain('<script>alert(1)</script>');
    expect(body).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  test.each([
    ['no cookie', () => ''],
    ['a cookie that is not an id', () => `${DEVELOPMENT_SESSION_COOKIE}=everyone`],
    ['a cookie for nobody in the directory', () => `${DEVELOPMENT_SESSION_COOKIE}=${newId()}`],
    ['another cookie that holds a real id', (ada: SignedIn) => `session=${ada.personId}`],
  ])('treats %s as signed out', async (_label, cookieFor) => {
    const ada = await signIn();
    const cookie = cookieFor(ada);
    const headers: Record<string, string> = cookie === '' ? {} : { cookie };
    expect((await development.request(`${API_PATH}/v1/inbox`, { headers })).status).toBe(401);
    expect((await development.request('/inbox', { headers })).status).toBe(401);
  });

  test('stops answering for a person who is no longer active', async () => {
    const ada = await signIn();
    expect((await from(ada, `${API_PATH}/v1/inbox`)).status).toBe(200);
    await development.directory(
      "UPDATE people SET status = 'suspended' WHERE id = ?1",
      ada.personId,
    );
    expect((await from(ada, `${API_PATH}/v1/inbox`)).status).toBe(401);
    expect((await from(ada, '/inbox')).status).toBe(401);
  });

  test('signs out', async () => {
    const ada = await signIn();
    const response = await from(ada, DEVELOPMENT_SIGN_OUT_PATH, { method: 'POST' });
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/');
    expect(response.headers.get('set-cookie')).toContain(`${DEVELOPMENT_SESSION_COOKIE}=;`);
    expect(response.headers.get('set-cookie')).toContain('Max-Age=0');
  });
});

describe('a signed-in person', () => {
  test('sees their own Inbox page, which reads it through the catalog', async () => {
    const ada = await signIn('Ada with a list');
    await capture(ada, 'Renew the passport');
    const response = await from(ada, '/inbox');
    expect(response.status).toBe(200);
    const page = await response.text();
    expect(page).toContain('<title>Inbox</title>');
    expect(page).toContain('Renew the passport');
  });

  test('gets the shell around every page, linked only to pages that answer', async () => {
    const ada = await signIn();
    await capture(ada, 'One to count');
    const linked = new Set<string>();
    for (const path of [
      '/',
      '/inbox',
      '/inbox?show=done',
      '/history',
      '/settings/general',
      '/more',
    ]) {
      const response = await from(ada, path);
      expect(response.status).toBe(200);
      const page = await response.text();
      expect(page).toContain('<main id="main"');
      expect(page).toMatch(/<nav[^>]*aria-label="Main"/);
      // The Inbox's count is there before any script runs.
      expect(page.replaceAll(/<!--.*?-->|&nbsp;/g, ' ')).toMatch(/>\s*1\s*<[^>]*>\s*unprocessed/);
      for (const [, href = ''] of page.matchAll(/<a[^>]*\shref="(\/[^"]*)"/g)) linked.add(href);
    }
    expect([...linked].toSorted()).toEqual([
      '/',
      '/history',
      '/inbox',
      '/inbox?show=done',
      '/more',
      '/settings',
    ]);
    const settings = await from(ada, '/settings');
    expect([settings.status, settings.headers.get('location')]).toEqual([
      307,
      'https://main.barnegat.localhost/settings/general',
    ]);
  });

  test.each([
    ['a section nobody has', '/settings/nothing'],
    ['a section that has not shipped', '/settings/data'],
    ['a view that has not shipped', '/projects'],
  ])('is told that %s could not be found', async (_label, path) => {
    const response = await from(await signIn(), path);
    expect(response.status).toBe(404);
    const page = await response.text();
    expect(page).toContain('We couldn’t find that');
    expect(page).toContain('href="/inbox"');
  });

  test.each([
    ['light', 'light'],
    ['dark', 'dark'],
    ['system', undefined],
  ])('who picked the %s appearance gets it in the document itself', async (appearance, theme) => {
    const ada = await signIn();
    expect(await themeOf(await from(ada, '/'))).toBeUndefined();
    // Another one first, so that following the system is a pick and not the starting point.
    await rpc(ada, 'settings.update', { appearance: 'dark' });
    await rpc(ada, 'settings.update', { appearance });
    for (const path of ['/', '/inbox', '/settings/general', '/more', '/nowhere']) {
      expect(await themeOf(await from(ada, path))).toBe(theme);
    }
  });

  test('is given page data at the address the browser used, behind a proxy that ends TLS', async () => {
    // The browser drops data that names another origin, and with it every link and form.
    const response = await from(await signIn(), '/inbox', {
      headers: { accept: 'application/x-velveteen-data' },
    });
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('https://main.barnegat.localhost/inbox');
  });

  test('captures through the page’s action, and the Inbox then shows it', async () => {
    const ada = await signIn();
    const id = newId();
    const response = await sendForm(ada, captureForm(ada, 'Call the dentist', id));
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('Call the dentist');
    const inbox = await inboxOf(ada);
    expect(inbox.items).toHaveLength(1);
    expect(inbox.items[0]).toMatchObject({ id, text: 'Call the dentist', state: 'unprocessed' });
  });

  test('a form sent twice saves one capture', async () => {
    const ada = await signIn();
    const form = await drawnForm(ada, 'Buy stamps');
    // The words, and one value that names both the capture and the person.
    expect(Object.keys(form).toSorted()).toEqual([CAPTURE_ID_AND_PERSON_FIELD, 'text']);
    expect(readCaptureIdAndPerson(form[CAPTURE_ID_AND_PERSON_FIELD])).toMatchObject({
      personId: ada.personId,
    });
    for (let attempt = 0; attempt < 2; attempt += 1) {
      expect((await sendForm(ada, form)).status).toBe(200);
    }
    expect(await textsOf(ada)).toEqual(['Buy stamps']);
    expect((await inboxOf(ada)).version).toBe(1);
  });

  test.each([
    ['blank words', (ada: SignedIn) => captureForm(ada, '   '), 'Enter something to capture.'],
    [
      'too many words',
      (ada: SignedIn) => captureForm(ada, 'a'.repeat(501)),
      'Keep it under 500 characters.',
    ],
    ['no id and no person', () => ({ text: 'Neither' }), 'could not be saved'],
    [
      'an id with no person',
      () => ({ [CAPTURE_ID_AND_PERSON_FIELD]: newId(), text: 'Nobody' }),
      'could not be saved',
    ],
    [
      'an id that is not one',
      (ada: SignedIn) => captureForm(ada, 'A strange id', 'first'),
      'could not be saved',
    ],
  ])('the action refuses %s and saves nothing', async (_label, form, message) => {
    const ada = await signIn();
    const response = await sendForm(ada, form(ada));
    expect(response.status).toBe(422);
    expect(await response.text()).toContain(message);
    expect(await inboxOf(ada)).toMatchObject({ items: [], version: 0 });
  });

  test('the action refuses an id that was already used for different words', async () => {
    const ada = await signIn();
    const id = await capture(ada, 'The first words');
    const response = await sendForm(ada, captureForm(ada, 'Different words', id));
    expect(response.status).toBe(409);
    expect(await response.text()).toContain('already saved with different words');
    expect(await textsOf(ada)).toEqual(['The first words']);
  });

  test('calls the same operation over REST and JSON-RPC, through the Worker', async () => {
    const ada = await signIn();
    const id = newId();
    const saved = await from(ada, `${API_PATH}/v1/inbox/${id}`, {
      method: 'PUT',
      headers: { 'content-type': JSON_BODY },
      body: JSON.stringify({ text: 'Over REST' }),
    });
    expect(saved.status).toBe(200);
    const read = await rpc(ada, 'inbox.get', { id });
    expect(read.result?.['item']).toMatchObject({ id, text: 'Over REST', version: 1 });
    const settings = await rpc(ada, 'settings.update', { timeZone: 'Europe/London' });
    expect(settings.result).toMatchObject({ settings: { timeZone: 'Europe/London' }, version: 2 });
    const kept = await from(ada, `${API_PATH}/v1/settings`);
    expect(await kept.json()).toMatchObject({
      settings: { timeZone: 'Europe/London' },
      version: 2,
    });
  });

  test.each(['openapi.json', 'openrpc.json'])(
    'reads %s, whose address is the public origin',
    async (name) => {
      const ada = await signIn();
      const response = await from(ada, `${API_PATH}/${name}`);
      expect(response.status).toBe(200);
      const document = z
        .looseObject({ servers: z.array(z.object({ url: z.string() })) })
        .parse(await response.json());
      expect(document.servers[0]?.url).toBe('https://main.barnegat.localhost/api');
    },
  );
});

describe('a request with no session', () => {
  test('for a page is answered with the signed-out page, and a link inside the application is not', async () => {
    for (const path of ['/inbox', '/more', '/settings', '/settings/general']) {
      const loaded = await development.request(path, { headers: { accept: 'text/html' } });
      expect(loaded.status).toBe(401);
      const page = await loaded.text();
      expect(page).toContain('You’re signed out.');
      expect(page).toContain(`href="${DEVELOPMENT_SIGN_IN_PATH}"`);
      expect(page).not.toContain('aria-label="Main"');
      expect(await themeOf(new Response(page))).toBeUndefined();
      // Anything that isn't page data makes the browser load the address itself.
      const followed = await development.request(path, {
        headers: { accept: 'application/x-velveteen-data' },
      });
      expect(followed.status).toBe(401);
      expect(await followed.json()).toEqual({ error: 'unauthorized' });
    }
  });

  test('is refused before the operation runs', async () => {
    const ada = await signIn();
    const id = newId();
    const response = await development.request(`${API_PATH}/jsonrpc`, {
      method: 'POST',
      headers: { 'content-type': JSON_BODY, origin: development.address },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'inbox.capture',
        params: { id, text: 'No session' },
      }),
    });
    expect(response.status).toBe(401);
    expect(await response.text()).toBe('{"error":"unauthorized"}');
    // Nobody's Inbox has it: not the one person there is, and no object was made for nobody.
    expect(await inboxOf(ada)).toMatchObject({ items: [], version: 0 });
    const action = await development.request('/inbox', {
      method: 'POST',
      headers: { 'content-type': FORM, origin: development.address },
      body: new URLSearchParams(captureForm(ada, 'No session', id)).toString(),
    });
    expect(action.status).toBe(401);
    expect(await inboxOf(ada)).toMatchObject({ items: [], version: 0 });
  });
});

/** Every place a request could name somebody else. None of them is ever read. */
const naming = (other: SignedIn) => ({
  'x-person-id': other.personId,
  'x-person': other.personId,
  'x-user-id': other.personId,
  'x-harness-person': other.personId,
  'x-harness-object': other.personId,
  authorization: `Bearer ${other.personId}`,
});

describe('two people', () => {
  test("the second person asking for the first person's capture by its id gets 404", async () => {
    const ada = await signIn();
    const grace = await signIn();
    const id = await capture(ada, 'Only Ada');

    for (const headers of [{}, naming(ada)]) {
      const overRest = await from(grace, `${API_PATH}/v1/inbox/${id}`, { headers });
      expect(overRest.status).toBe(404);
      expect(await overRest.text()).toBe('{"error":"not_found"}');
      const overRpc = await rpc(grace, 'inbox.get', { id }, headers);
      expect(overRpc.error?.data.weftCode).toBe('NotFound');
    }
    // The same answer as for an id nobody has, so the answer says nothing about Ada.
    const nobodys = await from(grace, `${API_PATH}/v1/inbox/${newId()}`);
    expect(nobodys.status).toBe(404);
    expect(await nobodys.text()).toBe('{"error":"not_found"}');
    // And Ada still reads it.
    expect((await from(ada, `${API_PATH}/v1/inbox/${id}`)).status).toBe(200);
  });

  test('each read only their own records, however the request names the other', async () => {
    const ada = await signIn();
    const grace = await signIn();
    await capture(ada, 'Only Ada');

    for (const headers of [{}, naming(ada)]) {
      expect(await (await from(grace, `${API_PATH}/v1/inbox`, { headers })).json()).toEqual({
        items: [],
        nextCursor: null,
        previousCursor: null,
        before: 0,
        version: 0,
      });
      const listed = await rpc(grace, 'inbox.list', {}, headers);
      expect(listed.result).toEqual({
        items: [],
        nextCursor: null,
        previousCursor: null,
        before: 0,
        version: 0,
      });
      const changes = await rpc(grace, 'changes.list', {}, headers);
      expect(changes.result).toMatchObject({ changes: [], cursor: '0' });
      const page = await (await from(grace, `/inbox?personId=${ada.personId}`, { headers })).text();
      expect(page).not.toContain('Only Ada');
    }
    // An id in the address or the body of a call is no part of any operation, so it is refused.
    const inAddress = await from(grace, `${API_PATH}/v1/inbox?personId=${ada.personId}`);
    expect(inAddress.status).toBe(400);
    const inBody = await rpc(grace, 'inbox.list', { personId: ada.personId });
    expect(inBody.error?.data.weftCode).toBe('InvalidParams');
  });

  test('each write only their own records, however the request names the other', async () => {
    const ada = await signIn();
    const grace = await signIn();
    await capture(ada, 'Only Ada');

    const viaAction = await sendForm(
      grace,
      { ...captureForm(grace, 'From Grace'), personId: ada.personId, person: ada.personId },
      naming(ada),
    );
    expect(viaAction.status).toBe(200);
    const viaCall = await rpc(
      grace,
      'inbox.capture',
      { id: newId(), text: 'Also Grace' },
      naming(ada),
    );
    expect(viaCall.error).toBeUndefined();

    expect(await textsOf(ada)).toEqual(['Only Ada']);
    expect(await textsOf(grace)).toEqual(['From Grace', 'Also Grace']);
  });

  test('a page drawn for one person reads and writes nothing once another has signed in', async () => {
    const ada = await signIn();
    const grace = await signIn();
    // Ada's page is still open. The browser's one session now belongs to Grace.
    const left = pageFor(ada, [], grace);
    expect(await sessionChangeOf(left.call('inbox.list', {}))).toBe('someone-else');
    expect(
      await sessionChangeOf(
        left.call('inbox.capture', { id: newId(), text: 'Typed on Ada’s page' }),
      ),
    ).toBe('someone-else');
    expect(await sessionChangeOf(left.call('settings.update', { appearance: 'dark' }))).toBe(
      'someone-else',
    );
    expect(await sessionChangeOf(changeSubscription(left, 0).connect())).toBe('someone-else');
    // The form the page has without its script, which carries the person it was drawn for.
    const text = 'Typed on Ada’s page';
    const form = await sendForm(grace, await drawnForm(ada, text));
    expect(form.status).toBe(409);
    const answer = await form.text();
    expect(answer).toContain(`value="${text}"`);
    expect(answer).toContain(`You’re signed in as ${grace.name} now, so that wasn’t saved.`);

    for (const person of [ada, grace]) {
      expect(await inboxOf(person)).toMatchObject({ items: [], version: 0 });
    }
  });

  test('a page whose session has ended is told so, whatever it calls', async () => {
    const left = pageFor(await signIn(), [], null);
    for (const call of [
      left.call('inbox.capture', { id: newId(), text: 'Typed after the end' }),
      changeSubscription(left, 0).connect(),
    ]) {
      expect(await sessionChangeOf(call)).toBe('signed-out');
    }
  });

  test("the first person's live feed never carries the second person's writes", async () => {
    const ada = await signIn();
    const grace = await signIn();
    const messages: unknown[] = [];
    const feed = createSubscription<unknown>(
      pageFor(ada),
      'changes.subscribe',
      { fromCursor: '0' },
      (message) => {
        messages.push(message);
      },
    );
    const following = feed.connect().catch(() => {});
    await capture(grace, 'From Grace');
    const mine = await capture(ada, 'From Ada');
    await within(() => (messages.length > 0 ? true : undefined));
    feed.dispose();
    await following;
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ type: 'change', change: { id: mine, version: 1 } });
  });
});

describe('the live feed, through the page’s own client', () => {
  test('a capture made in one tab reaches another open tab within one second', async () => {
    const ada = await signIn();
    await capture(ada, 'Already there');
    const tab = pageFor(ada);
    const reads = new QueryObserver<z.infer<(typeof catalog)['inbox.list']['output']>>(tab.cache, {
      queryKey: tab.key('inbox.list', {}),
      queryFn: async ({ signal }) =>
        catalog['inbox.list'].output.parse(await tab.call('inbox.list', {}, signal)),
      staleTime: Infinity,
      retry: false,
    });
    const stop = reads.subscribe(() => {});
    const first = await within(() => reads.getCurrentResult().data);
    expect(first.value.items.map((item) => item.text)).toEqual(['Already there']);

    const following = changeSubscription(tab, first.value.version)
      .connect()
      .catch(() => {});
    // Give the stream time to open, so the capture below is a live event and not a replayed one.
    await new Promise((resolve) => setTimeout(resolve, 50));

    const otherTab = await from(ada, `${API_PATH}/v1/inbox/${newId()}`, {
      method: 'PUT',
      headers: { 'content-type': JSON_BODY },
      body: JSON.stringify({ text: 'From the phone' }),
    });
    expect(otherTab.status).toBe(200);
    const arrived = await within(() => {
      const items = reads.getCurrentResult().data?.items ?? [];
      return items.some((item) => item.text === 'From the phone') ? items : undefined;
    });
    expect(arrived.milliseconds).toBeLessThan(1000);
    expect(arrived.value.map((item) => item.text)).toEqual(['Already there', 'From the phone']);

    stop();
    tab.dispose();
    await following;
  });

  test('a tab that reconnects asks from the last event it saw and gets each later event once', async () => {
    const ada = await signIn();
    const seen: Headers[] = [];
    const tab = pageFor(ada, seen);
    const events: Array<{ version: number }> = [];
    const feed = createSubscription<unknown>(
      tab,
      'changes.subscribe',
      { fromCursor: '0' },
      (message) => {
        void applyFeedEvent(tab, message);
        const event = changeEventSchema.parse(message);
        events.push({ version: event.change.version });
      },
    );

    await capture(ada, 'One');
    await capture(ada, 'Two');
    let following = feed.connect().catch(() => {});
    await within(() => (events.length === 2 ? true : undefined));
    expect(seen.at(-1)?.get('last-event-id')).toBeNull();

    // The tab sleeps: connecting again cuts the old stream first. Two writes happen meanwhile.
    await capture(ada, 'Three');
    await within(() => (events.length === 3 ? true : undefined));
    const before = seen.length;
    following = feed.connect().catch(() => {});
    await capture(ada, 'Four');
    await within(() => (events.length === 4 ? true : undefined));
    // Long enough for a replayed copy of an earlier event to have arrived, had one been sent.
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(seen.slice(before).map((headers) => headers.get('last-event-id'))).toEqual(['3']);
    expect(events.map((event) => event.version)).toEqual([1, 2, 3, 4]);
    tab.dispose();
    await following;
  });
});

describe('what happens to a capture', () => {
  test('from the Inbox to Done and back, with what is seeded shown to its own person only', async () => {
    const ada = await signIn();
    const bea = await signIn();
    const [waiting, , dropped] = await seed(ada, [
      { text: 'Fix the gate', draft: { stage: 'Details' } },
      { text: 'Book the hall', closed: { state: 'clarified', at: '2026-11-09T10:00:00.000Z' } },
      { text: 'Learn the harp', note: 'one day', closed: { state: 'discarded' } },
    ]);
    if (waiting === undefined || dropped === undefined) throw new Error('Nothing was seeded');
    expect(await textsOf(ada)).toEqual(['Fix the gate']);
    expect((await rpc(ada, 'inbox.count', {})).result).toMatchObject({
      unprocessed: 1,
      drafts: 1,
      lastClarifiedAt: '2026-11-09T10:00:00.000Z',
    });

    const ticked = await rpc(ada, 'inbox.complete', { id: waiting.id, version: waiting.version });
    expect(ticked.result?.['item']).toMatchObject({ id: waiting.id, state: 'done' });
    const done = (await rpc(ada, 'done.list', {})).result;
    expect(done).toMatchObject({ total: 2, items: [{ text: 'Fix the gate' }, {}] });

    const restored = await rpc(ada, 'inbox.restore', { id: dropped.id, version: dropped.version });
    expect(restored.result?.['item']).toMatchObject({ state: 'unprocessed', note: 'one day' });
    expect(await textsOf(ada)).toEqual(['Learn the harp']);
    expect((await rpc(ada, 'history.list', { query: 'GATE' })).result).toMatchObject({
      total: 2,
      items: [{ id: waiting.id }],
    });

    for (const [name, record] of [
      ['inbox.complete', dropped],
      ['inbox.reopen', waiting],
      ['inbox.restore', dropped],
      ['inbox.get', waiting],
    ] as const) {
      const theirs = await rpc(bea, name, {
        id: record.id,
        ...(name === 'inbox.get' ? {} : { version: record.version }),
      });
      expect([name, theirs.error?.data.weftCode]).toEqual([name, 'NotFound']);
    }
    expect((await rpc(bea, 'history.list', {})).result).toMatchObject({ items: [], total: 0 });
  });

  test('refreshes the count and every list another tab shows', async () => {
    const ada = await signIn();
    const [item] = await seed(ada, [{ text: 'Fix the gate' }]);
    if (item === undefined) throw new Error('Nothing was seeded');
    const tab = pageFor(ada);
    // Queries that something watches, as a page's are, which is what makes them fetch again.
    const shown = (['inbox.list', 'inbox.count', 'done.list', 'history.list'] as const).map(
      (name) => {
        const query = new QueryObserver(tab.cache, {
          queryKey: tab.key(name, {}),
          queryFn: async ({ signal }) => JSON.stringify(await tab.call(name, {}, signal)),
          staleTime: Infinity,
          retry: false,
        });
        return { query, stop: query.subscribe(() => {}) };
      },
    );
    const answers = () => shown.map(({ query }) => query.getCurrentResult().data ?? '');
    await within(() => (answers().every((answer) => answer !== '') ? true : undefined));

    const following = changeSubscription(tab, item.version)
      .connect()
      .catch(() => {});
    // Give the stream time to open, so the change below is a live event and not a replayed one.
    await new Promise((resolve) => setTimeout(resolve, 50));
    await rpc(ada, 'inbox.complete', { id: item.id, version: item.version });
    await within(() => {
      const [inbox = '', count = '', done = '', history = ''] = answers();
      const refreshed =
        inbox.includes('"items":[]') &&
        count.includes('"unprocessed":0') &&
        done.includes('Fix the gate') &&
        history.includes('Fix the gate');
      return refreshed ? true : undefined;
    });

    for (const { stop } of shown) stop();
    tab.dispose();
    await following;
  });
});

describe('a tab whose place the feed no longer holds', () => {
  test('is told to reload by the published client, and refetches everything it shows', async () => {
    const ada = await signIn();
    await capture(ada, 'Kept');
    const tab = pageFor(ada);
    const fetched = { 'inbox.list': 0, 'settings.get': 0 };
    const stops = (['inbox.list', 'settings.get'] as const).map((name) =>
      new QueryObserver(tab.cache, {
        queryKey: tab.key(name, {}),
        queryFn: ({ signal }) => {
          fetched[name] += 1;
          return tab.call(name, {}, signal);
        },
        staleTime: Infinity,
        retry: false,
      }).subscribe(() => {}),
    );
    await within(() => (tab.cache.isFetching() === 0 ? true : undefined));
    expect(fetched).toEqual({ 'inbox.list': 1, 'settings.get': 1 });

    // A place ahead of anything written is one the feed cannot continue from, like one it dropped.
    const messages: unknown[] = [];
    const outcomes: string[] = [];
    const feed = createSubscription<unknown>(
      tab,
      'changes.subscribe',
      { fromCursor: '999' },
      (message) => {
        messages.push(message);
        void applyFeedEvent(tab, message).then((outcome) => outcomes.push(outcome));
      },
    );
    const following = feed.connect().catch(() => {});
    // Everything on screen is fetched again: the settings too, which no capture would refetch.
    await within(() =>
      fetched['settings.get'] === 2 && fetched['inbox.list'] >= 2 ? true : undefined,
    );

    // The reload comes first, then the rows the feed still holds, from the place the reload names.
    await within(() => (outcomes.length === 2 ? true : undefined));
    expect(outcomes.toSorted()).toEqual(['change', 'reload']);
    expect(messages[0]).toMatchObject({ kind: 'reload', type: 'reload', cursor: '0' });
    expect(messages[1]).toMatchObject({ type: 'change', change: { version: 1 } });
    // The tab carries on from there, so the next write reaches it once.
    await capture(ada, 'After the reload');
    await within(() => (outcomes.length === 3 ? true : undefined));
    expect(messages[2]).toMatchObject({ type: 'change', change: { version: 2 } });
    expect(fetched['settings.get']).toBe(2);

    for (const stop of stops) stop();
    tab.dispose();
    await following;
  });
});

describe('the address a request is sent to', () => {
  test.each([
    ['another name pointed at the server', 'http://attacker.test'],
    ['another checkout’s name', 'http://other.barnegat.localhost'],
  ])('%s is refused', async (_label, address) => {
    for (const path of ['/', '/health']) {
      const response = await development.request(path, { address });
      expect(response.status).toBe(421);
      expect(await response.text()).toBe('{"error":"unrecognized_host"}');
    }
  });

  test.each([
    ['the loopback address', 'http://127.0.0.1:6368'],
    ['localhost', 'http://localhost:6368'],
  ])(
    '%s answers the health check and sends a page to the public address',
    async (_label, address) => {
      expect((await development.request('/health', { address })).status).toBe(200);
      const page = await development.request('/inbox', {
        address,
        headers: { accept: 'text/html' },
      });
      expect(page.status).toBe(307);
      expect(page.headers.get('location')).toBe('https://main.barnegat.localhost/inbox');
    },
  );

  test('a signed-in person is still refused at a name the server does not answer to', async () => {
    const ada = await signIn();
    await capture(ada, 'Private');
    const response = await from(ada, `${API_PATH}/v1/inbox`, { address: 'http://attacker.test' });
    expect(response.status).toBe(421);
    expect(await response.text()).not.toContain('Private');
  });
});

describe('a write from another site', () => {
  const writes: Array<[string, string, string, (id: string, person: SignedIn) => string]> = [
    [
      'a call',
      `${API_PATH}/jsonrpc`,
      JSON_BODY,
      (id) =>
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'inbox.capture',
          params: { id, text: 'Forged' },
        }),
    ],
    [
      'a REST write',
      `${API_PATH}/v1/inbox/${newId()}`,
      JSON_BODY,
      () => JSON.stringify({ text: 'Forged' }),
    ],
    [
      'a form',
      '/inbox',
      FORM,
      (id, ada) => new URLSearchParams(captureForm(ada, 'Forged', id)).toString(),
    ],
  ];

  test.each(writes)('%s is refused and changes nothing', async (_label, path, type, body) => {
    const ada = await signIn();
    for (const origin of [
      'https://attacker.test',
      'http://other.barnegat.localhost',
      'null',
      undefined,
    ]) {
      const response = await development.request(path, {
        method: path.includes('/v1/') ? 'PUT' : 'POST',
        headers: {
          cookie: ada.cookie,
          'content-type': type,
          ...(origin === undefined ? {} : { origin }),
        },
        body: body(newId(), ada),
      });
      expect(response.status).toBe(403);
      expect(await response.text()).toBe('{"error":"cross_origin"}');
    }
    expect(await inboxOf(ada)).toMatchObject({ items: [], version: 0 });
  });

  test('cannot sign anyone in or out', async () => {
    const before = await development.directory('SELECT id FROM people');
    for (const path of [DEVELOPMENT_SIGN_IN_PATH, DEVELOPMENT_SIGN_OUT_PATH]) {
      const response = await development.request(path, {
        method: 'POST',
        headers: { 'content-type': FORM, origin: 'https://attacker.test' },
        body: new URLSearchParams({ displayName: 'Forged' }).toString(),
      });
      expect(response.status).toBe(403);
      expect(response.headers.get('set-cookie')).toBeNull();
    }
    expect(await development.directory('SELECT id FROM people')).toEqual(before);
  });

  test('a read from another site is answered, since it changes nothing and carries no cookie', async () => {
    const response = await development.request('/', {
      headers: { origin: 'https://attacker.test' },
    });
    expect(response.status).toBe(200);
  });
});

describe('what search engines and link previews are told', () => {
  test('the signed-out home page in production may be indexed, at its public address', async () => {
    const response = await production.request('/?from=somewhere', DOCUMENT);
    expect(response.status).toBe(200);
    const { titles, canonical, tags } = await headOf(response);
    expect(titles).toEqual(['Barnegat']);
    expect(canonical).toEqual(['https://tasks.example.test/']);
    expect(tags['robots']).toBeUndefined();
    expect(tags).toMatchObject({
      description: ['A personal Getting Things Done app.'],
      'og:type': ['website'],
      'og:site_name': ['Barnegat'],
      'og:title': ['Barnegat'],
      'og:description': ['A personal Getting Things Done app.'],
      'og:url': ['https://tasks.example.test/'],
    });
  });

  test('the signed-out page drawn at a private address may not be', async () => {
    for (const path of ['/inbox', '/more', '/settings', '/settings/general']) {
      const response = await production.request(path, DOCUMENT);
      expect(response.status).toBe(401);
      const { titles, canonical, tags } = await headOf(response);
      expect(titles).toEqual(['Barnegat']);
      expect(tags['robots']).toEqual(['noindex']);
      expect(canonical).toEqual([]);
      expect(tags['og:url']).toBeUndefined();
    }
  });

  test('every page of a signed-in person has one title, and none may be indexed', async () => {
    const ada = await signIn();
    for (const [path, title] of [
      ['/', 'Home'],
      ['/inbox', 'Inbox'],
      ['/more', 'More'],
      ['/settings/general', 'General, Settings'],
      ['/settings/nothing', 'Page not found'],
      ['/nowhere', 'Page not found'],
    ] as const) {
      const { titles, canonical, tags } = await headOf(await from(ada, path, DOCUMENT));
      expect([path, titles]).toEqual([path, [title]]);
      expect([path, tags['robots']]).toEqual([path, ['noindex']]);
      expect([path, canonical]).toEqual([path, []]);
    }
  });

  test('the preview has no page that may be indexed, and its sitemap lists none', async () => {
    for (const path of ['/', '/inbox', '/more', '/settings/general', '/nowhere']) {
      const { titles, canonical, tags } = await headOf(await preview.request(path, DOCUMENT));
      expect(titles).toHaveLength(1);
      expect([path, tags['robots']]).toEqual([path, ['noindex']]);
      expect([path, canonical]).toEqual([path, []]);
    }
    const sitemap = await preview.request('/sitemap.xml');
    expect(sitemap.status).toBe(200);
    expect(await sitemap.text()).not.toContain('<loc>');
  });

  test('the production sitemap lists the home page and nothing else', async () => {
    const response = await production.request('/sitemap.xml');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/xml');
    const listed = [...(await response.text()).matchAll(/<loc>(.*?)<\/loc>/g)].map(
      ([, url]) => url,
    );
    expect(listed).toEqual(['https://tasks.example.test/']);
  });

  test('robots.txt lets crawlers read the pages, so that they see which not to index', async () => {
    const response = await production.request('/robots.txt');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/plain');
    expect(await response.text()).toBe(
      'User-agent: *\nAllow: /\n\nSitemap: https://tasks.example.test/sitemap.xml\n',
    );
  });
});

/** Every way into a person's records, and every route of the development sign-in. */
const privateRoutes: Array<[string, string]> = [
  ['GET', '/inbox'],
  ['POST', '/inbox'],
  ['GET', '/more'],
  ['GET', '/settings'],
  ['GET', '/settings/general'],
  ['GET', API_PATH],
  ['POST', `${API_PATH}/jsonrpc`],
  ['GET', `${API_PATH}/openapi.json`],
  ['GET', `${API_PATH}/openrpc.json`],
  ['GET', `${API_PATH}/asyncapi.json`],
  ['GET', `${API_PATH}/v1/health`],
  ['POST', `${API_PATH}${DEVELOPMENT_SEED_PATH}`],
  ...OPERATION_NAMES.map((name): [string, string] => [
    'GET',
    `${API_PATH}/v1/subscriptions/${name}`,
  ]),
  ...unaryEntries().map((entry): [string, string] => [
    entry.rest.method,
    `${API_PATH}${entry.rest.path.replace(':id', newId())}`,
  ]),
];

const signInRoutes: Array<[string, string]> = [
  ['GET', DEVELOPMENT_SIGN_IN_PATH],
  ['POST', DEVELOPMENT_SIGN_IN_PATH],
  ['POST', DEVELOPMENT_SIGN_OUT_PATH],
];

function refusalsOf(worker: TestWorker) {
  /** A request as a browser on the Worker's own pages would send it, with a forged cookie. */
  const send = (method: string, path: string, cookie: string | undefined) =>
    worker.request(path, {
      method,
      headers: {
        ...(method === 'GET' ? {} : { origin: worker.address, 'content-type': JSON_BODY }),
        ...(cookie === undefined ? {} : { cookie }),
      },
      ...(method === 'GET'
        ? {}
        : { body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'inbox.list', params: {} }) }),
    });

  test('answers its health check with its commit', async () => {
    const response = await worker.request('/health');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: 'ok',
      commit: TEST_COMMIT,
      environment: 'production',
    });
  });

  test('shows the signed-out page, with nowhere to sign in', async () => {
    const response = await worker.request('/');
    expect(response.status).toBe(200);
    const page = await response.text();
    expect(page).toContain('You’re signed out.');
    expect(page).not.toContain('sign-in');
    expect(page).not.toContain('/development');
    expect(page).not.toContain('/inbox');
  });

  test.each(privateRoutes)('refuses %s %s', async (method, path) => {
    for (const cookie of [undefined, `${DEVELOPMENT_SESSION_COOKIE}=${newId()}`]) {
      const response = await send(method, path, cookie);
      expect(response.status).toBe(401);
      if (path.startsWith(API_PATH)) expect(await response.text()).toBe('{"error":"unauthorized"}');
    }
  });

  test.each(signInRoutes)('has no development sign-in at %s %s', async (method, path) => {
    const response = await send(method, path, undefined);
    expect(response.status).toBe(404);
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  test('answers nothing at a name that is not its own', async () => {
    for (const address of [
      'http://127.0.0.1',
      'http://localhost',
      'https://barnegat.example.workers.dev',
    ]) {
      expect((await worker.request('/health', { address })).status).toBe(421);
    }
  });
}

describe('the production Worker', () => {
  refusalsOf(production);

  test('is built without the development sign-in or seeding', async () => {
    const bundle = await readFile(productionBuild.worker, 'utf8');
    expect(developmentMarkersIn(bundle)).toEqual([]);
    expect(bundle).not.toContain('Development sign-in');
  });

  test('the same search finds both in the development Worker', async () => {
    // So an empty result above means they are absent, not that the search is blind.
    const bundle = await readFile(developmentBuild.worker, 'utf8');
    expect(developmentMarkersIn(bundle)).toEqual([
      'development-sign-in',
      DEVELOPMENT_SESSION_COOKIE,
      DEVELOPMENT_SIGN_IN_PATH,
      DEVELOPMENT_SEED_PATH,
    ]);
  });

  test('is configured with its production settings and bindings', async () => {
    const configuration = z
      .looseObject({
        main: z.string(),
        env: z.record(z.string(), z.looseObject({ vars: z.record(z.string(), z.string()) })),
      })
      .parse(JSON.parse(await readFile(productionBuild.configuration, 'utf8')));
    expect(configuration.main).toBe('worker/worker.js');
    for (const environment of ['preview', 'production']) {
      expect(configuration.env[environment]?.vars).toMatchObject({
        ENVIRONMENT: environment,
        COMMIT: TEST_COMMIT,
      });
    }
  });
});

describe('the development Worker, deployed to production by mistake', () => {
  // The sign-in is in the bundle here, and still answers nobody.
  refusalsOf(misdeployed);
});
