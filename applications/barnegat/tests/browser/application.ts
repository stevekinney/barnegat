// What the browser tests share: a signed-in person of their own, and a page that has started.
import { expect, test as base, type Page } from '@playwright/test';

/** The widths the design draws: a phone, a tablet, a small window and a desktop. */
export const WIDTHS = {
  phone: { width: 390, height: 844 },
  tablet: { width: 834, height: 1194 },
  small: { width: 1000, height: 800 },
  desktop: { width: 1280, height: 900 },
} as const;

/**
 * How wide the page can be. The window keeps room at its edge for a scrollbar where the system
 * gives one a place of its own, as Linux does and a Mac and a phone don't.
 */
export const pageWidth = (page: Page): Promise<number> =>
  page.evaluate(() => document.body.getBoundingClientRect().width);

/** How far past its own width the page scrolls sideways. */
export const sideways = (page: Page): Promise<number> =>
  page.evaluate(
    () => document.documentElement.scrollWidth - document.body.getBoundingClientRect().width,
  );

/** Opens an address and waits until the page's own code runs. Before that a click is lost. */
export async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await started(page);
}

export async function started(page: Page): Promise<void> {
  await expect(page.locator('#svelte-announcer')).toBeAttached();
}

/**
 * Signs a new person in through the development sign-in, which only a development server has, and
 * answers with their name.
 */
export async function signIn(page: Page): Promise<string> {
  const name = `Browser test ${crypto.randomUUID()}`;
  const response = await page.goto('/development/sign-in');
  expect(
    response?.status(),
    'The browser tests need a development server, which has the development sign-in',
  ).toBe(200);
  // Every run leaves its people on this page, so its button is a long scroll away. Enter in the
  // field sends the same form without waiting for that scroll to stop.
  const displayName = page.locator('input[name="displayName"]');
  await displayName.fill(name);
  await displayName.press('Enter');
  await page.waitForURL('**/inbox');
  await started(page);
  return name;
}

/** The words of each capture the Inbox lists. */
export const inboxTitles = (page: Page) =>
  page.getByRole('group', { name: 'Inbox tasks' }).locator('[id^="inbox-title-"]');

/** What the page itself warns of. The frame keeps an empty place for its notifications. */
export const pageAlert = (page: Page) => page.getByRole('main').getByRole('alert');

/** The button of the Inbox page's own form. A phone's top bar has a Capture button too. */
export const captureButton = (page: Page) =>
  page
    .getByRole('form', { name: 'Capture', exact: true })
    .getByRole('button', { name: 'Capture', exact: true });

/** Captures through the Inbox page's own form. */
export async function capture(page: Page, text: string): Promise<void> {
  await page.getByRole('textbox', { name: 'Capture a task' }).fill(text);
  await captureButton(page).click();
  await expect(inboxTitles(page).filter({ hasText: text })).toBeVisible();
}

/** One capture as the development seeding takes it. */
export interface Seed {
  readonly text: string;
  readonly source?: 'typed' | 'phone';
  readonly capturedAt?: string;
  readonly skippedAt?: string;
  readonly draft?: { readonly stage: string };
  readonly closed?: { readonly state: 'clarified' | 'done' | 'discarded'; readonly at?: string };
}

/** Gives the signed-in person these captures, oldest first. Only a development server can. */
export async function seed(page: Page, captures: readonly Seed[]): Promise<void> {
  const status = await page.evaluate(async (body) => {
    const headers = { 'content-type': 'application/json' };
    return (await fetch('/api/development/seed-captures', { method: 'POST', headers, body }))
      .status;
  }, JSON.stringify({ captures }));
  expect(status).toBe(200);
}

/** The time so many days before now. */
export const daysAgo = (days: number): string =>
  new Date(Date.now() - days * 86_400_000).toISOString();

/** A test that fails when the page logs an error or throws. */
export const test = base.extend<{ quiet: void }>({
  quiet: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on('pageerror', (error) => problems.push(String(error)));
      page.on('console', (message) => {
        if (message.type() === 'error' || message.type() === 'warning') {
          problems.push(message.text());
        }
      });
      await use();
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
