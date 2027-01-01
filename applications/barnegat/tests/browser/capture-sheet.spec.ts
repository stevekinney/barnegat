// Writing a longer capture: the sheet, its two editors, and what is saved from them. Each test
// names the design rows and requirements it checks.
import { AxeBuilder } from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { z } from 'zod';

import { WIDTHS, expect, inboxTitles, open, pageWidth, signIn, test } from './application.ts';

const sheet = (page: Page) => page.getByRole('dialog', { name: 'Capture', exact: true });
const text = (page: Page) => sheet(page).getByRole('textbox', { name: 'What has your attention?' });
const note = (page: Page) => sheet(page).getByRole('textbox', { name: 'Note' });
const button = (page: Page, name: string | RegExp) => sheet(page).getByRole('button', { name });
const add = (page: Page) => button(page, 'Add to Inbox');
const another = (page: Page) => button(page, /^Add and capture another/);
const addNote = (page: Page) => sheet(page).locator('summary');
const palette = (page: Page) => page.getByRole('dialog', { name: 'Capture or search' });
const query = (page: Page) => page.getByRole('combobox', { name: 'Capture or search' });
const toast = (page: Page, words: string | RegExp) =>
  page.getByRole('group', { name: 'Notification' }).getByText(words);

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (found === null) throw new Error('It is not drawn');
  return { ...found, bottom: found.y + found.height, right: found.x + found.width };
}

/** Opens the sheet from the palette, with these words typed there first. */
async function openSheet(page: Page, words = ''): Promise<void> {
  await page.keyboard.press('ControlOrMeta+k');
  await expect(query(page)).toBeFocused();
  if (words !== '') await page.keyboard.type(words);
  await page.keyboard.press('Shift+Enter');
  await expect(text(page)).toBeFocused();
}

/** What the page sends to save something. */
const sentSchema = z.object({
  method: z.string(),
  params: z
    .looseObject({
      id: z.string(),
      text: z.string(),
      note: z.string(),
      source: z.string(),
      captures: z.array(z.object({ id: z.string(), text: z.string() })),
    })
    .partial(),
});
type Sent = z.infer<typeof sentSchema>;

/** Keeps every save the page sends from now on, and answers it with `answer`. */
async function watchSaves(
  page: Page,
  answer: 'save' | 'lose the answer' | 'refuse' | Promise<void> = 'save',
): Promise<Sent[]> {
  const saves: Sent[] = [];
  await page.route('**/api/jsonrpc', async (route) => {
    const found = z
      .union([sentSchema.array(), sentSchema.transform((call) => [call])])
      .parse(route.request().postDataJSON())
      .filter(({ method }) => ['inbox.capture', 'inbox.split'].includes(method));
    if (found.length === 0) return route.continue();
    saves.push(...found);
    if (answer === 'refuse') return route.abort();
    if (answer === 'lose the answer') {
      await route.fetch();
      return route.abort();
    }
    if (typeof answer !== 'string') await answer;
    return route.continue();
  });
  return saves;
}

/** Holds every save the page sends from now on until the test answers it, the first one first. */
async function holdSaves(page: Page) {
  const saves: Sent[] = [];
  const waiting: ((answer: 'save' | 'refuse' | 'lose the answer') => Promise<void>)[] = [];
  await page.route('**/api/jsonrpc', async (route) => {
    const body = route.request().postData() ?? '';
    if (!/inbox\.(capture|split)/.test(body)) {
      await route.continue();
      return;
    }
    saves.push(
      ...z
        .union([sentSchema.array(), sentSchema.transform((one) => [one])])
        .parse(JSON.parse(body)),
    );
    waiting.push(async (answer) => {
      if (answer === 'lose the answer') await route.fetch();
      await (answer === 'save' ? route.continue() : route.abort());
    });
  });
  return {
    saves,
    async answer(answer: 'save' | 'refuse' | 'lose the answer'): Promise<void> {
      await expect.poll(() => waiting.length).toBeGreaterThan(0);
      await waiting.shift()?.(answer);
    },
  };
}

/** Types these lines in the sheet, each as a paragraph. */
async function typeLines(page: Page, ...lines: string[]): Promise<void> {
  for (const [index, line] of lines.entries()) {
    if (index > 0) await page.keyboard.press('Enter');
    await page.keyboard.type(line);
  }
}

test.describe('words written around a save', () => {
  // The browser itself logs a request that fails.
  test.use({ quiet: undefined });

  test('splits what is written when the button is pressed, however late it was typed (CAP-03)', async ({
    page,
  }) => {
    await signIn(page);
    const saves = await watchSaves(page);
    await openSheet(page);
    await typeLines(page, 'Alpha', 'Beta');
    const split = button(page, 'Split into 2 captures');
    await expect(split).toBeVisible();
    await page.keyboard.type(' by Friday');
    // The press comes in the same moment as the last letter, before the editor has settled.
    await split.evaluate((element: HTMLElement) => {
      element.click();
    });
    await expect(sheet(page)).toHaveCount(0);
    expect(saves[0]?.params.captures?.map((one) => one.text)).toEqual(['Alpha', 'Beta by Friday']);
    await expect(inboxTitles(page)).toHaveText(['Alpha', 'Beta by Friday']);
  });

  test('splits into as many as there are when the button is pressed (CAP-03)', async ({ page }) => {
    await signIn(page);
    const saves = await watchSaves(page);
    await openSheet(page);
    await typeLines(page, 'Alpha', 'Beta');
    const split = button(page, 'Split into 2 captures');
    await expect(split).toBeVisible();
    await page.keyboard.press('Enter');
    await page.keyboard.type('Gamma');
    await split.evaluate((element: HTMLElement) => {
      element.click();
    });
    await expect(sheet(page)).toHaveCount(0);
    await expect(inboxTitles(page)).toHaveText(['Alpha', 'Beta', 'Gamma']);

    await openSheet(page);
    await typeLines(page, 'Delta', 'E');
    await expect(split).toBeVisible();
    // The second line goes, so what is left is one capture.
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await split.evaluate((element: HTMLElement) => {
      element.click();
    });
    await expect(inboxTitles(page)).toHaveText(['Alpha', 'Beta', 'Gamma', 'Delta']);
    expect(saves.map(({ method }) => method)).toEqual(['inbox.split', 'inbox.capture']);
  });

  test('tries again with what is written by then', async ({ page }) => {
    await signIn(page);
    const held = await holdSaves(page);
    await openSheet(page);
    await typeLines(page, 'Alpha', 'Beta');
    await button(page, 'Split into 2 captures').click();
    await held.answer('refuse');
    const again = button(page, 'Try again');
    await expect(again).toBeFocused();
    await text(page).press('ControlOrMeta+End');
    // The last letters and the press come one after the other, before the message can go.
    await again.evaluate(async (element: HTMLElement) => {
      document.execCommand('insertText', false, ' by Friday');
      await Promise.resolve();
      element.click();
    });
    await held.answer('save');
    await expect(inboxTitles(page)).toHaveText(['Alpha', 'Beta by Friday']);
  });

  test('leaves no old failure over words that were handed over since', async ({ page }) => {
    await signIn(page);
    const held = await holdSaves(page);
    await openSheet(page);
    await typeLines(page, 'Alpha', 'Beta');
    await button(page, 'Split into 2 captures').click();
    await held.answer('refuse');
    await expect(sheet(page).getByRole('alert')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toHaveCount(0);

    await openSheet(page, 'Gamma');
    await expect(text(page).locator('p')).toHaveText(['Alpha', 'Beta', 'Gamma']);
    await expect(sheet(page).getByRole('alert')).toHaveCount(0);
    await button(page, 'Split into 3 captures').click();
    await held.answer('save');
    await expect(inboxTitles(page)).toHaveText(['Alpha', 'Beta', 'Gamma']);
  });

  for (const [answer, left, inbox] of [
    ['save', ['Beta'], ['Alpha', 'Beta']],
    ['refuse', ['Alpha', 'Beta'], ['Alpha Beta']],
  ] as const) {
    test(`keeps words handed over during a slow save, answered with ${answer}`, async ({
      page,
    }) => {
      await signIn(page);
      const held = await holdSaves(page);
      await openSheet(page, 'Alpha');
      await add(page).click();
      await page.keyboard.press('Escape');
      await expect(sheet(page)).toHaveCount(0);
      await openSheet(page, 'Beta');
      // Only what isn't on its way is here to be written in.
      await expect(text(page).locator('p')).toHaveText(['Beta']);
      await held.answer(answer);
      await expect(sheet(page).getByRole(answer === 'save' ? 'status' : 'alert')).toContainText(
        answer === 'save' ? 'Added to Inbox.' : 'Couldn’t save this capture',
      );
      await expect(text(page).locator('p')).toHaveText([...left]);
      await add(page).click();
      await held.answer('save');
      await expect(sheet(page)).toHaveCount(0);
      await expect(inboxTitles(page)).toHaveText([...inbox]);
      await open(page, '/inbox');
      await expect(inboxTitles(page)).toHaveText([...inbox]);
    });
  }

  test('keeps a line written while the one before it was saved, and nothing else', async ({
    page,
  }) => {
    await signIn(page);
    const held = await holdSaves(page);
    await openSheet(page, 'Alpha');
    await add(page).click();
    await text(page).press('ControlOrMeta+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Beta');
    await held.answer('save');
    await expect(sheet(page).getByRole('status')).toContainText('Added to Inbox.');
    await expect(text(page).locator('p')).toHaveText(['Beta']);
    await expect(text(page)).toBeFocused();
    await add(page).click();
    await held.answer('save');
    await expect(inboxTitles(page)).toHaveText(['Alpha', 'Beta']);
  });

  test('keeps the palette’s words when it opens again during a slow save', async ({ page }) => {
    await signIn(page);
    const held = await holdSaves(page);
    const addInPalette = async (words: string) => {
      await page.keyboard.press('ControlOrMeta+k');
      await expect(query(page)).toBeFocused();
      await expect(query(page)).toHaveValue('');
      await page.keyboard.type(words);
      await page.keyboard.press('Enter');
    };
    await addInPalette('Alpha');
    await page.keyboard.press('Escape');
    await expect(palette(page)).toHaveCount(0);
    await addInPalette('Beta');
    await held.answer('refuse');
    // The first one's failure is not about the words that are there now.
    await expect(query(page)).toHaveValue('Beta');
    await held.answer('save');
    await expect(palette(page)).toHaveCount(0);
    await expect(inboxTitles(page)).toHaveText(['Beta']);
    await page.keyboard.press('ControlOrMeta+k');
    await expect(query(page)).toHaveValue('Alpha');
    await expect(palette(page)).toContainText('Couldn’t capture that');
    // Looking at them and closing it again doesn't lose them either.
    await page.keyboard.press('Escape');
    await expect(palette(page)).toHaveCount(0);
    await page.keyboard.press('ControlOrMeta+k');
    await expect(query(page)).toHaveValue('Alpha');
    await page.keyboard.press('Enter');
    await held.answer('save');
    await expect(inboxTitles(page)).toHaveText(['Beta', 'Alpha']);
  });

  test('keeps what is typed in the palette while the words before it are saved', async ({
    page,
  }) => {
    await signIn(page);
    const held = await holdSaves(page);
    await page.keyboard.press('ControlOrMeta+k');
    await expect(query(page)).toBeFocused();
    await page.keyboard.type('Alpha');
    await page.keyboard.press('Enter');
    await page.keyboard.type(' and Beta');
    await held.answer('save');
    await expect(toast(page, 'Captured “Alpha”.')).toBeVisible();
    await page.keyboard.type(' too');
    await expect(query(page)).toHaveValue('Alpha and Beta too');
    await page.keyboard.press('Enter');
    await held.answer('save');
    await expect(inboxTitles(page)).toHaveText(['Alpha', 'Alpha and Beta too']);
  });
});

test.describe('the capture sheet', () => {
  test('opens over any page and closes back to it (B03-001, 002, 012, 015, 025, 026)', async ({
    page,
  }) => {
    await signIn(page);
    await open(page, '/settings/general');
    const opener = page.getByRole('button', { name: 'Search or capture' });
    for (const [theme, close] of [
      ['light', () => page.keyboard.press('Escape')],
      ['dark', () => button(page, 'Close').click()],
    ] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await opener.click();
      await page.keyboard.press('Enter');
      await expect(sheet(page)).toHaveAttribute('aria-modal', 'true');
      await expect(sheet(page).getByRole('heading')).toHaveText('Capture');
      await expect(sheet(page)).toContainText('No project, date or context needed.');
      await expect(text(page)).toBeFocused();
      const { x, y, width } = await box(sheet(page));
      expect([x, y, width]).toEqual([((await pageWidth(page)) - 640) / 2, 96, 640]);
      const surface = await sheet(page)
        .locator('.cinder-modal__panel')
        .evaluate((panel) => {
          const probe = document.createElement('i');
          probe.style.background = 'var(--cinder-surface-raised)';
          panel.insertAdjacentElement('beforeend', probe);
          const colors = [panel, probe].map((one) => getComputedStyle(one).backgroundColor);
          probe.remove();
          return colors;
        });
      expect(surface[0]).toBe(surface[1]);
      await close();
      await expect(sheet(page)).toHaveCount(0);
      await expect(page).toHaveURL(/\/settings\/general$/);
      await expect(opener).toBeFocused();
    }
  });

  test('saves the words and the note once, and goes to the Inbox (AC-1, B03-003, 006, 007, 011, B24-008, CAP-02, CAP-03)', async ({
    page,
  }) => {
    await signIn(page);
    await open(page, '/');
    const saves = await watchSaves(page);
    await openSheet(page, 'Ring the plumber');
    await expect(text(page)).toHaveText('Ring the plumber');
    await expect(text(page)).toHaveAttribute('aria-multiline', 'true');
    await expect.poll(async () => (await box(text(page))).height).toBeGreaterThanOrEqual(96);
    // The cursor is after what the palette handed over.
    await page.keyboard.type(' about the tap');
    await expect(note(page)).toBeHidden();
    await expect(addNote(page)).toHaveText('Add a noteOptional');
    expect((await box(addNote(page))).height).toBeGreaterThanOrEqual(32);
    await addNote(page).click();
    await note(page).click();
    await page.keyboard.type('Tuesdays are best');
    await addNote(page).click();
    await expect(note(page)).toBeHidden();
    await addNote(page).click();
    await expect(note(page)).toHaveText('Tuesdays are best');
    await add(page).click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/inbox$/);
    await expect(inboxTitles(page)).toHaveText(['Ring the plumber about the tap']);
    await expect(toast(page, 'Captured “Ring the plumber about the tap”.')).toBeVisible();
    expect(saves.map(({ params }) => ({ ...params, id: undefined }))).toEqual([
      { text: 'Ring the plumber about the tap', note: 'Tuesdays are best', source: 'typed' },
    ]);
  });

  test('takes one after another, straight after typing (B03-008, 018, 032, CAP-06)', async ({
    page,
  }) => {
    await signIn(page);
    const saves = await watchSaves(page);
    await openSheet(page);
    await page.keyboard.type('Alpha');
    await page.keyboard.press('Enter');
    await page.keyboard.type('and more');
    await expect(sheet(page)).toBeVisible();
    await expect(inboxTitles(page)).toHaveCount(0);
    // No pause between the last letter and the save: the editor reports a change only later.
    await page.keyboard.press('Shift+Enter');
    const status = sheet(page).getByRole('status');
    await expect(status).toContainText('Added to Inbox.');
    await expect(status).toContainText('Ready for the next one.');
    await expect(text(page)).toHaveText('');
    await expect(text(page)).toBeFocused();
    await page.keyboard.type('Beta');
    await another(page).click();
    await expect(text(page)).toHaveText('');
    await expect(text(page)).toBeFocused();
    expect(saves.map(({ params }) => params.text)).toEqual(['Alpha\n\nand more', 'Beta']);
    await page.keyboard.press('Escape');
    await expect(inboxTitles(page)).toHaveText(['Alpha and more', 'Beta']);
  });

  test('says what is missing, and saves nothing until it is there (UI-097)', async ({ page }) => {
    await signIn(page);
    const saves = await watchSaves(page);
    await openSheet(page);
    await add(page).click();
    await expect(sheet(page)).toContainText('Write what has your attention first.');
    await expect(text(page)).toBeFocused();
    await page.keyboard.press('Shift+Enter');
    await expect(sheet(page)).toBeVisible();
    expect(saves).toEqual([]);
    await page.keyboard.type('Now');
    await expect(sheet(page)).not.toContainText('Write what has your attention first.');
  });

  test('says that long words are too long, where it can be seen (UI-097)', async ({ page }) => {
    await signIn(page);
    const saves = await watchSaves(page);
    await openSheet(page);
    await text(page).fill('word '.repeat(2001));
    await another(page).click();
    await expect(sheet(page).getByText('Keep it under 10,000 characters.')).toBeInViewport();
    await expect(text(page)).toBeFocused();
    expect(saves).toEqual([]);
  });

  test('keeps what is written when it closes, and puts the palette’s words after it (B03-002, B24-009)', async ({
    page,
  }) => {
    await signIn(page);
    await openSheet(page);
    await page.keyboard.type('Half a thought');
    // Closed before the editor has reported the last letters.
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toHaveCount(0);
    // Nothing typed in the palette leaves the sheet as it was.
    await openSheet(page);
    await expect(text(page)).toHaveText('Half a thought');
    // A stray press outside leaves it open, with its words (UI-103).
    await page.mouse.click(100, 600);
    await expect(sheet(page)).toBeVisible();
    await expect(text(page)).toHaveText('Half a thought');
    await button(page, 'Close').click();
    await expect(sheet(page)).toHaveCount(0);
    await openSheet(page, 'Another one');
    await expect(text(page).locator('p')).toHaveText(['Half a thought', 'Another one']);
    await text(page).press('ControlOrMeta+a');
    await page.keyboard.press('Backspace');
    await expect
      .poll(async () => {
        await page.mouse.click(100, 600);
        return sheet(page).count();
      })
      .toBe(0);
  });

  test('offers to split several lines, each with the note (B03-028, CAP-03)', async ({ page }) => {
    await signIn(page);
    const saves = await watchSaves(page);
    await openSheet(page);
    await addNote(page).click();
    await note(page).click();
    await page.keyboard.type('For the weekend');
    await text(page).click();
    // A blank line is spacing, not a capture.
    for (const line of ['Alpha', '', 'Beta', 'Gamma']) {
      await page.keyboard.type(line);
      await page.keyboard.press('Enter');
    }
    const status = sheet(page).getByRole('status');
    await expect(status).toContainText('This looks like 3 captures');
    await expect(status).toContainText(
      'Each line can be its own capture, so each one is clarified on its own.',
    );
    // One button leads at a time (UI-056).
    await expect(button(page, 'Split into 3 captures')).toHaveClass(/variant-primary/);
    await expect(add(page)).not.toHaveClass(/variant-primary/);
    expect((await box(status)).bottom).toBeLessThanOrEqual((await box(text(page))).y);
    await button(page, 'Keep as one').click();
    await expect(status).toHaveText('');
    await another(page).click();
    await expect(status).toContainText('Added to Inbox.');
    for (const line of ['Delta', 'Epsilon']) {
      await page.keyboard.type(line);
      if (line === 'Delta') await page.keyboard.press('Enter');
    }
    await button(page, 'Split into 2 captures').click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(inboxTitles(page)).toHaveText(['Alpha Beta Gamma', 'Delta', 'Epsilon']);
    expect(saves.map(({ method }) => method)).toEqual(['inbox.capture', 'inbox.split']);
    expect(saves[0]?.params).toMatchObject({
      text: 'Alpha\n\nBeta\n\nGamma',
      note: 'For the weekend',
    });
    expect(saves[1]?.params.captures?.map((one) => one.text)).toEqual(['Delta', 'Epsilon']);
  });

  test('formats in place, and stores Markdown (AC-3, PLT-09, B03-019, 033)', async ({ page }) => {
    await signIn(page);
    const saves = await watchSaves(page);
    await openSheet(page);
    await addNote(page).click();
    const toolbars = sheet(page).getByRole('toolbar', { name: 'Formatting' });
    await expect(toolbars).toHaveCount(2);
    await expect(toolbars.first().getByRole('button')).toHaveCount(4);
    for (const tool of await toolbars.first().getByRole('button').all()) {
      const { width, height } = await box(tool);
      expect([width, height]).toEqual([28, 28]);
    }
    await text(page).click();
    await page.keyboard.type('Bring milk');
    await page.keyboard.press('Shift+ControlOrMeta+ArrowLeft');
    await page.keyboard.press('Shift+Home');
    await toolbars.first().getByRole('button', { name: 'Bold' }).click();
    await expect(text(page).locator('strong')).toHaveText('Bring milk');

    await button(page, 'Hide formatting').first().click();
    await expect(toolbars).toHaveCount(1);
    await expect(button(page, 'Hide formatting')).toHaveCount(1);
    await button(page, 'Show formatting').click();
    await expect(toolbars).toHaveCount(2);

    // Typed Markdown becomes formatting as it is typed.
    await text(page).press('ArrowRight');
    await page.keyboard.press('Enter');
    await page.keyboard.type('- eggs');
    await expect(text(page).locator('li')).toHaveText('eggs');
    await add(page).click();
    await expect(sheet(page)).toHaveCount(0);
    expect(saves[0]?.params.text).toBe('**Bring milk**\n\n- eggs');
  });

  test('takes pasted markup as words that can’t run (AC-3)', async ({ page }) => {
    await signIn(page);
    const saves = await watchSaves(page);
    const asked: string[] = [];
    page.on('request', (request) => asked.push(request.url()));
    await openSheet(page);
    await text(page).evaluate((surface) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData(
        'text/html',
        '<p>Call <b>Ana</b><img src="https://example.invalid/seen.png" onerror="window.ran = true"><script>window.ran = true</' +
          'script> <a href="javascript:window.ran = true">now</a></p>',
      );
      clipboardData.setData('text/plain', 'Call Ana now');
      surface.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
      );
    });
    await expect(text(page)).toContainText('Call Ana');
    await expect(text(page).locator('strong')).toHaveText('Ana');
    await expect(text(page).locator('script, [onerror], a[href^="javascript"]')).toHaveCount(0);
    await add(page).click();
    await expect(inboxTitles(page)).toHaveCount(1);
    expect(await page.evaluate(() => Reflect.get(window, 'ran'))).toBeUndefined();
    expect(asked.filter((address) => address.includes('example.invalid'))).toEqual([]);
    expect(saves[0]?.params.text).toContain('Call **Ana**');
    expect(saves[0]?.params.text).not.toContain('javascript:');
  });

  test('loads the editor and its styles only when it opens (A3-003)', async ({ page }) => {
    const loaded: string[] = [];
    page.on('response', (response) => {
      if (/capture-fields|editor|lazy/.test(response.url())) loaded.push(response.url());
    });
    await signIn(page);
    await open(page, '/history');
    expect(loaded).toEqual([]);
    await openSheet(page);
    expect(loaded.some((address) => address.includes('capture-fields'))).toBe(true);
    await expect(text(page)).toHaveCSS('padding', '10px 14px');
    await expect(text(page)).toHaveCSS('white-space', /pre-wrap|break-spaces/);
  });

  test('is worked by the keyboard, in order, without leaving (B03-016, 017)', async ({ page }) => {
    await signIn(page);
    await openSheet(page, 'Alpha');
    const frame = sheet(page).locator('.cinder-markdown-field__frame').first();
    const ring = await frame.evaluate((element) => {
      const { outlineWidth, outlineStyle, boxShadow, borderColor } = getComputedStyle(element);
      return { outlineWidth, outlineStyle, boxShadow, borderColor };
    });
    expect(
      ring.boxShadow !== 'none' || (ring.outlineStyle !== 'none' && ring.outlineWidth === '2px'),
      JSON.stringify(ring),
    ).toBe(true);
    const stops: string[] = [];
    const stopHere = () =>
      page.evaluate(() => {
        const held = document.activeElement;
        if (held === null || held.closest('dialog[open]') === null) return 'outside';
        const by = held.getAttribute('aria-labelledby');
        const named = by === null ? null : document.getElementById(by)?.textContent;
        return (held.getAttribute('aria-label') ?? named ?? held.textContent).trim();
      });
    for (let press = 0; press < 12; press += 1) {
      await page.keyboard.press('Tab');
      const stop = await stopHere();
      if (stop !== stops.at(-1)) stops.push(stop);
      if (stop === 'What has your attention?') break;
    }
    expect(stops).not.toContain('outside');
    expect(stops.map((stop) => stop.replace(/\s*⇧↵$/, ''))).toEqual([
      'Add a noteOptional',
      'Add and capture another',
      'Add to Inbox',
      'Close',
      'Hide formatting',
      'Bold',
      'What has your attention?',
    ]);
    // The buttons have the design's names, not the editor's (B03-019).
    for (const name of ['Bold', 'Italic', 'Link', 'Bulleted list']) {
      await expect(
        sheet(page).getByRole('toolbar', { name: 'Formatting' }).getByRole('button', {
          name,
          exact: true,
        }),
      ).toBeVisible();
    }
    // Escape closes the link panel first, and the sheet after it.
    await text(page).press('ControlOrMeta+a');
    await page.keyboard.press('ControlOrMeta+k');
    const panel = page.getByRole('dialog', { name: 'Insert Link' });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('textbox', { name: 'URL' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(sheet(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toHaveCount(0);
  });

  test('is a sheet at the foot of a phone (B03-013, 014, 021, 022, 024, PLT-08)', async ({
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
    // From the empty Inbox's own button (B02-041).
    await page.getByRole('button', { name: 'Capture something' }).tap();
    await expect(text(page)).toBeFocused();
    await expect.poll(async () => (await box(sheet(page))).bottom).toBe(WIDTHS.phone.height);
    const { x, width } = await box(sheet(page));
    expect([x, width]).toEqual([0, WIDTHS.phone.width]);
    const panel = sheet(page).locator('.cinder-modal__panel');
    await expect(panel).toHaveCSS('border-bottom-left-radius', '0px');
    await expect(panel).not.toHaveCSS('border-top-left-radius', '0px');
    const handle = await box(sheet(page).locator('.cinder-modal__grabber'));
    expect([handle.width, handle.height]).toEqual([36, 4]);
    const [first, second] = [await box(add(page)), await box(another(page))];
    expect(first.y).toBeLessThan(second.y);
    for (const one of [first, second]) {
      expect(one.height).toBeGreaterThanOrEqual(44);
      expect(one.width).toBe(358);
    }
    await expect(another(page).getByText('⇧↵')).toBeHidden();
    for (const tool of await sheet(page).getByRole('toolbar').getByRole('button').all()) {
      const { width: wide, height: tall } = await box(tool);
      expect([wide, tall]).toEqual([44, 44]);
    }
    await page.keyboard.type('Bought on the way home');
    await add(page).tap();
    await expect(inboxTitles(page)).toHaveText(['Bought on the way home']);
    await expect(page.getByRole('group', { name: 'Inbox tasks' })).toContainText('Typed on phone');

    // Four times the size on a small phone still leaves the words and the buttons in reach (UI-105).
    for (const height of [568, 256]) {
      await page.setViewportSize({ width: 320, height });
      await page.getByRole('button', { name: 'Capture', exact: true }).first().tap();
      await palette(page).getByRole('option', { name: 'Write a longer capture' }).tap();
      await expect(text(page)).toBeFocused();
      for (const one of [add(page), another(page)]) {
        await expect.poll(async () => (await box(one)).bottom).toBeLessThanOrEqual(height);
      }
      expect((await box(sheet(page))).y).toBeGreaterThanOrEqual(0);
      await button(page, 'Close').tap();
      await expect(sheet(page)).toHaveCount(0);
    }
    await phone.close();
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`is accessible, ${theme} (B03-012)`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await signIn(page);
      await openSheet(page, 'Alpha');
      await addNote(page).click();
      await text(page).press('End');
      await page.keyboard.press('Enter');
      await page.keyboard.type('Beta');
      await expect(button(page, 'Split into 2 captures')).toBeVisible();
      await expect(sheet(page).locator('.cinder-modal__panel')).toHaveCSS('opacity', '1');
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    });
  }
});

test.describe('a capture sheet that can’t save', () => {
  test.use({ quiet: undefined });

  test('saves once, however often it is pressed (B03-031)', async ({ page }) => {
    await signIn(page);
    const answer = Promise.withResolvers<void>();
    const saves = await watchSaves(page, answer.promise);
    await openSheet(page, 'Alpha');
    const [addWidth, anotherWidth] = [
      (await box(add(page))).width,
      (await box(another(page))).width,
    ];
    await page.keyboard.press('Shift+Enter');
    const saving = button(page, 'Saving…');
    // It is busy, not unavailable, so the keyboard can stay on it. Pressing it does nothing.
    await expect(saving).toHaveAttribute('aria-busy', 'true');
    await saving.press('Enter');
    await saving.click();
    await expect(another(page)).toBeDisabled();
    await expect(another(page).getByText('⇧↵')).toBeHidden();
    // Nothing moves under the pointer while it saves.
    expect((await box(saving)).width).toBeCloseTo(addWidth, 1);
    expect((await box(another(page))).width).toBeCloseTo(anotherWidth, 1);
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.press('ControlOrMeta+Enter');
    answer.resolve();
    await expect(sheet(page).getByRole('status')).toContainText('Added to Inbox.');
    expect(saves).toHaveLength(1);
    await expect(inboxTitles(page)).toHaveText(['Alpha']);
  });

  test('holds its buttons when a phone is turned while it saves', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await signIn(page);
    await watchSaves(page, new Promise<void>(() => undefined));
    await openSheet(page, 'Alpha');
    await page.setViewportSize({ width: 390, height: 844 });
    await add(page).click();
    await expect(button(page, 'Saving…')).toBeVisible();
    for (const height of [568, 256]) {
      await page.setViewportSize({ width: 320, height });
      for (const held of [button(page, 'Saving…'), another(page)]) {
        await expect(held).toBeInViewport({ ratio: 1 });
      }
    }
  });

  test('holds its buttons in a small window when the typeface is wide', async ({ page }) => {
    await signIn(page);
    await openSheet(page, 'Alpha');
    for (const held of [add(page), another(page)]) {
      await held.evaluate((element) => {
        element.style.letterSpacing = '1.5px';
      });
    }
    await page.setViewportSize({ width: 320, height: 256 });
    for (const held of [add(page), another(page)]) {
      await expect(held).toBeInViewport({ ratio: 1 });
    }
  });

  test('scrolls long words inside their frame, and not the sheet as well', async ({ page }) => {
    await signIn(page);
    await openSheet(page);
    const long = 'word '.repeat(1500);
    for (const size of [
      { width: 1280, height: 900 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(size);
      await text(page).fill(long);
      const body = sheet(page).locator('.cinder-modal__body');
      const spare = () => body.evaluate((area) => area.scrollHeight - area.clientHeight);
      await expect.poll(spare).toBe(0);
      if (await note(page).isHidden()) await addNote(page).click();
      await note(page).fill(long);
      await expect.poll(spare).toBe(0);
      await addNote(page).click();
      await expect(note(page)).toBeHidden();
    }
  });

  test('keeps the words and the note, and another try saves them once (AC-1, B03-029)', async ({
    page,
  }) => {
    await signIn(page);
    // The first try is saved, and its answer is lost on the way back.
    const lost = await watchSaves(page, 'lose the answer');
    await openSheet(page, 'Alpha');
    await addNote(page).click();
    await note(page).click();
    await page.keyboard.type('Why');
    await add(page).click();
    const alert = sheet(page).getByRole('alert');
    await expect(alert).toContainText('Couldn’t save this capture');
    await expect(alert).toContainText('Your text is still here. Nothing was added.');
    await expect(button(page, 'Try again')).toBeFocused();
    await expect(text(page)).toHaveText('Alpha');
    await expect(note(page)).toHaveText('Why');
    await page.unroute('**/api/jsonrpc');
    const saves = await watchSaves(page);
    await page.keyboard.press('Enter');
    await expect(sheet(page)).toHaveCount(0);
    await expect(inboxTitles(page)).toHaveText(['Alpha']);
    expect(saves[0]?.params).toEqual(lost[0]?.params);
    await open(page, '/inbox');
    await expect(inboxTitles(page)).toHaveCount(1);
  });

  test('tries a split again as the same captures (CAP-03)', async ({ page }) => {
    await signIn(page);
    const lost = await watchSaves(page, 'lose the answer');
    await openSheet(page);
    await page.keyboard.type('Alpha');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Beta');
    await button(page, 'Split into 2 captures').click();
    await expect(button(page, 'Try again')).toBeVisible();
    await page.unroute('**/api/jsonrpc');
    const saves = await watchSaves(page);
    await button(page, 'Try again').click();
    await expect(inboxTitles(page)).toHaveText(['Alpha', 'Beta']);
    expect(saves[0]?.params).toEqual(lost[0]?.params);
  });

  test('says so after it was closed, and has the words when it opens again', async ({ page }) => {
    await signIn(page);
    const answer = Promise.withResolvers<void>();
    await page.route('**/api/jsonrpc', async (route) => {
      if (route.request().postData()?.includes('inbox.capture') !== true) return route.continue();
      await answer.promise;
      return route.abort();
    });
    await openSheet(page, 'Alpha');
    await add(page).click();
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toHaveCount(0);
    answer.resolve();
    await expect(toast(page, 'Couldn’t capture “Alpha”.')).toBeVisible();
    await page.getByRole('button', { name: 'Open it' }).click();
    await expect(text(page)).toHaveText('Alpha');
    await expect(sheet(page).getByRole('alert')).toContainText('Couldn’t save this capture');
  });

  test('keeps the words on this device when the session ends', async ({ page }) => {
    await signIn(page);
    await openSheet(page, 'Alpha');
    await page.context().clearCookies();
    await add(page).click();
    const alert = sheet(page).getByRole('alert');
    await expect(alert).toContainText('Your session ended');
    await expect(alert).toContainText('What you wrote is kept on this device until you’re back.');
    await text(page).press('End');
    await page.keyboard.type(' and more');
    await expect
      .poll(() => page.evaluate(() => JSON.stringify(Object.entries(sessionStorage))))
      .toContain('Alpha and more');
  });

  test('says when the editor won’t load, and tries again (A3-003)', async ({ page }) => {
    await signIn(page);
    await page.route(/capture-fields/, (route) => route.abort());
    await page.keyboard.press('ControlOrMeta+k');
    await expect(query(page)).toBeFocused();
    await page.keyboard.type('Alpha');
    await page.keyboard.press('Shift+Enter');
    await expect(sheet(page).getByRole('alert')).toContainText('Couldn’t open the editor');
    await expect(button(page, 'Try again')).toBeFocused();
    // The words stay in sight, and can still be saved.
    await expect(sheet(page).getByRole('alert')).toContainText('What you wrote is kept.');
    await expect(sheet(page).getByLabel('What has your attention?')).toHaveValue('Alpha');
    await expect(add(page)).toBeEnabled();
    await page.unroute(/capture-fields/);
    await button(page, 'Try again').click();
    await expect(text(page)).toHaveText('Alpha');
    await expect(text(page)).toBeFocused();
  });

  test('offers no save while there are no words and no editor', async ({ page }) => {
    await signIn(page);
    await page.route(/capture-fields/, (route) => route.abort());
    await page.keyboard.press('ControlOrMeta+k');
    await expect(query(page)).toBeFocused();
    await page.keyboard.press('Shift+Enter');
    await expect(sheet(page).getByRole('alert')).toContainText('Couldn’t open the editor');
    await expect(sheet(page).getByRole('alert')).not.toContainText('What you wrote');
    await expect(add(page)).toBeDisabled();
    await expect(button(page, /^Add and capture another/)).toBeDisabled();
    await page.unroute(/capture-fields/);
    await button(page, 'Try again').click();
    await expect(add(page)).toBeEnabled();
  });
});
