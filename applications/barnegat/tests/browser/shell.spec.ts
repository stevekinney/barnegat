// The journey through the application's own shell, against a running development server.
import type { Page } from '@playwright/test';

import { WIDTHS, capture, expect, open, signIn, started, test } from './application.ts';

const main = (page: Page) => page.getByRole('navigation', { name: 'Main' });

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
  await expect(waiting).toHaveText('2 captures to clarify');
});

test('a capture works without JavaScript, once for one form', async ({ page, browser }) => {
  await signIn(page);
  const state = await page.context().storageState();
  const plain = await browser.newContext({
    storageState: state,
    javaScriptEnabled: false,
    ignoreHTTPSErrors: true,
    baseURL: new URL(page.url()).origin,
  });
  const form = await plain.newPage();
  await form.goto('/inbox');
  await form.locator('#capture-text').fill('Written with no script');
  await form.locator('#capture-text').press('Enter');
  await expect(form.getByRole('list', { name: 'Inbox tasks' })).toHaveText(
    'Written with no script',
  );
  await plain.close();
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
