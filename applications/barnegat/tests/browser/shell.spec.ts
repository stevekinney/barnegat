// The journey through the application's own shell, against a running development server.
import type { Browser, Page } from '@playwright/test';

import { CAPTURE_ID_AND_PERSON_FIELD } from '../../src/browser/capture-form.ts';
import { WIDTHS, capture, expect, open, signIn, started, test } from './application.ts';

const main = (page: Page) => page.getByRole('navigation', { name: 'Main' });
const field = (page: Page) => page.getByRole('textbox', { name: 'Capture a task' });
const captures = (page: Page) => page.getByRole('list', { name: 'Inbox tasks' });
const send = (page: Page) => page.getByRole('button', { name: 'Capture', exact: true }).click();

/** Signs out in a tab of its own, which ends the browser's one session. */
async function signOutElsewhere(page: Page): Promise<void> {
  const other = await page.context().newPage();
  await open(other, '/');
  await other.getByRole('button', { name: 'Sign out' }).click();
  await expect(other.getByRole('heading', { level: 1 })).toHaveText('You’re signed out.');
  await other.close();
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
    for (const path of ['/', '/inbox', '/more', '/settings/general']) {
      await open(page, path);
      for (const href of await page
        .locator('a[href]')
        .evaluateAll((found) => found.map((link) => link.getAttribute('href') ?? ''))) {
        if (href.startsWith('/')) addresses.add(href);
      }
    }
    expect([...addresses].toSorted()).toEqual(['/', '/inbox', '/more', '/settings']);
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
      await expect(captures(form)).toHaveText(words);
      // The browser sends the same form again.
      await form.reload();
      await expect(captures(form)).toHaveText(words);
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
      await expect(captures(form)).toHaveText(words);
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
    await expect(captures(other)).toHaveText('From the second person');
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
    await expect(page.getByRole('alert')).toContainText('Someone else signed in');
    await expect(field(page)).toHaveValue('Typed by the first person');
    await page.getByRole('button', { name: 'Reload the page' }).click();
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
    const alert = page.getByRole('alert').filter({ hasText: 'Someone else signed in' });
    await expect(alert).toContainText('That change wasn’t saved. Nothing more can be saved here.');
    await expect(page.getByRole('radio', { name: 'System' })).toBeChecked();
    await alert.getByRole('button', { name: 'Reload the page' }).click();
    await started(page);
    await expect(page.getByRole('radio', { name: 'System' })).toBeChecked();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('to nobody, says so on Settings when a pick can’t be saved', async ({ page }) => {
    await signIn(page);
    await open(page, '/settings/general');
    await signOutElsewhere(page);
    await page.getByRole('radio', { name: 'Dark' }).click();
    const alert = page.getByRole('alert').filter({ hasText: 'Your session ended' });
    await expect(alert).toContainText('That change wasn’t saved. Sign in again to keep working.');
    await expect(alert.getByRole('link', { name: 'Sign in again' })).toBeVisible();
    // The connection is fine and another try can't help, so the row says neither. It shows what
    // is saved.
    await expect(page.getByRole('radio', { name: 'System' })).toBeChecked();
    await expect(page.getByText('Couldn’t save this')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  });

  test('to nobody, keeps what was typed until the person is back', async ({ page }) => {
    const name = await signIn(page);
    await signOutElsewhere(page);
    await field(page).fill('Water the plants');
    await field(page).press('Enter');
    const alert = page.getByRole('alert');
    await expect(alert).toContainText('Your session ended');
    await expect(alert).toContainText('What you typed is kept on this device until you’re back.');
    await expect(field(page)).toHaveValue('Water the plants');
    await expect(field(page)).toBeFocused();
    await field(page).press('End');
    await page.keyboard.type(' twice');

    await page.getByRole('link', { name: 'Sign in again' }).click();
    await page.getByRole('link', { name: 'Development sign-in' }).click();
    await page.getByRole('button', { name: `Sign in as ${name}`, exact: true }).click();
    await started(page);
    await expect(field(page)).toHaveValue('Water the plants twice');
    await send(page);
    await expect(captures(page)).toHaveText('Water the plants twice');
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
    const alert = page.getByRole('alert');
    await expect(alert).toContainText('Couldn’t capture that');
    await expect(alert).toContainText('Your text is still in the box. Nothing was added.');
    await expect(field(page)).toHaveValue('Water the plants');
    await expect(field(page)).toBeFocused();
    await page.unroute('**/api/jsonrpc');
    await page.getByRole('button', { name: 'Try again' }).press('Enter');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(field(page)).toHaveValue('');
    await expect(field(page)).toBeFocused();
    await open(page, '/inbox');
    await expect(captures(page)).toHaveText('Water the plants');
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
    await page.getByRole('button', { name: 'Capture', exact: true }).dblclick();
    const button = page.getByRole('button', { name: 'Capture', exact: true });
    await expect(button).toHaveAttribute('aria-busy', 'true');
    // A button that can't be pressed has to say why beside it. This one needs no reason.
    await expect(button).toBeEnabled();
    // The button draws a spinner and keeps its word, so what it is doing is said.
    await expect(page.getByRole('status').filter({ hasText: 'Saving…' })).toHaveCount(1);
    answer.resolve();
    await expect(captures(page)).toHaveText('Water the plants');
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
      const saving = page.getByRole('button', { name: 'Capture', exact: true });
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
    await expect(page.getByRole('alert')).toContainText('The Inbox couldn’t be refreshed.');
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
      const without = body.replace(/(\\"inbox\\":)\d+/, '$1-1');
      expect(without).not.toBe(body);
      await route.fulfill({ response, body: without });
    });
    await main(page).getByRole('link', { name: 'Inbox' }).click();
    const alert = page.getByRole('alert');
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
    await expect(captures(page)).toContainText('There all along');
    await expect(captures(page)).toContainText('Water the plants');
    await expect(alert).toHaveCount(0);
    await expect(field(page)).toBeFocused();
  });
});

test('the Capture button sits as far from every edge of its field', async ({ page }) => {
  await signIn(page);
  for (const viewport of Object.values(WIDTHS)) {
    await page.setViewportSize(viewport);
    const insets = await page
      .getByRole('button', { name: 'Capture', exact: true })
      .evaluate((button) => {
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
        const [colors, painted] = await Promise.all([
          page.evaluate('colorsSoFar()'),
          page.evaluate(() => performance.getEntriesByName('first-paint').length),
        ]);
        expect([colors, painted]).toEqual([[expected], 1]);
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

test.describe('Settings that could not be saved', () => {
  // The browser itself logs a request that fails, here and for the missing page below.
  test.use({ quiet: undefined });

  test('says so, keeps the pick, and saves it on another try', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await signIn(page);
    await open(page, '/settings/general');
    const dark = page.getByRole('radio', { name: 'Dark' });
    await page.route('**/api/jsonrpc', (route) =>
      route.request().postData()?.includes('settings.update') === true
        ? route.abort()
        : route.continue(),
    );
    await dark.focus();
    await dark.press('Enter');
    await expect(page.getByRole('alert')).toHaveText(
      'Couldn’t save this. Check your connection and try again.',
    );
    await expect(dark).toBeChecked();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toHaveCount(0);

    await page.unroute('**/api/jsonrpc');
    await page.getByRole('button', { name: 'Try again' }).press('Enter');
    // The button goes away, and the keyboard stays with the setting.
    await expect(dark).toBeFocused();
    await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await open(page, '/settings/general');
    await expect(dark).toBeChecked();
  });
});

test.describe('an address nobody has', () => {
  test.use({ quiet: undefined });

  test('says so, and leads to Home and to the Inbox', async ({ page }) => {
    await signIn(page);
    await open(page, '/nowhere');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('We couldn’t find that');
    await page.getByRole('link', { name: 'Barnegat' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Home');
    expect(new URL(page.url()).pathname).toBe('/');
    await open(page, '/nowhere');
    await page.getByRole('link', { name: 'Go to your Inbox' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Inbox');
  });
});
