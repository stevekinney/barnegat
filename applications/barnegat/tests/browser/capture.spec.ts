// Capturing from anywhere, and what the Inbox and Capture history show of it, against a running
// development server. Each test names the design rows it checks.
import { AxeBuilder } from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';

import {
  WIDTHS,
  captureButton,
  daysAgo,
  expect,
  open,
  pageAlert,
  seed,
  sideways,
  signIn,
  test,
  type Seed,
} from './application.ts';

const main = (page: Page) => page.getByRole('navigation', { name: 'Main' });
const field = (page: Page) => page.getByRole('textbox', { name: 'Capture a task' });
const tasks = (page: Page) => page.getByRole('group', { name: 'Inbox tasks' });
const titles = (page: Page) => tasks(page).getByRole('checkbox');
const tab = (page: Page, name: string | RegExp) => page.getByRole('tab', { name });
const summary = (page: Page) => page.getByRole('main').locator('header');
const palette = (page: Page) => page.getByRole('dialog', { name: 'Capture or search' });
const query = (page: Page) => page.getByRole('combobox', { name: 'Capture or search' });
const trigger = (page: Page) => page.getByRole('button', { name: 'Search or capture' });
const toast = (page: Page, words: string | RegExp) =>
  page.getByRole('group', { name: 'Notification' }).getByText(words);
const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const records = (page: Page) => page.getByRole('list', { name: 'Captures' }).getByRole('listitem');
const search = (page: Page) => page.getByRole('searchbox', { name: 'Search captures' });
const filter = (page: Page, name: string) =>
  page.getByRole('radiogroup', { name: 'Show' }).getByRole('radio', { name });

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (found === null) throw new Error('It is not drawn');
  return { ...found, bottom: found.y + found.height, right: found.x + found.width };
}

const css = (locator: Locator, property: string, part?: string) =>
  locator.evaluate(
    (element, [name, pseudo]) => getComputedStyle(element, pseudo).getPropertyValue(name),
    [property, part] as const,
  );

/** What the page's own color of this name comes to. */
const tokenColor = (page: Page, name: string) =>
  page.evaluate((token) => {
    const swatch = document.body.appendChild(document.createElement('i'));
    swatch.style.color = `var(${token})`;
    const { color } = getComputedStyle(swatch);
    swatch.remove();
    return color;
  }, name);

const FIVE: readonly Seed[] = [
  { text: 'First of five', capturedAt: daysAgo(9), draft: { stage: 'Details' } },
  { text: 'Second of five', capturedAt: daysAgo(8), source: 'phone' },
  { text: 'Third of five', capturedAt: daysAgo(7), skippedAt: daysAgo(2) },
  { text: 'Fourth of five', capturedAt: daysAgo(6), draft: { stage: 'Next action' } },
  { text: 'Fifth of five', capturedAt: daysAgo(5) },
];

const LEFT: readonly Seed[] = [
  { text: 'That podcast about sleep', closed: { state: 'discarded', at: daysAgo(12) } },
  { text: 'Organize the garage', closed: { state: 'clarified', at: daysAgo(9) } },
  { text: 'Send the invoice to Ana', closed: { state: 'done', at: daysAgo(3) } },
];

/** Signs a new person in, gives them captures, and opens an address of theirs. */
async function withCaptures(page: Page, captures: readonly Seed[], path = '/inbox') {
  const name = await signIn(page);
  if (captures.length > 0) {
    // Seeding saves one change after another, and an open Inbox reads itself again for each. This
    // page has no Inbox.
    await page.goto('/development/sign-in');
    await seed(page, captures);
  }
  await open(page, path);
  return name;
}

/** Answers every call to these operations with a failure, until the route is taken away. */
async function refuse(page: Page, ...operations: string[]): Promise<void> {
  await page.route('**/api/jsonrpc', async (route) => {
    const sent = route.request().postData() ?? '';
    if (operations.some((operation) => sent.includes(`"${operation}"`))) await route.abort();
    else await route.continue();
  });
}

test.describe('the Inbox', () => {
  test('lists what waits oldest first, with where each came from (B02-003, 010 to 013, 032)', async ({
    page,
  }) => {
    await withCaptures(page, FIVE);
    await expect(titles(page)).toHaveCount(5);
    expect(
      await Promise.all((await titles(page).all()).map((task) => task.getAttribute('id'))),
    ).toHaveLength(5);
    const names = ['First', 'Second', 'Third', 'Fourth', 'Fifth'].map((nth) => `${nth} of five`);
    for (const [index, name] of names.entries()) {
      await expect(titles(page).nth(index)).toHaveAccessibleName(name);
    }
    const rows = tasks(page).getByRole('listitem');
    await expect(rows.nth(0)).toContainText('Draft, at Details');
    await expect(rows.nth(1)).toContainText(/Captured \w{3}\s\d+(,\s\d{4})?\s*Typed on phone/);
    await expect(rows.nth(2)).toContainText(/Typed on desktop\s*Skipped \w{3}\s\d+/);
    await expect(summary(page)).toContainText(
      /5 unprocessed, 2 drafts in progress, oldest from \w{3}\s\d+/,
    );
    await expect(page.getByRole('tablist', { name: 'Inbox filter' }).getByRole('tab')).toHaveText([
      'All 5',
      'Drafts 2',
      'Skipped 1',
    ]);
    await expect(tab(page, 'All 5')).toHaveAttribute('aria-selected', 'true');
    // What can't be pressed yet isn't offered.
    await expect(page.getByText(/clarify|resume|sort it out/i)).toHaveCount(0);
  });

  test('says how much waits on the title’s line, over the views (B02-003)', async ({ page }) => {
    await withCaptures(page, FIVE);
    const [title, waits, history, views] = [
      heading(page),
      summary(page).getByText(/unprocessed/),
      summary(page).getByRole('link', { name: 'Capture history' }),
      page
        .getByRole('radiogroup', { name: 'Show tasks' })
        .or(page.getByRole('navigation', { name: 'Show tasks' })),
    ];
    for (const viewport of [WIDTHS.tablet, WIDTHS.desktop]) {
      await page.setViewportSize(viewport);
      for (const part of [waits, history]) {
        const { y, bottom } = await box(part);
        expect(y).toBeGreaterThanOrEqual((await box(title)).y);
        expect(bottom).toBeLessThanOrEqual((await box(views)).y);
      }
      const { right } = await box(page.locator('.capture-field'));
      expect(Math.abs((await box(waits.locator('..'))).right - right)).toBeLessThanOrEqual(1);
    }
  });

  test('says one draft in the singular, and leaves out none (B02-003)', async ({ page }) => {
    await withCaptures(page, [{ text: 'A draft', draft: { stage: 'Details' } }, { text: 'Not' }]);
    await expect(summary(page)).toContainText('2 unprocessed, 1 draft in progress, oldest from');
    await titles(page).first().click();
    await expect(summary(page)).toContainText('1 unprocessed, oldest from');
    await expect(summary(page)).not.toContainText('draft');
  });

  test('narrows to drafts or skipped at an address of its own (B02-017, 049)', async ({
    page,
    browser,
  }) => {
    await withCaptures(page, FIVE);
    await tab(page, /^Drafts/).click();
    await expect(page).toHaveURL(/\/inbox\?show=drafts$/);
    await expect(titles(page)).toHaveCount(2);
    await expect(field(page)).toBeVisible();
    await tab(page, /^Drafts/).press('ArrowRight');
    await expect(page).toHaveURL(/\/inbox\?show=skipped$/);
    await expect(tab(page, /^Skipped/)).toBeFocused();
    await expect(titles(page)).toHaveAccessibleName('Third of five');
    // The keyboard stays on the tabs, and Back goes through what was open.
    await page.goBack();
    await expect(tab(page, /^Drafts/)).toHaveAttribute('aria-selected', 'true');
    await expect(titles(page)).toHaveCount(2);
    const elsewhere = await browser.newContext({
      storageState: await page.context().storageState(),
      ignoreHTTPSErrors: true,
      baseURL: new URL(page.url()).origin,
    });
    const other = await elsewhere.newPage();
    await open(other, page.url());
    await expect(titles(other)).toHaveCount(2);
    await elsewhere.close();

    await titles(page).first().click();
    await expect(titles(page)).toHaveCount(1);
    await titles(page).first().click();
    await expect(page.getByText('No drafts in progress.')).toBeVisible();
    await expect(tasks(page)).toHaveCount(0);
    await tab(page, /^Skipped/).click();
    await titles(page).click();
    await expect(page.getByText('Nothing has been skipped.')).toBeVisible();
    await tab(page, /^All/).click();
    await expect(titles(page)).toHaveCount(2);
  });

  test('adds what is typed to the end, and says why when it can’t (B02-005 to 009)', async ({
    page,
  }) => {
    await withCaptures(page, FIVE, '/inbox?show=drafts');
    await expect(field(page)).toHaveAttribute('placeholder', 'What’s on your mind?');
    await captureButton(page).click();
    const alert = pageAlert(page);
    await expect(alert).toHaveText('Enter something to capture.');
    await expect(field(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(field(page)).toBeFocused();
    await field(page).pressSequentially('x');
    await expect(alert).toHaveCount(0);
    await expect(field(page)).not.toHaveAttribute('aria-invalid', 'true');

    await field(page).fill('a'.repeat(449));
    await expect(page.getByText('/ 500')).toHaveCount(0);
    await field(page).fill('a'.repeat(450));
    await expect(page.getByText('450 / 500')).toBeVisible();
    await field(page).fill('a'.repeat(501));
    await field(page).press('Enter');
    await expect(alert).toHaveText('Keep it under 500 characters.');
    await expect(tab(page, 'All 5')).toBeVisible();

    await field(page).fill('  Buy stamps ');
    await field(page).press('Enter');
    await expect(tab(page, 'All 6')).toHaveAttribute('aria-selected', 'true');
    await expect(titles(page).last()).toHaveAccessibleName('Buy stamps');
    const row = tasks(page).getByRole('listitem').last();
    await expect(row).toContainText(/Captured today, \d+:\d\d\s[ap]m\s*Typed on desktop/);
    await expect(field(page)).toHaveValue('');
    await expect(field(page)).toBeFocused();
  });

  test('marks the open filter with the accent at every width (B02-017)', async ({ page }) => {
    await withCaptures(page, FIVE);
    for (const viewport of Object.values(WIDTHS)) {
      await page.setViewportSize(viewport);
      const line = await tab(page, 'All 5').evaluate((element) => {
        const probe = document.createElement('i');
        probe.style.background = 'var(--cinder-accent-solid)';
        element.insertAdjacentElement('beforeend', probe);
        const accent = getComputedStyle(probe).backgroundColor;
        probe.remove();
        const { backgroundColor, height } = getComputedStyle(element, '::after');
        return { height, isAccent: backgroundColor === accent };
      });
      expect(line).toEqual({ height: '2px', isAccent: true });
    }
  });

  test('gives what the field says a line of its own, and keeps its filters still (B02-007 to 009, UI-290)', async ({
    page,
  }) => {
    for (const viewport of [WIDTHS.desktop, WIDTHS.phone]) {
      await page.setViewportSize(viewport);
      await withCaptures(page, FIVE.slice(0, 2));
      const filters = page.getByRole('tablist', { name: 'Inbox filter' });
      const rest = await box(filters);
      const above = (await box(page.locator('.capture-field'))).bottom;

      /** It is clear of the field and of the filters, which are where they were. */
      const expectRoomFor = async (message: Locator) => {
        await expect(message).toBeVisible();
        const { y, bottom } = await box(message);
        expect(y - above).toBeGreaterThanOrEqual(8);
        expect(rest.y - bottom).toBeGreaterThanOrEqual(8);
        expect(await box(filters)).toEqual(rest);
      };

      await field(page).press('Enter');
      await expectRoomFor(page.getByText('Enter something to capture.'));
      await field(page).fill('word '.repeat(92));
      await expectRoomFor(page.getByText('460 / 500'));
      await field(page).fill('word '.repeat(110));
      await field(page).press('Enter');
      await expectRoomFor(page.getByText('Keep it under 500 characters.'));
      await expectRoomFor(page.getByText('550 / 500'));
    }
  });

  test('checks one off, and puts it back where it was (B02-016, 038, 050)', async ({ page }) => {
    await withCaptures(page, FIVE);
    const second = page.getByRole('checkbox', { name: 'Second of five' });
    await second.focus();
    await page.keyboard.press('Space');
    await expect(toast(page, 'Checked off “Second of five”.')).toBeVisible();
    await expect(second).toHaveCount(0);
    await expect(tab(page, 'All 4')).toBeVisible();
    await expect(summary(page)).toContainText('4 unprocessed');
    await expect(main(page).getByRole('link', { name: 'Inbox' })).toHaveAccessibleName(
      'Inbox 4 unprocessed',
    );
    // The row took the keyboard with it, so the one that moved into its place has it.
    await expect(page.getByRole('checkbox', { name: 'Third of five' })).toBeFocused();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(titles(page).nth(1)).toHaveAccessibleName('Second of five');
    await expect(titles(page).nth(1)).not.toBeChecked();
    await expect(tab(page, 'All 5')).toBeVisible();
  });

  test('shows a checked-off task as done and in the history (B02-011, 039)', async ({ page }) => {
    await withCaptures(page, [...LEFT, ...FIVE]);
    await titles(page).first().click();
    await expect(titles(page)).toHaveCount(4);
    await page.getByRole('link', { name: 'Done', exact: true }).click();
    await expect(page).toHaveURL(/\/inbox\?show=done$/);
    await expect(page.getByRole('heading', { level: 2 })).toHaveText([
      'Today',
      // A day in an earlier year says which.
      /^\w{3}\s\d+(,\s\d{4})?$/,
      /^\w{3}\s\d+(,\s\d{4})?$/,
    ]);
    await expect(page.getByRole('list', { name: 'Completed tasks' }).first()).toHaveText(
      /First of five\s*Checked off \d+:\d\d\s[ap]m/,
    );
    await expect(page.getByText('That podcast about sleep')).toHaveCount(0);
    await expect(field(page)).toHaveCount(0);
    await page.getByRole('link', { name: 'To do', exact: true }).click();
    await page.getByRole('link', { name: 'Capture history' }).click();
    await expect(records(page).first()).toContainText(
      /“First of five”\s*Checked off\s*Checked off in the Inbox\s*Today/,
    );
  });

  test('starts its done tasks where the ones to do start', async ({ page }) => {
    await withCaptures(page, [...LEFT, ...FIVE]);
    for (const viewport of [WIDTHS.phone, WIDTHS.desktop]) {
      await page.setViewportSize(viewport);
      await page.getByRole('link', { name: 'To do', exact: true }).click();
      const waiting = await box(titles(page).first());
      await page.getByRole('link', { name: 'Done', exact: true }).click();
      const done = await box(page.getByRole('img', { name: 'Completed' }).first());
      expect(Math.abs(done.x - waiting.x)).toBeLessThanOrEqual(1);
    }
  });

  test('sets its header link and views in the design’s type (B02-004)', async ({ page }) => {
    await withCaptures(page, FIVE);
    const views = page.getByRole('navigation', { name: 'Show tasks' });
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      const [words, muted] = [
        await tokenColor(page, '--cinder-text-default'),
        await tokenColor(page, '--cinder-text-muted'),
      ];
      const history = summary(page).getByRole('link', { name: 'Capture history' });
      await expect(history).toHaveCSS('color', muted);
      await expect(history).toHaveCSS('text-decoration-line', 'underline');
      for (const view of ['To do', 'Done']) {
        const link = views.getByRole('link', { name: view });
        await expect(link).toHaveCSS('font-size', '14px');
        await expect(link).toHaveCSS('color', words);
      }
    }
  });

  test('says it is clear, keeps the field, and fills again (B02-019, 020, 040 to 042)', async ({
    page,
  }) => {
    await signIn(page);
    await expect(page.getByRole('heading', { level: 2 })).toHaveText('Your Inbox is clear');
    await expect(page.getByText('Last capture clarified')).toHaveCount(0);
    await seed(page, LEFT);
    await open(page, '/inbox');
    await expect(page.getByText(/^Last capture clarified .+, \d+:\d\d\s[ap]m\.$/)).toBeVisible();
    await expect(page.getByRole('tab')).toHaveText(['All 0', 'Drafts 0', 'Skipped 0']);
    await expect(summary(page)).not.toContainText(/unprocessed|waiting/i);
    // With nothing waiting, the way to what has left is under the buttons and not in the header.
    await expect(summary(page).getByRole('link', { name: 'Capture history' })).toHaveCount(0);
    const earlier = page.getByRole('main').getByRole('link', { name: 'Find an earlier capture' });
    await expect(earlier).toHaveAttribute('href', '/history');
    await expect(earlier).toHaveCSS('color', await tokenColor(page, '--cinder-text-subtle'));
    await expect(tasks(page)).toHaveCount(0);
    await expect(page.getByRole('main').getByRole('link', { name: 'Go to Home' })).toHaveAttribute(
      'href',
      '/',
    );
    await page.getByRole('button', { name: 'Capture something' }).click();
    const sheet = page.getByRole('dialog', { name: 'Capture', exact: true });
    await expect(sheet.getByRole('textbox', { name: 'What has your attention?' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await field(page).fill('A');
    await field(page).press('Enter');
    await expect(titles(page)).toHaveCount(1);
    await expect(page.getByText('Your Inbox is clear')).toHaveCount(0);
    await expect(page.getByRole('tab')).toHaveText(['All 1', 'Drafts 0', 'Skipped 0']);
  });

  test('goes through a long Inbox a page at a time (INB-01)', async ({ page }) => {
    const many = Array.from({ length: 53 }, (_, index) => ({
      text: `Task ${index + 1}`,
      capturedAt: daysAgo(60 - index),
    }));
    await withCaptures(page, many);
    await expect(titles(page)).toHaveCount(50);
    const pages = page.getByRole('navigation', { name: 'Pages' });
    await expect(pages).toContainText('1 to 50 of 53');
    // A capture joins the end, which this page doesn't show, so the page says it was saved. The
    // filters stay put for it, on a phone too, however long it is.
    await page.setViewportSize(WIDTHS.phone);
    const filters = page.getByRole('tablist', { name: 'Inbox filter' });
    const rest = await box(filters);
    await field(page).fill(
      'Task 54 is a long one, with more words than a line of a phone can hold',
    );
    await field(page).press('Enter');
    const said = page.getByRole('main').getByText(/^Captured “Task 54 is a long one/);
    await expect(said).toBeInViewport();
    expect(rest.y - (await box(said)).bottom).toBeGreaterThanOrEqual(8);
    expect((await box(filters)).y).toBe(rest.y);
    await page.setViewportSize(WIDTHS.desktop);
    await expect(tab(page, 'All 54')).toBeVisible();
    await pages.getByRole('link', { name: 'Newer tasks' }).press('Enter');
    await expect(titles(page)).toHaveCount(4);
    await expect(titles(page).last()).toHaveAccessibleName(/^Task 54 is/);
    await expect(page.locator('#inbox-list')).toBeFocused();
    await expect(pages).toContainText('51 to 54 of 54');
    await expect(pages.locator('[aria-current="page"]')).toHaveText('2');
    await pages.getByRole('link', { name: 'Page 1' }).click();
    await expect(titles(page).first()).toHaveAccessibleName('Task 1');
    await expect(page).toHaveURL('/inbox');
  });

  test('is reached by the keyboard in the order it is read (B02-026)', async ({ page }) => {
    await withCaptures(page, FIVE.slice(0, 2));
    await page.getByRole('link', { name: 'Capture history' }).focus();
    for (const next of [
      field(page),
      captureButton(page),
      tab(page, /^All/),
      titles(page).nth(0),
      titles(page).nth(1),
    ]) {
      await page.keyboard.press('Tab');
      if (
        (await page.evaluate(() => document.activeElement?.getAttribute('role'))) === 'tabpanel'
      ) {
        await page.keyboard.press('Tab');
      }
      await expect(next).toBeFocused();
    }
  });

  test('stacks its parts full width, and one column on a phone (B02-018, 036, 044)', async ({
    page,
  }) => {
    await withCaptures(page, [{ text: 'longwordwithnospacesinit'.repeat(5) }, ...FIVE]);
    for (const viewport of [WIDTHS.desktop, WIDTHS.phone]) {
      await page.setViewportSize(viewport);
      const children = await page
        .getByRole('main')
        .locator('.inbox')
        .evaluate((column) =>
          [...column.children].map((child) => ({
            missing: column.clientWidth - child.getBoundingClientRect().width,
          })),
        );
      expect(children.every(({ missing }) => Math.abs(missing) < 1)).toBe(true);
      expect(await sideways(page)).toBe(0);
    }
    expect((await box(summary(page).getByText(/unprocessed/))).x).toBe(16);
  });
});

test.describe('an Inbox that can’t be read or changed', () => {
  test.use({ quiet: undefined });

  test('says it is loading, and still captures (B02-046)', async ({ page }) => {
    await withCaptures(page, FIVE, '/');
    const answer = Promise.withResolvers<void>();
    await page.route('**/api/jsonrpc', async (route) => {
      if (route.request().postData()?.includes('"inbox.list"') === true) await answer.promise;
      await route.continue();
    });
    await withoutThePageRead(page, 'waiting');
    await main(page).getByRole('link', { name: 'Inbox' }).click();
    await expect(page.getByRole('status', { name: 'Loading the Inbox' })).toBeVisible();
    await expect(page.getByText('Your Inbox is clear')).toHaveCount(0);
    await expect(tasks(page)).toHaveCount(0);
    await field(page).fill('Typed while it loads');
    await expect(field(page)).toHaveValue('Typed while it loads');
    answer.resolve();
    await expect(titles(page)).toHaveCount(5);
    await expect(field(page)).toHaveValue('Typed while it loads');
  });

  test('keeps a task that couldn’t be checked off, for another try', async ({ page }) => {
    await withCaptures(page, FIVE);
    await refuse(page, 'inbox.complete');
    await page.setViewportSize({ width: 390, height: 500 });
    await titles(page).last().click();
    const alert = pageAlert(page);
    await expect(alert).toContainText('Couldn’t check off “Fifth of five”');
    await expect(alert).toBeInViewport({ ratio: 1 });
    await titles(page).first().click();
    await expect(alert).toContainText('Couldn’t check off “First of five”');
    await expect(titles(page).first()).not.toBeChecked();
    await page.unroute('**/api/jsonrpc');
    await alert.getByRole('button', { name: 'Try again' }).press('Enter');
    await expect(titles(page)).toHaveCount(4);
    await expect(alert).toHaveCount(0);
    await expect(titles(page).first()).toBeFocused();
  });

  test('leaves alone what another tab changed first', async ({ page, context }) => {
    await withCaptures(page, FIVE.slice(0, 2));
    // The other tab's change isn't heard of here until after this tab acts on what it shows.
    await page.route('**/api/jsonrpc', (route) =>
      route.request().postData()?.includes('"inbox.list"') === true
        ? route.abort()
        : route.continue(),
    );
    const other = await context.newPage();
    await open(other, '/inbox');
    await titles(other).first().click();
    await expect(titles(other)).toHaveCount(1);
    await other.getByRole('button', { name: 'Undo' }).click();
    await expect(titles(other)).toHaveCount(2);
    await titles(page).first().click();
    await expect(
      toast(page, '“First of five” was changed somewhere else, so it was left as it is.'),
    ).toBeVisible();
    await expect(titles(other)).toHaveCount(2);
  });
});

/** Opens the next page as the server draws it when `part` couldn't be read. */
async function withoutThePageRead(page: Page, part: string): Promise<void> {
  await page.route(/\/(inbox|history)(\?.*)?$/, async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    const without = body.replace(new RegExp(String.raw`(\\"${part}\\":)\d+`), '$1-1');
    expect(without).not.toBe(body);
    await route.fulfill({ response, body: without });
  });
}

test.describe('the palette', () => {
  test('opens from the search box and by keys, anywhere (B00-025, 026, B24-001 to 005, 021 to 024)', async ({
    page,
  }) => {
    await withCaptures(page, [], '/settings/general');
    const mac = await page.evaluate(() => navigator.platform.startsWith('Mac'));
    await expect(trigger(page)).toHaveAttribute('aria-haspopup', 'dialog');
    await expect(trigger(page)).toHaveAttribute(
      'aria-keyshortcuts',
      mac ? 'Meta+K C /' : 'Control+K C /',
    );
    await expect(trigger(page).locator('kbd')).toHaveText([mac ? '⌘' : 'Ctrl', 'K']);
    for (const key of [mac ? 'Meta+k' : 'Control+k', 'c', '/']) {
      await page.keyboard.press(key);
      await expect(palette(page)).toBeVisible();
      await expect(query(page)).toBeFocused();
      await expect(query(page)).toHaveValue('');
      await page.keyboard.press('Escape');
      await expect(palette(page)).toHaveCount(0);
    }
    await trigger(page).click();
    await expect(palette(page)).toHaveAttribute('aria-modal', 'true');
    // A placeholder goes once somebody types, so the label stays in sight and there is no other
    // (UI-041).
    await expect(query(page)).toHaveAttribute('placeholder', '');
    // Return adds only once there is something to add, and the hint comes with it (UI-295).
    await expect(palette(page).getByText('move to a result')).toBeVisible();
    await expect(palette(page).getByText('add to Inbox')).toHaveCount(0);
    await query(page).fill('Buy stamps');
    await expect(palette(page).getByText('add to Inbox')).toBeVisible();
    await query(page).fill('');
    const label = await palette(page).locator('label').boundingBox();
    expect(label?.height).toBeGreaterThan(10);
    await expect(query(page)).toHaveAttribute('aria-expanded', 'true');
    const list = palette(page).getByRole('listbox', { name: 'Results' });
    await expect(query(page)).toHaveAttribute('aria-controls', (await list.getAttribute('id'))!);
    await palette(page).getByRole('button', { name: 'Close' }).click();
    await expect(palette(page)).toHaveCount(0);
    await expect(trigger(page)).toBeFocused();
  });

  test('adds with Return, opens the Inbox and says so (B24-006, 007, 009, 015, 020, 030)', async ({
    page,
  }) => {
    await withCaptures(page, FIVE, '/');
    await page.keyboard.press('c');
    const options = palette(page).getByRole('option');
    // There is nothing to add yet, so a longer capture is all there is to choose.
    await expect(options).toHaveCount(1);
    await expect(options).toHaveAccessibleName('Write a longer capture');
    await expect(options).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.type('Buy  stamps/c');
    await expect(options).toHaveCount(2);
    const option = options.first();
    await expect(option).toHaveAccessibleName('Add “Buy  stamps/c” to the Inbox');
    await expect(option).toHaveAttribute('aria-selected', 'true');
    await expect(query(page)).toHaveAttribute(
      'aria-activedescendant',
      (await option.getAttribute('id'))!,
    );
    await page.keyboard.press('ArrowDown');
    await expect(options.last()).toHaveAttribute('aria-selected', 'true');
    await expect(options.last()).toContainText('⇧↵');
    await page.keyboard.press('ArrowUp');
    await expect(option).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Enter');
    await expect(palette(page)).toHaveCount(0);
    await expect(heading(page)).toHaveText('Inbox');
    await expect(titles(page).last()).toHaveAccessibleName('Buy stamps/c');
    await expect(toast(page, 'Captured “Buy stamps/c”.')).toBeVisible();
    await expect(tab(page, 'All 6')).toBeVisible();
  });

  test('leaves the letters to whoever is typing, and to whoever turned them off (B24-002, B25-016)', async ({
    page,
  }) => {
    await signIn(page);
    await field(page).focus();
    await page.keyboard.type('c/');
    await expect(field(page)).toHaveValue('c/');
    await expect(palette(page)).toHaveCount(0);
    await field(page).fill('');

    await open(page, '/settings/general');
    const keys = page.getByRole('switch', { name: 'Single-key shortcuts' });
    await expect(keys).toBeChecked();
    await expect(keys).toHaveAccessibleDescription(
      'C and / open “Capture or search” when you aren’t typing.',
    );
    // It is on the page once, where it can be read, and not again beside the switch.
    await expect(page.getByText(/^C and \/ open/).filter({ visible: true })).toHaveCount(1);
    // The words beside the switch are its label, so a press on them changes it too.
    await page.getByText('Single-key shortcuts', { exact: true }).first().click();
    await expect(keys).not.toBeChecked();
    await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
    await open(page, '/');
    await page.keyboard.press('c');
    await page.keyboard.press('/');
    await expect(palette(page)).toHaveCount(0);
    await expect(trigger(page)).not.toHaveAttribute('aria-keyshortcuts', /\bC\b/);
    await page.keyboard.press('ControlOrMeta+k');
    await expect(palette(page)).toBeVisible();
  });

  test('is a sheet at the foot of a phone (B00-027 to 030, 036, B02-043, B24-018, 026, 027)', async ({
    browser,
    baseURL,
  }) => {
    const phone = await browser.newContext({
      viewport: WIDTHS.phone,
      isMobile: true,
      hasTouch: true,
      ignoreHTTPSErrors: true,
      ...(baseURL === undefined ? {} : { baseURL }),
    });
    const page = await phone.newPage();
    await signIn(page);
    for (const button of [
      trigger(page),
      page.getByRole('button', { name: 'Capture', exact: true }).first(),
    ]) {
      const { width, height } = await box(button);
      expect([Math.round(width), Math.round(height)]).toEqual([44, 44]);
    }
    await expect(trigger(page).locator('kbd').first()).toBeHidden();
    await page.getByRole('button', { name: 'Capture', exact: true }).first().tap();
    const sheet = palette(page);
    await expect(query(page)).toBeFocused();
    await expect.poll(async () => (await box(sheet)).bottom).toBe(WIDTHS.phone.height);
    expect(await css(sheet.locator('.palette'), 'border-bottom-left-radius')).toBe('0px');
    expect(await css(sheet.locator('.palette'), 'border-top-left-radius')).not.toBe('0px');
    const handle = sheet.locator('.cinder-command-palette__grabber');
    const { x, y, width, height } = await box(handle);
    expect([width, height, x]).toEqual([36, 4, (WIDTHS.phone.width - 36) / 2]);
    expect(y).toBeGreaterThan((await box(sheet)).y);
    expect(await css(handle, 'background-color')).not.toBe(
      await css(sheet.locator('.palette'), 'background-color'),
    );
    await expect(sheet.getByText('add to Inbox')).toBeHidden();
    await query(page).fill('Bought on the way home');
    const option = sheet.getByRole('option').first();
    expect((await box(option)).height).toBeGreaterThanOrEqual(44);
    await expect(option.getByText('↵')).toBeHidden();
    await option.tap();
    await expect(tasks(page)).toContainText('Bought on the way home');
    await expect(tasks(page)).toContainText('Typed on phone');
    await phone.close();
  });

  test('shows no keys on a tablet somebody touches (B00-027)', async ({ browser, baseURL }) => {
    for (const [hasTouch, keys] of [
      [true, 0],
      [false, 2],
    ] as const) {
      const tablet = await browser.newContext({
        viewport: WIDTHS.tablet,
        isMobile: hasTouch,
        hasTouch,
        ignoreHTTPSErrors: true,
        ...(baseURL === undefined ? {} : { baseURL }),
      });
      const page = await tablet.newPage();
      await signIn(page);
      expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(hasTouch);
      await expect(trigger(page).getByText('Search or capture')).toBeVisible();
      await expect(trigger(page).locator('kbd').filter({ visible: true })).toHaveCount(keys);
      await tablet.close();
    }
  });

  test('dims the page behind it (B24-022)', async ({ page }) => {
    await signIn(page);
    /** The colors the page is painted at its corners, whatever put them there. */
    const painted = async () => {
      const { width, height } = WIDTHS.desktop;
      await page.setViewportSize({ width, height });
      const image = (await page.screenshot({ animations: 'disabled' })).toString('base64');
      return page.evaluate(
        async ([bytes, points]) => {
          const binary = Uint8Array.from(atob(bytes), (letter) => letter.charCodeAt(0));
          const bitmap = await createImageBitmap(new Blob([binary], { type: 'image/png' }));
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d', {
            willReadFrequently: true,
          });
          canvas?.drawImage(bitmap, 0, 0);
          return points.map(([x, y]) =>
            [...(canvas?.getImageData(x, y, 1, 1).data ?? [])]
              .slice(0, 3)
              .reduce((a, b) => a + b, 0),
          );
        },
        [
          image,
          [
            [2, height - 2],
            [width - 20, height - 2],
            [width - 20, 2],
          ],
        ] as const,
      );
    };
    await page.emulateMedia({ colorScheme: 'light' });
    const before = await painted();
    await trigger(page).click();
    await expect(palette(page)).toBeVisible();
    const token = await palette(page).evaluate((dialog) => {
      const probe = document.createElement('i');
      probe.style.background = 'var(--cinder-overlay-backdrop)';
      dialog.insertAdjacentElement('beforeend', probe);
      const color = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return color;
    });
    await expect.poll(() => css(palette(page), 'background-color', '::backdrop')).toBe(token);
    // Every corner of a light page is darker once it is there.
    const after = await painted();
    for (const [index, light] of before.entries()) expect(after[index]).toBeLessThan(light - 60);
    await page.keyboard.press('Escape');
    await expect(palette(page)).toHaveCount(0);
    expect(await painted()).toEqual(before);
  });

  test('is one button wide on a desktop, with no Capture beside it (B00-029, 044)', async ({
    page,
  }) => {
    await signIn(page);
    const { width, height } = await box(trigger(page));
    expect(width).toBeGreaterThanOrEqual(300);
    expect(height).toBe(32);
    await expect(
      page.getByRole('banner').getByRole('button', { name: 'Capture', exact: true }),
    ).toHaveCount(0);
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`and every list is accessible, ${theme} (B02-025, B24-019, B59-012)`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await withCaptures(page, [...LEFT, ...FIVE]);
      for (const path of ['/inbox', '/inbox?show=skipped', '/inbox?show=done', '/history']) {
        await open(page, path);
        expect((await new AxeBuilder({ page }).analyze()).violations, path).toEqual([]);
      }
      await trigger(page).click();
      await query(page).fill('Buy milk');
      await expect(palette(page).locator('.palette')).toHaveCSS('opacity', '1');
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    });
  }
});

test.describe('a palette that can’t save', () => {
  test.use({ quiet: undefined });

  test('keeps the words, says so, and saves them once on another try (AC-1)', async ({ page }) => {
    await withCaptures(page, [], '/');
    // The first try is saved, and its answer is lost on the way back.
    await page.route('**/api/jsonrpc', async (route) => {
      if (route.request().postData()?.includes('inbox.capture') !== true) return route.continue();
      await route.fetch();
      return route.abort();
    });
    await trigger(page).click();
    await page.keyboard.type('Water the plants');
    await page.keyboard.press('Enter');
    await expect(palette(page)).toContainText('Couldn’t capture that');
    await expect(query(page)).toHaveValue('Water the plants');
    await page.unroute('**/api/jsonrpc');
    await palette(page).getByRole('button', { name: 'Try again' }).click();
    await expect(titles(page)).toHaveAccessibleName('Water the plants');
    await open(page, '/inbox');
    await expect(titles(page)).toHaveCount(1);
  });

  test('says so after it was closed, and has the words when it opens again', async ({ page }) => {
    await withCaptures(page, [], '/');
    const answer = Promise.withResolvers<void>();
    await page.route('**/api/jsonrpc', async (route) => {
      if (route.request().postData()?.includes('inbox.capture') !== true) return route.continue();
      await answer.promise;
      return route.abort();
    });
    await trigger(page).click();
    await page.keyboard.type('Water the plants');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await expect(palette(page)).toHaveCount(0);
    answer.resolve();
    await expect(toast(page, 'Couldn’t capture “Water the plants”.')).toBeVisible();
    await page.getByRole('button', { name: 'Open it' }).click();
    await expect(query(page)).toHaveValue('Water the plants');
    await expect(palette(page)).toContainText('Couldn’t capture that');
  });
});

test.describe('Capture history', () => {
  test('names the Inbox on a phone, also in wide text twice the size', async ({ page }) => {
    await page.setViewportSize(WIDTHS.phone);
    await signIn(page);
    await open(page, '/history');
    const trail = page.getByRole('navigation', { name: 'Breadcrumb' });
    const inbox = trail.getByRole('link', { name: 'Inbox' });
    const whole = () => inbox.evaluate((link) => link.scrollWidth <= link.clientWidth);
    expect(await whole()).toBe(true);
    await trail.locator('ol').evaluate((element) => {
      element.style.letterSpacing = '2px';
      element.style.fontSize = `${2 * Number.parseFloat(getComputedStyle(element).fontSize)}px`;
    });
    await expect(trail.locator('[aria-current="page"]')).toHaveCSS('font-size', /^(28|30)px$/);
    expect(await whole()).toBe(true);
  });

  test('sets the search in the page’s own size', async ({ page }) => {
    await withCaptures(page, LEFT, '/history');
    for (const viewport of [WIDTHS.tablet, WIDTHS.desktop]) {
      await page.setViewportSize(viewport);
      await expect(search(page)).toHaveCSS('font-size', '14px');
    }
  });

  test('says what became of each, the last one first (B59-001, 002, 005 to 010, 013, 014)', async ({
    page,
  }) => {
    await withCaptures(page, [...LEFT, ...FIVE], '/history');
    await expect(heading(page)).toHaveText('Capture history');
    await expect(main(page).locator('[aria-current="page"]')).toHaveText(/Inbox/);
    const trail = page.getByRole('navigation', { name: 'Breadcrumb' });
    await expect(trail.getByRole('link', { name: 'Inbox' })).toHaveAttribute('href', '/inbox');
    await expect(trail.locator('[aria-current="page"]')).toHaveText('Capture history');
    await expect(records(page)).toHaveCount(3);
    await expect(records(page).nth(0)).toContainText(
      /“Send the invoice to Ana”\s*Checked off\s*Checked off in the Inbox/,
    );
    await expect(records(page).nth(1)).toContainText(/“Organize the garage”\s*Clarified/);
    await expect(records(page).nth(2)).toContainText(
      /“That podcast about sleep”\s*Discarded\s*Discarded, nothing saved/,
    );
    await expect(page.getByRole('button', { name: /^Restore to Inbox/ })).toHaveCount(1);
    for (const [name, words] of [
      ['Clarified', 'Organize the garage'],
      ['Checked off', 'Send the invoice to Ana'],
      ['Discarded', 'That podcast about sleep'],
    ] as const) {
      await filter(page, name).click();
      await expect(records(page)).toHaveCount(1);
      await expect(records(page)).toContainText(words);
      await expect(filter(page, name)).toBeChecked();
    }
    await expect(page).toHaveURL(/\/history\?show=discarded$/);
    await page.goBack();
    await expect(filter(page, 'Checked off')).toBeChecked();
    await expect(records(page)).toContainText('Send the invoice to Ana');

    await page.getByRole('main').getByRole('link', { name: 'Inbox' }).focus();
    for (const next of [filter(page, 'Checked off'), search(page)]) {
      await page.keyboard.press('Tab');
      await expect(next).toBeFocused();
    }
  });

  test('finds one by its words, and marks them (B59-004, 020, UI-244, 245, 248)', async ({
    page,
  }) => {
    await withCaptures(page, LEFT, '/history');
    await search(page).pressSequentially('PODCAST');
    await expect(records(page)).toHaveCount(1);
    await expect(records(page).locator('mark')).toHaveText('podcast');
    await expect(page).toHaveURL(/\/history\?search=PODCAST$/);
    await expect(search(page)).toBeFocused();
    for (const near of ['invocie', 'ana, the INVOICE', 'invoïce']) {
      await search(page).fill(near);
      await expect(records(page)).toContainText('Send the invoice to Ana');
    }
    await filter(page, 'Discarded').click();
    await expect(page.getByText('No captures match this view.')).toBeVisible();
    await expect(page).toHaveURL(/show=discarded/);
    await open(page, page.url());
    await expect(search(page)).toHaveValue('invoïce');
    await page.getByRole('button', { name: 'Show all captures' }).click();
    await expect(records(page)).toHaveCount(3);
    await expect(search(page)).toHaveValue('');
    await expect(filter(page, 'All')).toBeChecked();
    await expect(search(page)).toBeFocused();
    await page.goBack();
    await expect(search(page)).toHaveValue('invoïce');
    await search(page).fill('garage');
    await filter(page, 'All').click();
    await expect(records(page)).toContainText('Organize the garage');
  });

  test('puts a discarded one back in the Inbox (AC-4)', async ({ page }) => {
    await withCaptures(page, LEFT, '/history');
    await page.getByRole('button', { name: 'Restore to Inbox: That podcast about sleep' }).click();
    await expect(heading(page)).toHaveText('Inbox');
    await expect(titles(page)).toHaveAccessibleName('That podcast about sleep');
    await expect(toast(page, '“That podcast about sleep” is back in the Inbox.')).toBeVisible();
    await page.getByRole('link', { name: 'Capture history' }).click();
    await expect(records(page)).toHaveCount(2);
  });

  test('says when nothing has left the Inbox (B59-019)', async ({ page }) => {
    await withCaptures(page, FIVE, '/history');
    await expect(
      page.getByText('Nothing has been checked off, clarified or discarded yet.'),
    ).toBeVisible();
    await expect(records(page)).toHaveCount(0);
    // There is nothing to filter or search yet, so the one thing to do is go back (UI-293).
    await expect(page.getByRole('search', { name: 'Capture history' })).toHaveCount(0);
    await page.getByRole('link', { name: 'Go to your Inbox' }).click();
    await expect(heading(page)).toHaveText('Inbox');
  });

  test('keeps the filters and the search while either is in use', async ({ page }) => {
    await withCaptures(page, FIVE, '/history?show=discarded');
    await expect(filter(page, 'Discarded')).toBeChecked();
    await expect(search(page)).toBeVisible();
    await page.getByRole('button', { name: 'Show all captures' }).click();
    await expect(page.getByRole('link', { name: 'Go to your Inbox' })).toBeVisible();
    await expect(search(page)).toHaveCount(0);
    await expect(page.locator('#history-list')).toBeFocused();
  });

  test('goes through a long history a page at a time', async ({ page }) => {
    const many = Array.from({ length: 102 }, (_, index) => ({
      text: `Old task ${index + 1}`,
      closed: { state: 'done', at: daysAgo(110 - index) },
    })) satisfies Seed[];
    await withCaptures(page, many, '/history');
    await expect(records(page)).toHaveCount(50);
    const pages = page.getByRole('navigation', { name: 'Pages' });
    await expect(pages).toContainText('1 to 50 of 102');
    await pages.getByRole('link', { name: 'Older' }).press('Enter');
    await expect(pages).toContainText('51 to 100 of 102');
    await expect(page.locator('#history-list')).toBeFocused();
    await pages.getByRole('link', { name: 'Page 3' }).click();
    await expect(records(page)).toHaveCount(2);
    await expect(pages).toContainText('101 to 102 of 102');
    // Back one page at a time, or straight to the start.
    await pages.getByRole('link', { name: 'Newer' }).click();
    await expect(records(page).first()).toContainText('Old task 52');
    await pages.getByRole('link', { name: 'Page 1' }).click();
    await expect(records(page).first()).toContainText('Old task 102');
  });

  test('is one column on a phone (B59-011)', async ({ page }) => {
    await page.setViewportSize(WIDTHS.phone);
    await withCaptures(page, LEFT, '/history');
    expect((await css(records(page).last(), 'grid-template-columns')).split(' ')).toHaveLength(1);
    const words = await box(records(page).last().getByText('Discarded, nothing saved'));
    const restore = await box(page.getByRole('button', { name: /^Restore/ }));
    expect(restore.y).toBeGreaterThan(words.bottom);
    expect(await sideways(page)).toBe(0);
  });
});

test.describe('Capture history that can’t be read or changed', () => {
  test.use({ quiet: undefined });

  test('says it is loading, and what to do when it doesn’t (B59-021, 022)', async ({ page }) => {
    await withCaptures(page, LEFT);
    const answer = Promise.withResolvers<void>();
    await page.route('**/api/jsonrpc', async (route) => {
      if (route.request().postData()?.includes('"history.list"') !== true) return route.continue();
      await answer.promise;
      return route.abort();
    });
    await withoutThePageRead(page, 'history');
    await page.getByRole('link', { name: 'Find an earlier capture' }).click();
    await expect(page.getByRole('status', { name: 'Loading capture history' })).toBeVisible();
    await expect(page.getByText('Nothing has been checked off')).toHaveCount(0);
    answer.resolve();
    const alert = pageAlert(page);
    await expect(alert).toContainText('Capture history didn’t load');
    await expect(alert).toContainText('Check your connection, then try again.');
    await page.unroute('**/api/jsonrpc');
    await alert.getByRole('button', { name: 'Try again' }).press('Enter');
    await expect(records(page)).toHaveCount(3);
    await expect(alert).toHaveCount(0);
    await expect(page.locator('#history-list')).toBeFocused();
  });

  test('keeps one that couldn’t be restored, for another try', async ({ page }) => {
    await withCaptures(page, LEFT, '/history');
    await refuse(page, 'inbox.restore');
    await page.setViewportSize({ width: 390, height: 500 });
    await page.getByRole('button', { name: /^Restore/ }).click();
    const alert = pageAlert(page);
    await expect(alert).toContainText('Couldn’t restore “That podcast about sleep”');
    await expect(alert).toBeInViewport({ ratio: 1 });
    await expect(records(page)).toHaveCount(3);
    await page.unroute('**/api/jsonrpc');
    await alert.getByRole('button', { name: 'Try again' }).click();
    await expect(titles(page)).toHaveAccessibleName('That podcast about sleep');
  });
});
