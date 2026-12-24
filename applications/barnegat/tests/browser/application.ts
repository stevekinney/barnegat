// What the browser tests share: a signed-in person of their own, and a page that has started.
import { expect, test as base, type Page } from '@playwright/test';

/** The widths the design draws: a phone, a tablet, a small window and a desktop. */
export const WIDTHS = {
  phone: { width: 390, height: 844 },
  tablet: { width: 834, height: 1194 },
  small: { width: 1000, height: 800 },
  desktop: { width: 1280, height: 900 },
} as const;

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

/** Captures through the Inbox page's own form. */
export async function capture(page: Page, text: string): Promise<void> {
  await page.getByRole('textbox', { name: 'Capture a task' }).fill(text);
  await page.getByRole('button', { name: 'Capture', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Inbox tasks' }).getByText(text)).toBeVisible();
}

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
