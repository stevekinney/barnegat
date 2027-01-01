// The journey through the application's own shell, against a running development server.
import type { Browser, Locator, Page } from '@playwright/test';

import { CAPTURE_ID_AND_PERSON_FIELD } from '../../src/browser/capture-form.ts';
import {
  WIDTHS,
  capture,
  captureButton,
  expect,
  inboxTitles,
  open,
  pageAlert,
  signIn,
  started,
  test,
} from './application.ts';

const main = (page: Page) => page.getByRole('navigation', { name: 'Main' });
const field = (page: Page) => page.getByRole('textbox', { name: 'Capture a task' });
const send = (page: Page) => captureButton(page).click();

/** Signs out in a tab of its own, which ends the browser's one session. */
async function signOutElsewhere(page: Page): Promise<void> {
  const other = await page.context().newPage();
  await open(other, '/');
  await other.getByRole('button', { name: 'Sign out' }).click();
  await expect(other.getByRole('heading', { level: 1 })).toHaveText('You’re signed out.');
  await other.close();
}

/** A control that can't be used, drawn at half strength as the design draws every one of them. */
async function expectDimmed(control: Locator): Promise<void> {
  await expect(control).toBeDisabled();
  await expect(control).toHaveCSS('opacity', '0.5');
}

/** The control has stopped, and the notice on the page is the reason a screen reader is given. */
async function expectStopped(control: Locator, reason: string): Promise<void> {
  await expectDimmed(control);
  await expect(control).toHaveAccessibleDescription(new RegExp(reason));
  await expect(control).toHaveAttribute('title', new RegExp(reason));
}

/** The words are always there for a screen reader, so being in the page isn't being seen. */
const expectCapturedToBeSeen = async (page: Page) => {
  await expect
    .poll(async () => {
      const box = await page.getByText('Captured “Water the plants”.').boundingBox();
      return box?.width ?? 0;
    })
    .toBeGreaterThan(100);
};

/** Stops the page from reading its list, and nothing else. */
const refuseTheList = (page: Page) =>
  page.route('**/api/jsonrpc', (route) =>
    route.request().postData()?.includes('inbox.list') === true ? route.abort() : route.continue(),
  );

for (const [name, viewport] of Object.entries(WIDTHS)) {
  test(`at ${viewport.width} pixels the navigation shows what exists, and every link answers`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await signIn(page);
    await open(page, '/');
    // One navigation at a time: the sidebar, or the tabs on a phone.
    await expect(main(page)).toHaveCount(1);
    const links = main(page).getByRole('link');
    await expect(links).toHaveText(
      name === 'phone'
        ? ['Home', 'Inbox', 'More']
        : ['Barnegat', 'Home', /^\s*Inbox\s+0\s+unprocessed\s*$/, 'Settings'],
    );
    await expect(main(page).locator('[aria-current="page"]')).toHaveText('Home');

    const addresses = new Set<string>();
    for (const path of ['/', '/inbox', '/history', '/more', '/settings/general']) {
      await open(page, path);
      for (const href of await page
        .locator('a[href]')
        .evaluateAll((found) => found.map((link) => link.getAttribute('href') ?? ''))) {
        if (href.startsWith('/')) addresses.add(href);
      }
    }
    expect([...addresses].toSorted()).toEqual([
      '/',
      '/history',
      '/inbox',
      '/inbox?show=done',
      '/more',
      '/settings',
    ]);
    for (const address of addresses) {
      expect((await page.request.get(address)).status(), address).toBe(200);
    }
  });
}

test('every view opens from the navigation without loading the page again', async ({ page }) => {
  await signIn(page);
  await page.evaluate(() => Object.assign(globalThis, { stayed: true }));
  for (const [link, path, heading] of [
    ['Home', '/', 'Home'],
    ['Settings', '/settings/general', 'Settings'],
    ['Inbox', '/inbox', 'Inbox'],
    ['Barnegat', '/inbox', 'Inbox'],
  ] as const) {
    await main(page).getByRole('link', { name: link }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
    expect(new URL(page.url()).pathname).toBe(path);
  }
  expect(await page.evaluate(() => 'stayed' in globalThis)).toBe(true);
});

test('on a phone, Settings opens from the More page, and More stays the open tab', async ({
  page,
}) => {
  await page.setViewportSize(WIDTHS.phone);
  await signIn(page);
  await main(page).getByRole('link', { name: 'More' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('More');
  await expect(main(page).locator('[aria-current="page"]')).toHaveText('More');
  await page.getByRole('main').getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Settings');
  await expect(main(page).locator('[aria-current="page"]')).toHaveCount(0);
  const colorOf = (name: string) =>
    main(page)
      .getByRole('link', { name })
      .evaluate((link) => getComputedStyle(link).color);
  expect(await colorOf('More')).not.toBe(await colorOf('Home'));
});

test('a capture reaches the count, here and in another open tab', async ({ page, context }) => {
  await signIn(page);
  const inbox = main(page).getByRole('link', { name: 'Inbox' });
  await expect(inbox).toHaveAccessibleName('Inbox 0 unprocessed');
  const other = await context.newPage();
  await open(other, '/');
  const waiting = other.getByRole('main').getByRole('link');
  await expect(waiting).toHaveText('Inbox is clear');
  await capture(page, 'Return the library books');
  await capture(page, 'Call the dentist');
  await expect(inbox).toHaveAccessibleName('Inbox 2 unprocessed');
  await expect(main(other).getByRole('link', { name: 'Inbox' })).toHaveAccessibleName(
    'Inbox 2 unprocessed',
  );
  await expect(waiting).toHaveText('2 captures in the Inbox');
});

/** The Inbox of whoever `page` is signed in as, in a browser that runs no scripts. */
async function withoutScripts(page: Page, browser: Browser) {
  const plain = await browser.newContext({
    storageState: await page.context().storageState(),
    javaScriptEnabled: false,
    ignoreHTTPSErrors: true,
    baseURL: new URL(page.url()).origin,
  });
  const form = await plain.newPage();
  const sent: URLSearchParams[] = [];
  form.on('request', (request) => {
    if (request.method() === 'POST') sent.push(new URLSearchParams(request.postData() ?? ''));
  });
  await form.goto('/inbox');
  return { form, sent, close: () => plain.close() };
}

test.describe('the capture form without JavaScript', () => {
  const words = 'Written with no script';

  for (const [way, submit] of [
    ['pressing Capture', send],
    ['pressing Enter in the field', (form: Page) => field(form).press('Enter')],
  ] as const) {
    test(`${way} saves the words, once for one form`, async ({ page, browser }) => {
      await signIn(page);
      const { form, sent, close } = await withoutScripts(page, browser);
      await field(form).fill(words);
      await submit(form);
      await expect(inboxTitles(form)).toHaveText(words);
      // The browser sends the same form again.
      await form.reload();
      await expect(inboxTitles(form)).toHaveText(words);
      expect(sent).toHaveLength(2);
      expect(sent[1]?.toString()).toBe(sent[0]?.toString());
      // The words, and the one value the button carries.
      expect([...(sent[0]?.keys() ?? [])]).toEqual(['text', CAPTURE_ID_AND_PERSON_FIELD]);
      await close();
    });

    test(`${way} on someone else’s page saves nothing, and hands the words back`, async ({
      page,
      browser,
    }) => {
      await signIn(page);
      const { form, close } = await withoutScripts(page, browser);
      await field(form).fill(words);
      // Another tab of the same browser signs in as someone else.
      const second = `Browser test ${crypto.randomUUID()}`;
      const other = await form.context().newPage();
      await other.goto('/development/sign-in');
      await other.locator('input[name="displayName"]').fill(second);
      await other.locator('input[name="displayName"]').press('Enter');
      await other.waitForURL('**/inbox');

      const answered = form.waitForResponse((response) => response.request().method() === 'POST');
      await submit(form);
      expect((await answered).status()).toBe(409);
      await expect(form.getByText(`You’re signed in as ${second} now`)).toBeVisible();
      await expect(field(form)).toHaveValue(words);
      await expect(form.getByRole('heading', { name: 'Your Inbox is clear' })).toBeVisible();
      // The page is the second person's now, so sending it again is their own choice.
      await submit(form);
      await expect(inboxTitles(form)).toHaveText(words);
      await open(page, '/inbox');
      await expect(page.getByRole('heading', { name: 'Your Inbox is clear' })).toBeVisible();
      await close();
    });
  }
});

test.describe('a page left open while the session changes in another tab', () => {
  // The browser itself logs the calls that are refused.
  test.use({ quiet: undefined });

  test('to someone else, shows their frame and their records from the next link on', async ({
    page,
    context,
  }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await signIn(page);
    await capture(page, 'Only the first person');
    const other = await context.newPage();
    const second = await signIn(other);
    await open(other, '/settings/general');
    await other.getByRole('radio', { name: 'Dark' }).click();
    await expect(other.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();

    await main(page).getByRole('link', { name: 'Home' }).click();
    await expect(page.getByText(`Signed in as ${second}.`)).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const inbox = main(page).getByRole('link', { name: 'Inbox' });
    await expect(inbox).toHaveAccessibleName('Inbox 0 unprocessed');
    await inbox.click();
    await expect(page.getByRole('heading', { name: 'Your Inbox is clear' })).toBeVisible();
    // The frame's own feed and the form are the second person's as well.
    await capture(page, 'From the second person');
    await expect(inbox).toHaveAccessibleName('Inbox 1 unprocessed');
    await open(other, '/inbox');
    await expect(inboxTitles(other)).toHaveText('From the second person');
  });

  test('to nobody, shows the signed-out page from the next link on', async ({ page }) => {
    await signIn(page);
    await open(page, '/settings/general');
    await page.getByRole('radio', { name: 'Dark' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
    await signOutElsewhere(page);
    await main(page).getByRole('link', { name: 'Home' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('You’re signed out.');
    await expect(main(page)).toHaveCount(0);
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', /./);
  });

  test('to someone else, saves nothing typed on it in their Inbox', async ({ page, context }) => {
    await signIn(page);
    const other = await context.newPage();
    const second = await signIn(other);
    await field(page).fill('Typed by the first person');
    await send(page);
    await expect(pageAlert(page)).toContainText('Someone else signed in');
    // Another press could only be refused again, so there is nothing left to press but the way on.
    await expect(field(page)).toHaveValue('Typed by the first person');
    await expectStopped(field(page), 'Nothing more can be saved here.');
    await expectStopped(captureButton(page), 'Nothing more can be saved here.');
    await expect(page.getByRole('link', { name: 'Reload the page' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Your Inbox is clear' })).toBeVisible();
    await started(page);
    await expect(field(page)).toHaveValue('');
    await open(page, '/');
    await expect(page.getByText(`Signed in as ${second}.`)).toBeVisible();
  });

  test('to someone else, changes none of their settings', async ({ page, context }) => {
    await signIn(page);
    await open(page, '/settings/general');
    const other = await context.newPage();
    await signIn(other);
    await page.getByRole('radio', { name: 'Dark' }).click();
    const alert = pageAlert(page).filter({ hasText: 'Someone else signed in' });
    await expect(alert).toContainText('That change wasn’t saved. Nothing more can be saved here.');
    await expect(page.getByRole('radio', { name: 'System' })).toBeChecked();
    for (const position of await page.getByRole('radio').all()) await expectDimmed(position);
    await alert.getByRole('link', { name: 'Reload the page' }).click();
    await started(page);
    await expect(page.getByRole('radio', { name: 'System' })).toBeChecked();
    await expect(pageAlert(page)).toHaveCount(0);
  });

  test('to nobody, says so on Settings when a pick can’t be saved', async ({ page }) => {
    await signIn(page);
    await open(page, '/settings/general');
    await signOutElsewhere(page);
    await page.getByRole('radio', { name: 'Dark' }).click();
    const alert = pageAlert(page).filter({ hasText: 'Your session ended' });
    await expect(alert).toContainText('That change wasn’t saved. Sign in again to keep working.');
    await expect(alert.getByRole('link', { name: 'Sign in again' })).toBeFocused();
    await expect(page.getByRole('radiogroup')).toHaveAccessibleDescription(/Sign in again/);
    for (const position of await page.getByRole('radio').all()) await expectDimmed(position);
    // The connection is fine and another try can't help, so the row says neither. It shows what
    // is saved.
    await expect(page.getByRole('radio', { name: 'System' })).toBeChecked();
    await expect(page.getByText('Couldn’t save this')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  });

  test('to nobody, stops offering a pick that had already failed to save', async ({
    page,
    context,
  }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await signIn(page);
    await open(page, '/settings/general');
    const other = await context.newPage();
    await open(other, '/settings/general');
    // The pick never reaches the server, and by the next read the session is gone.
    await page.route('**/api/jsonrpc', (route) =>
      route.request().postData()?.includes('settings.update') === true
        ? route.abort()
        : route.fulfill({ status: 401, json: {} }),
    );
    await page.getByRole('radio', { name: 'Dark' }).click();
    await expect(page.getByText('Couldn’t save this')).toBeVisible();
    await page.getByRole('button', { name: 'Try again' }).focus();
    await other.getByRole('radio', { name: 'Light' }).click();

    const alert = pageAlert(page);
    await expect(alert).toContainText('Your session ended');
    await expect(alert).toContainText('That change wasn’t saved. Sign in again to keep working.');
    await expect(page.getByText('Couldn’t save this')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
    await expect(page.getByRole('radio', { name: 'System' })).toBeChecked();
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'dark');
    await expect(alert.getByRole('link', { name: 'Sign in again' })).toBeFocused();
  });

  test('to nobody, keeps what was typed until the person is back', async ({ page }) => {
    const name = await signIn(page);
    await signOutElsewhere(page);
    await field(page).fill('Water the plants');
    await field(page).press('Enter');
    const alert = pageAlert(page);
    await expect(alert).toContainText('Your session ended');
    await expect(alert).toContainText('What you typed is kept on this device until you’re back.');
    await expect(field(page)).toHaveValue('Water the plants');
    await expectStopped(field(page), 'Sign in again to save.');
    await expectStopped(captureButton(page), 'Sign in again to save.');
    await expect(alert.getByRole('link', { name: 'Sign in again' })).toBeFocused();

    await page.getByRole('link', { name: 'Sign in again' }).click();
    await page.getByRole('link', { name: 'Development sign-in' }).click();
    await page.getByRole('button', { name: `Sign in as ${name}`, exact: true }).click();
    await started(page);
    await expect(field(page)).toHaveValue('Water the plants');
    await send(page);
    await expect(inboxTitles(page)).toHaveText('Water the plants');
  });

  test('to nobody and back, stops the form only for as long as that lasts', async ({
    page,
    context,
  }) => {
    await signIn(page);
    const other = await context.newPage();
    await open(other, '/inbox');
    // The feed says there is something new, and the page is refused when it reads it.
    await page.route('**/api/jsonrpc', (route) =>
      route.request().postData()?.includes('inbox.list') === true
        ? route.fulfill({ status: 401, json: {} })
        : route.continue(),
    );
    await field(page).fill('Half a thought');
    await capture(other, 'From another tab');
    await expect(pageAlert(page)).toContainText('What you typed is kept on this device');
    await expect(field(page)).toBeDisabled();
    await expect(page.getByRole('link', { name: 'Sign in again' })).toBeFocused();

    await page.unroute('**/api/jsonrpc');
    await capture(other, 'And another');
    await expect(inboxTitles(page).filter({ hasText: 'And another' })).toBeVisible();
    await expect(pageAlert(page)).toHaveCount(0);
    await expect(field(page)).toHaveValue('Half a thought');
    await send(page);
    await expect(inboxTitles(page).filter({ hasText: 'Half a thought' })).toBeVisible();
    // It is saved, so it isn't handed back as if it had been lost.
    await open(page, '/inbox');
    await expect(inboxTitles(page).filter({ hasText: 'Half a thought' })).toBeVisible();
    await expect(field(page)).toHaveValue('');
  });

  test('to nobody and back after a refused capture, lets the form work again', async ({
    page,
    context,
  }) => {
    await signIn(page);
    const other = await context.newPage();
    await open(other, '/inbox');
    await capture(other, 'Already here');
    const hint = page.getByText('Check a task to mark it done.');
    await expect(hint).toBeVisible();
    // Only the save is refused, so nothing but another save would say the session is back.
    await page.route('**/api/jsonrpc', (route) =>
      route.request().postData()?.includes('inbox.capture') === true
        ? route.fulfill({ status: 401, json: {} })
        : route.continue(),
    );
    await field(page).fill('Half a thought');
    await field(page).press('Enter');
    await expect(pageAlert(page)).toContainText('Your session ended');
    await expect(field(page)).toBeDisabled();
    // No box works now, so nothing says to check one.
    await expect(hint).toHaveCount(0);

    await page.unroute('**/api/jsonrpc');
    await capture(other, 'From another tab');
    await expect(inboxTitles(page).filter({ hasText: 'From another tab' })).toBeVisible();
    await expect(pageAlert(page)).toHaveCount(0);
    await expect(hint).toBeVisible();
    await expect(field(page)).toHaveValue('Half a thought');
    await send(page);
    await expect(inboxTitles(page).filter({ hasText: 'Half a thought' })).toBeVisible();
  });

  test('to nobody, says so in one bordered line on a wide page, as the design does', async ({
    page,
  }) => {
    await signIn(page);
    await signOutElsewhere(page);
    await field(page).fill('Water the plants');
    await send(page);
    const alert = pageAlert(page);
    const link = alert.getByRole('link', { name: 'Sign in again' });
    await expect(alert).toContainText('Your session ended');
    for (const [viewport, lines] of [
      [WIDTHS.desktop, 1],
      [WIDTHS.phone, 3],
    ] as const) {
      await page.setViewportSize(viewport);
      const notice = await alert.evaluate((element) => {
        const style = getComputedStyle(element);
        const parts = [...element.querySelectorAll('strong, span, a')];
        return {
          height: element.getBoundingClientRect().height,
          edge: style.borderTopWidth,
          edgeShows: style.borderTopColor !== style.backgroundColor,
          icons: element.querySelectorAll('svg').length,
          colors: new Set(parts.slice(0, 2).map((part) => getComputedStyle(part).color)).size,
          lines: new Set(parts.map((part) => Math.round(part.getBoundingClientRect().top / 8)))
            .size,
        };
      });
      expect(notice).toMatchObject({ edge: '1px', edgeShows: true, icons: 0, colors: 1, lines });
      if (lines === 1) expect(notice.height).toBeLessThan(50);
    }
    await expect(link).toHaveCSS('text-decoration-line', 'underline');
    // Capture is still the page's own button, at half strength.
    await expect(captureButton(page)).toHaveClass(/button-variant-primary/);
    await expect(captureButton(page)).toHaveCSS('opacity', '0.5');
    const own = await page.evaluate(() => {
      const sample = document.body.appendChild(document.createElement('i'));
      sample.style.background = 'var(--cinder-accent-solid)';
      const { backgroundColor } = getComputedStyle(sample);
      sample.remove();
      return backgroundColor;
    });
    await expect(captureButton(page)).toHaveCSS('background-color', own);
  });
});

test.describe('an Inbox that can’t be reached', () => {
  test.use({ quiet: undefined });

  test('keeps a capture that could not be saved, and saves it once on another try', async ({
    page,
  }) => {
    await signIn(page);
    // The first try is saved, and its answer is lost on the way back.
    await page.route('**/api/jsonrpc', async (route) => {
      if (route.request().postData()?.includes('inbox.capture') !== true) return route.continue();
      await route.fetch();
      return route.abort();
    });
    await field(page).fill('Water the plants');
    await field(page).press('Enter');
    const alert = pageAlert(page);
    await expect(alert).toContainText('Couldn’t capture that');
    await expect(alert).toContainText('Your text is still in the box. Nothing was added.');
    await expect(field(page)).toHaveValue('Water the plants');
    await expect(field(page)).toBeFocused();
    await page.unroute('**/api/jsonrpc');
    await page.getByRole('button', { name: 'Try again' }).press('Enter');
    await expect(pageAlert(page)).toHaveCount(0);
    await expect(field(page)).toHaveValue('');
    await expect(field(page)).toBeFocused();
    await open(page, '/inbox');
    await expect(inboxTitles(page)).toHaveText('Water the plants');
  });

  test('hands back a capture that failed after the person left the page', async ({ page }) => {
    await signIn(page);
    const left = Promise.withResolvers<void>();
    await page.route('**/api/jsonrpc', async (route) => {
      if (route.request().postData()?.includes('inbox.capture') !== true) return route.continue();
      await left.promise;
      return route.abort();
    });
    const failed = page.waitForEvent('requestfailed');
    await field(page).fill('Water the plants');
    await field(page).press('Enter');
    await main(page).getByRole('link', { name: 'Home' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Home');
    left.resolve();
    await failed;
    await page.unroute('**/api/jsonrpc');

    await main(page)
      .getByRole('link', { name: /^Inbox/ })
      .click();
    await expect(field(page)).toHaveValue('Water the plants');
    await send(page);
    await expect(inboxTitles(page)).toHaveText('Water the plants');
    await open(page, '/inbox');
    await expect(field(page)).toHaveValue('');
  });

  test('says it is saving, stays pressable, and saves a double press once', async ({ page }) => {
    await signIn(page);
    let sent = 0;
    const answer = Promise.withResolvers<void>();
    await page.route('**/api/jsonrpc', async (route) => {
      if (route.request().postData()?.includes('inbox.capture') === true) {
        sent += 1;
        await answer.promise;
      }
      await route.continue();
    });
    await field(page).fill('Water the plants');
    await captureButton(page).dblclick();
    const button = captureButton(page);
    await expect(button).toHaveAttribute('aria-busy', 'true');
    // A button that can't be pressed has to say why beside it. This one needs no reason.
    await expect(button).toBeEnabled();
    // The button draws a spinner and keeps its word, so what it is doing is said.
    await expect(page.getByRole('status').filter({ hasText: 'Saving…' })).toHaveCount(1);
    answer.resolve();
    await expect(inboxTitles(page)).toHaveText('Water the plants');
    await expect(button).not.toHaveAttribute('aria-busy');
    expect(sent).toBe(1);
  });

  test('keeps Capture and its field where they are while it saves', async ({ page }) => {
    await signIn(page);
    let answer = Promise.withResolvers<void>();
    await page.route('**/api/jsonrpc', async (route) => {
      if (route.request().postData()?.includes('inbox.capture') === true) await answer.promise;
      await route.continue();
    });
    /** Where the button, the field and the frame around them are. */
    const places = () =>
      page.locator('.capture-field').evaluate((frame) =>
        [frame, ...frame.querySelectorAll('button, input')].map((element) => {
          const { x, y, width, height } = element.getBoundingClientRect();
          return [x, y, width, height];
        }),
      );
    for (const { width, height } of Object.values(WIDTHS)) {
      await page.setViewportSize({ width, height });
      answer = Promise.withResolvers<void>();
      await field(page).fill('Water the plants');
      const resting = await places();
      await send(page);
      const saving = captureButton(page);
      await expect(saving).toHaveAttribute('aria-busy', 'true');
      // Cinder rounds the width it holds up to the next 1/64 px, which nobody can see.
      const moved = (await places())
        .flat()
        .map((edge, index) => Math.abs(edge - resting.flat()[index]!));
      expect(moved).toHaveLength(12);
      expect(Math.max(...moved), `${width}`).toBeLessThan(0.1);
      // The words and the ring before them are inside the button's own edge.
      const room = await saving.evaluate((button) => {
        const words = document.createRange();
        words.selectNodeContents(
          [...button.querySelectorAll('*')].find((part) => part.textContent.trim() === 'Capture')!,
        );
        const [edge, ink] = [button.getBoundingClientRect(), words.getBoundingClientRect()];
        const ring = Number.parseFloat(getComputedStyle(button, '::after').width);
        const gap = Number.parseFloat(getComputedStyle(button).columnGap);
        return { before: ink.left - ring - gap - edge.left, after: edge.right - ink.right };
      });
      expect(room.before, `${width}`).toBeGreaterThanOrEqual(6);
      expect(room.after, `${width}`).toBeGreaterThanOrEqual(6);
      answer.resolve();
      await expect(field(page)).toHaveValue('');
      await expect(saving).not.toHaveAttribute('aria-busy');
    }
  });

  test('says a capture was saved when the list can’t be read again to show it', async ({
    page,
  }) => {
    await signIn(page);
    await capture(page, 'There all along');
    await refuseTheList(page);
    await field(page).fill('Water the plants');
    await field(page).press('Enter');
    await expect(pageAlert(page)).toContainText('The Inbox couldn’t be refreshed.');
    await expectCapturedToBeSeen(page);
  });

  test('says its list couldn’t be loaded, and still captures', async ({ page }) => {
    await signIn(page);
    await capture(page, 'There all along');
    await open(page, '/');
    await refuseTheList(page);
    // The page's data as the server answers it when the list can't be read.
    await page.route('**/inbox', async (route) => {
      const response = await route.fetch();
      const body = await response.text();
      const without = body.replace(/(\\"waiting\\":)\d+/, '$1-1');
      expect(without).not.toBe(body);
      await route.fulfill({ response, body: without });
    });
    await main(page).getByRole('link', { name: 'Inbox' }).click();
    const alert = pageAlert(page);
    await expect(alert).toContainText('The Inbox didn’t load');
    await expect(alert).toContainText('Check your connection, then try again.');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Inbox');
    await expect(main(page)).toHaveCount(1);
    await field(page).fill('Water the plants');
    await field(page).press('Enter');
    await expectCapturedToBeSeen(page);
    await expect(field(page)).toHaveValue('');
    await expect(alert).toBeVisible();

    await page.unroute('**/api/jsonrpc');
    await page.getByRole('button', { name: 'Try again' }).press('Enter');
    await expect(inboxTitles(page).filter({ hasText: 'There all along' })).toBeVisible();
    await expect(inboxTitles(page).filter({ hasText: 'Water the plants' })).toBeVisible();
    await expect(alert).toHaveCount(0);
    await expect(field(page)).toBeFocused();
  });
});

test('the Capture button sits as far from every edge of its field', async ({ page }) => {
  await signIn(page);
  for (const viewport of Object.values(WIDTHS)) {
    await page.setViewportSize(viewport);
    const insets = await captureButton(page).evaluate((button) => {
      const frame = button.closest('.capture-field')?.getBoundingClientRect();
      const { top, right, bottom } = button.getBoundingClientRect();
      return frame && [top - frame.top, frame.right - right, frame.bottom - bottom];
    });
    // The design's 6 pixels and the field's own line.
    expect(insets, `${viewport.width}`).toEqual([7, 7, 7]);
  }
});

const background = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.body).backgroundColor);

test.describe('the theme', () => {
  test('follows the system until one is picked, and then stays picked', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await signIn(page);
    await open(page, '/settings/general');
    const appearance = page.getByRole('radiogroup', { name: 'Appearance' });
    await expect(appearance.getByRole('radio', { name: 'System' })).toBeChecked();
    const light = await background(page);
    await page.emulateMedia({ colorScheme: 'dark' });
    const dark = await background(page);
    expect(dark).not.toBe(light);

    await appearance.getByRole('radio', { name: 'Light' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    expect(await background(page)).toBe(light);
    await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
    await open(page, '/inbox');
    expect(await background(page)).toBe(light);

    await open(page, '/settings/general');
    await appearance.getByRole('radio', { name: 'System' }).click();
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', /./);
    expect(await background(page)).toBe(dark);
  });

  for (const [picked, system] of [
    ['Light', 'dark'],
    ['Dark', 'light'],
  ] as const) {
    test(`${picked} is on the first painted frame of a ${system} system, and every one after`, async ({
      page,
      browser,
    }) => {
      await page.emulateMedia({ colorScheme: system });
      await signIn(page);
      await open(page, '/settings/general');
      await page.getByRole('radio', { name: picked }).click();
      await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
      const expected = await background(page);

      // Reads the page's background at every frame, from before the document exists.
      await page.addInitScript(() => {
        const frames: string[] = [];
        Object.assign(globalThis, { colorsSoFar: () => [...new Set(frames)] });
        const read = () => {
          if (document.body) frames.push(getComputedStyle(document.body).backgroundColor);
          requestAnimationFrame(read);
        };
        requestAnimationFrame(read);
      });
      for (const path of ['/', '/inbox', '/settings/general', '/more']) {
        await open(page, path);
        // The page can be ready before the browser has recorded that it painted.
        await expect
          .poll(() => page.evaluate(() => performance.getEntriesByName('first-paint').length))
          .toBe(1);
        expect(await page.evaluate('colorsSoFar()')).toEqual([expected]);
      }

      const plain = await browser.newContext({
        storageState: await page.context().storageState(),
        javaScriptEnabled: false,
        colorScheme: system,
        ignoreHTTPSErrors: true,
        baseURL: new URL(page.url()).origin,
      });
      const unscripted = await plain.newPage();
      await unscripted.goto('/inbox');
      expect(await background(unscripted)).toBe(expected);
      await plain.close();
    });
  }

  test('picked in one tab reaches another open tab', async ({ page, context }) => {
    await signIn(page);
    const other = await context.newPage();
    await open(other, '/inbox');
    await open(page, '/settings/general');
    await page.getByRole('radio', { name: 'Dark' }).click();
    await expect(other.locator('html')).toHaveAttribute('data-theme', 'dark');
  });
});

test.describe('Settings', () => {
  test('opens a section at its own address', async ({ page }) => {
    await signIn(page);
    await open(page, '/settings/general');
    await expect(page.getByRole('tab', { name: 'General' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(page.getByRole('tabpanel', { name: 'General' })).toBeVisible();
    await page.goto('/settings');
    await started(page);
    expect(new URL(page.url()).pathname).toBe('/settings/general');
  });
});

const NOT_SAVED = 'Couldn’t save this. Check your connection and try again.';
const refuseSettings = (page: Page) =>
  page.route('**/api/jsonrpc', (route) =>
    route.request().postData()?.includes('settings.update') === true
      ? route.abort()
      : route.continue(),
  );
/** What is said once it happens, wherever the keyboard is. */
const announced = (page: Page) =>
  page.getByRole('main').locator('[aria-live="polite"]').filter({ hasText: NOT_SAVED });

test.describe('Settings that could not be saved', () => {
  // The browser itself logs a request that fails, here and for the missing page below.
  test.use({ quiet: undefined });

  test('says so, keeps the pick, and saves it on another try (AC-10, B25-081)', async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await signIn(page);
    await open(page, '/settings/general');
    const theme = page.getByRole('radiogroup', { name: 'Appearance' });
    const dark = page.getByRole('radio', { name: 'Dark' });
    await expect(theme).not.toHaveAttribute('aria-invalid');
    await expect(theme).toHaveAccessibleDescription('');
    await refuseSettings(page);
    await dark.focus();
    await dark.press('Enter');
    await expect(announced(page)).toBeVisible();
    await expect(theme).toHaveAttribute('aria-invalid', 'true');
    await expect(theme).toHaveAccessibleDescription(NOT_SAVED);
    await expect(dark).toBeChecked();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toHaveCount(0);

    await page.unroute('**/api/jsonrpc');
    await page.getByRole('button', { name: 'Try again' }).press('Enter');
    // The button goes away, and the keyboard stays with the setting.
    await expect(dark).toBeFocused();
    await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
    await expect(announced(page)).toHaveCount(0);
    await expect(theme).not.toHaveAttribute('aria-invalid');
    await expect(theme).toHaveAccessibleDescription('');
    await open(page, '/settings/general');
    await expect(dark).toBeChecked();
  });

  test('describes a switch once, with what it does and why it wasn’t saved (B25-016, 081)', async ({
    page,
  }) => {
    const HELP = 'C and / open “Capture or search” when you aren’t typing.';
    /** How often a screen reader comes to these words as it reads the page. */
    const read = async (words: string) =>
      (await page.getByRole('main').ariaSnapshot()).split(words).length - 1;
    await signIn(page);
    await open(page, '/settings/general');
    const keys = page.getByRole('switch', { name: 'Single-key shortcuts' });
    await expect(keys).toHaveAccessibleDescription(HELP);
    await expect(page.getByText(HELP)).toBeVisible();
    // On a tablet it still has room for one line.
    await page.setViewportSize(WIDTHS.tablet);
    expect((await page.getByText(HELP).boundingBox())?.height).toBeLessThan(26);
    expect(await read(HELP)).toBe(1);

    await refuseSettings(page);
    await keys.press('Space');
    await expect(announced(page)).toBeVisible();
    await expect(keys).toHaveAccessibleDescription(`${HELP} ${NOT_SAVED}`);
    expect([await read(HELP), await read(NOT_SAVED)]).toEqual([1, 1]);
    // Both start on the switch's own label, the failure with its icon (UI-284).
    const [label, help] = await Promise.all(
      ['Single-key shortcuts', HELP].map((words) =>
        page
          .getByRole('main')
          .getByText(words)
          .last()
          .evaluate((element) => {
            const range = document.createRange();
            range.selectNodeContents(element);
            return range.getClientRects()[0]?.left;
          }),
      ),
    );
    const icon = await announced(page).locator('svg').boundingBox();
    expect([help, icon?.x]).toEqual([label, label]);
    await expect(keys).not.toBeChecked();
  });
});

/** The message has its own styles and Cinder's. Without either, it is plain text at the edge. */
const expectStyled = async (page: Page) => {
  await expect(page.getByText('404', { exact: true })).toHaveCSS('border-radius', /^[1-9]/);
  const action = page.getByRole('link', { name: 'Go to your Inbox' });
  await expect(action).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(action).toHaveCSS('text-decoration-line', 'none');
};

test.describe('an address nobody has', () => {
  test.use({ quiet: undefined });

  test('says so, and leads to Home and to the Inbox', async ({ page }) => {
    await signIn(page);
    await open(page, '/nowhere');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('We couldn’t find that');
    await main(page).getByRole('link', { name: 'Home' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Home');
    expect(new URL(page.url()).pathname).toBe('/');
    await open(page, '/nowhere');
    await page.getByRole('link', { name: 'Go to your Inbox' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Inbox');
  });

  for (const path of ['/no-such-page', '/settings/nope']) {
    test(`${path} keeps the frame when it is loaded, and is styled`, async ({ page }) => {
      await signIn(page);
      const response = await page.goto(path);
      expect(response?.status()).toBe(404);
      await started(page);
      await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText(
        'We couldn’t find that',
      );
      await expect(main(page)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Search or capture' })).toBeVisible();
      await expectStyled(page);
    });

    test(`${path} keeps the frame when a link leads to it, and is styled`, async ({ page }) => {
      await signIn(page);
      // The page has no link to an address nobody has, so the test adds the one it follows. The
      // mark on the navigation is lost if the browser loads the page again or it is drawn again.
      await main(page).evaluate((navigation) => {
        navigation.dataset['kept'] = 'yes';
      });
      await page.getByRole('main').evaluate((element, href) => {
        const link = Object.assign(document.createElement('a'), { href, textContent: 'Astray' });
        element.insertAdjacentElement('beforeend', link);
      }, path);
      await page.getByRole('link', { name: 'Astray' }).click();
      await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText(
        'We couldn’t find that',
      );
      expect(new URL(page.url()).pathname).toBe(path);
      await expect(main(page)).toHaveAttribute('data-kept', 'yes');
      await expectStyled(page);
      // The frame still works from here.
      await main(page)
        .getByRole('link', { name: /^Inbox/ })
        .click();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Inbox');
    });
  }

  test('says so to a signed-out person without the frame, and is styled', async ({ page }) => {
    const response = await page.goto('/no-such-page');
    expect(response?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('We couldn’t find that');
    await expect(main(page)).toHaveCount(0);
    await expectStyled(page);
    await page.getByRole('link', { name: 'Barnegat' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('You’re signed out.');
    expect(new URL(page.url()).pathname).toBe('/');
  });

  test('is the signed-out page to a signed-out person, below a page that needs them', async ({
    page,
  }) => {
    const response = await page.goto('/settings/nope');
    expect(response?.status()).toBe(401);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('You’re signed out.');
    await expect(main(page)).toHaveCount(0);
    await expect(page.getByRole('main')).toHaveCSS('display', 'flex');
  });
});
