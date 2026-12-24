// The shell, the Settings frame, the More page and the status banners with everything the design
// draws in them, most of which has not shipped. Each test names the design rows it checks.
import { AxeBuilder } from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';

import { WIDTHS, expect, test } from './application.ts';

const VIEWS = [
  ['Home', '/'],
  ['Inbox', '/inbox'],
  ['Actions', '/actions'],
  ['Projects', '/projects'],
  ['People', '/people'],
  ['Calendar', '/calendar'],
  ['Library', '/library'],
  ['Review', '/review'],
  ['Settings', '/settings'],
] as const;
const NOT_A_TAB = ['Projects', 'People', 'Calendar', 'Library', 'Settings'];

const main = (page: Page) => page.getByRole('navigation', { name: 'Main' });
const link = (page: Page, name: string) =>
  main(page).getByRole('link', { name: new RegExp(`^${name}`) });
const tasks = (page: Page) => page.getByRole('group', { name: 'Inbox tasks' });
const style = (locator: Locator, property: string, pseudo?: string) =>
  locator.evaluate(
    (element, [name, part]) => getComputedStyle(element, part).getPropertyValue(name),
    [property, pseudo] as const,
  );
async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (found === null) throw new Error('It is not drawn');
  return { ...found, bottom: found.y + found.height, right: found.x + found.width };
}
/** Where the words themselves are, without the space their element keeps around them. */
const ink = (locator: Locator) =>
  locator.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const { left, top, bottom } = range.getBoundingClientRect();
    return { left, top, bottom };
  });
/** What a Cinder color token paints on this page. */
const token = (page: Page, name: string) =>
  page.evaluate((variable) => {
    const probe = document.createElement('span');
    probe.style.color = `var(${variable})`;
    document.querySelector('main')?.appendChild(probe);
    const { color } = getComputedStyle(probe);
    probe.remove();
    return color;
  }, name);

/** The WCAG contrast ratio of two colors, as this browser paints them. */
const contrast = (page: Page, one: string, other: string) =>
  page.evaluate(
    (colors) => {
      const context = document
        .createElement('canvas')
        .getContext('2d', { willReadFrequently: true });
      if (context === null) throw new Error('No canvas');
      const luminances = colors.map((color) => {
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        const [red = 0, green = 0, blue = 0] = [...context.getImageData(0, 0, 1, 1).data]
          .map((value) => value / 255)
          .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
        return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
      });
      return (Math.max(...luminances) + 0.05) / (Math.min(...luminances) + 0.05);
    },
    [one, other],
  );

test.beforeEach(async ({ page, context }) => {
  const fixture = process.env['SHELL_FIXTURE_ADDRESS'];
  if (fixture === undefined) throw new Error('The shell fixture is not running');
  // A path alone means the fixture here, not the application.
  await context.route(
    (url) => url.origin === 'http://fixture.test',
    async (route) => {
      const { pathname, search } = new URL(route.request().url());
      await route.fulfill({ response: await route.fetch({ url: fixture + pathname + search }) });
    },
  );
  await page.setViewportSize(WIDTHS.desktop);
});

async function draw(page: Page, path: string): Promise<void> {
  await page.goto(`http://fixture.test${path}`);
  await expect(page.locator('main#main')).toBeVisible();
}

test.describe('the sidebar', () => {
  test('is the Main navigation, and stays while the page scrolls (B00-001, 034)', async ({
    page,
  }) => {
    await draw(page, '/');
    const sidebar = main(page).locator('xpath=ancestor::aside');
    expect((await box(sidebar)).width).toBe(240);
    expect(await style(sidebar, 'border-inline-end-width', '::after')).toBe('1px');
    expect(await style(sidebar, 'border-inline-end-color', '::after')).toBe(
      await token(page, '--cinder-border'),
    );
    await page.evaluate(() => scrollTo(0, 400));
    expect(await page.evaluate(() => scrollY)).toBe(400);
    const { y, height } = await box(sidebar);
    expect([y, height]).toEqual([0, WIDTHS.desktop.height]);
  });

  test('lists every view in order, and Settings at its foot (B00-002 to 010, 014)', async ({
    page,
  }) => {
    await draw(page, '/');
    const links = main(page).getByRole('link');
    await expect(links).toHaveText(['Barnegat', ...VIEWS.map(([name]) => name)]);
    const brand = links.first();
    await expect(brand).toHaveAttribute('href', '/inbox');
    expect((await box(brand)).height).toBe(52);
    await expect(brand.locator('svg')).toHaveAttribute('aria-hidden', 'true');
    const [home, inbox] = [await box(link(page, 'Home')), await box(link(page, 'Inbox'))];
    expect(home.height).toBe(32);
    expect(inbox.y - home.bottom).toBe(2);

    const [settings, review] = [await box(link(page, 'Settings')), await box(link(page, 'Review'))];
    expect(WIDTHS.desktop.height - settings.bottom).toBeLessThanOrEqual(16);
    expect(settings.y - review.bottom).toBeGreaterThanOrEqual(16);
    for (const [name, path] of VIEWS) {
      await link(page, name).click();
      await expect(page).toHaveURL(`http://fixture.test${path}`);
    }
  });

  test('marks exactly one open view, on its page and the pages below (B00-012)', async ({
    page,
  }) => {
    for (const [name, path] of [...VIEWS, ['Projects', '/projects/one'] as const]) {
      await draw(page, path);
      const open = main(page).locator('[aria-current="page"]');
      await expect(open).toHaveText(name);
      expect(await style(open, 'background-color')).toBe(
        await token(page, '--cinder-selected-background'),
      );
      expect(await style(open.locator('svg'), 'color')).toBe(
        await token(page, '--cinder-accent-text'),
      );
      expect(await style(open, 'font-weight')).toBe('600');
    }
  });

  test('counts what waits in the Inbox and nothing else (B00-013)', async ({ page }) => {
    for (const [query, name] of [
      ['?count=3', 'Inbox 3 unprocessed'],
      ['?count=1000', 'Inbox 999+ unprocessed'],
      ['?count=0', 'Inbox 0 unprocessed'],
      ['', 'Inbox'],
    ] as const) {
      await draw(page, `/${query}`);
      await expect(link(page, 'Inbox')).toHaveAccessibleName(name);
      const others = main(page).getByRole('link').filter({ hasNotText: 'Inbox' });
      expect((await others.allTextContents()).join('')).not.toMatch(/\d/);
    }
  });

  test('shows the pointer and the keyboard (B00-015, 042)', async ({ page }) => {
    await draw(page, '/');
    const ring = await token(page, '--cinder-ring-color');
    const inbox = link(page, 'Inbox');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    const brand = main(page).getByRole('link', { name: 'Barnegat' });
    await expect(brand).toBeFocused();
    expect(await style(brand, 'outline-color')).toBe(ring);
    expect(await style(brand, 'outline-offset')).toBe('-2px');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(inbox).toBeFocused();
    expect(await style(inbox, 'box-shadow')).toContain(ring);
    expect(await style(inbox, 'box-shadow')).toContain('inset');
    await inbox.hover();
    await expect
      .poll(() => style(inbox, 'background-color'))
      .toBe(await token(page, '--cinder-surface-hover'));
  });

  test('narrows on a tablet and hides nothing (B00-016, 017, B63-016)', async ({ page }) => {
    for (const [width, sidebar, padding] of [
      [1280, 240, '24px'],
      [1101, 240, '24px'],
      [1100, 208, '20px'],
      [834, 208, '20px'],
      [820, 208, '20px'],
      [761, 208, '20px'],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      await draw(page, '/');
      expect((await box(main(page).locator('xpath=ancestor::aside'))).width).toBe(sidebar);
      expect(await style(page.locator('main'), 'padding-inline-start')).toBe(padding);
      for (const [name] of VIEWS) await expect(link(page, name)).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole('link', { name: 'More' })).toHaveCount(0);
    }
  });
});

test.describe('the tabs on a phone', () => {
  test.beforeEach(({ page }) => page.setViewportSize(WIDTHS.phone));

  test('are five equal columns at the foot of the page (B00-018, 019, 043, B63-008, 015)', async ({
    page,
  }) => {
    await draw(page, '/?count=3');
    const tabs = main(page).getByRole('link');
    await expect(tabs).toHaveText(['Home', 'Inbox', 'Actions', 'Review', 'More']);
    const boxes = [];
    for (const tab of await tabs.all()) boxes.push(await box(tab));
    const widths = boxes.map(({ width }) => width);
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1);
    expect(Math.min(...widths)).toBeGreaterThanOrEqual(44);
    expect(boxes.map(({ height }) => height)).toEqual([48, 48, 48, 48, 48]);
    const icon = await box(tabs.first().locator('svg'));
    expect([icon.width, icon.height]).toEqual([22, 22]);

    const bar = main(page);
    expect(await style(bar, 'padding')).toBe('4px 4px 20px');
    expect(await style(bar, 'border-top-width')).toBe('1px');
    for (const top of [0, 300, 10_000]) {
      await page.evaluate((y) => scrollTo(0, y), top);
      expect((await box(bar)).bottom).toBe(WIDTHS.phone.height);
    }
    // The end of the page is above the tabs, not behind them (B00-021).
    const last = page.getByText('Line 40 of a page');
    expect((await box(last)).bottom).toBeLessThanOrEqual((await box(bar)).y);
    expect(await style(page.locator('main'), 'padding')).toBe('16px 16px 24px');
    // The count is for the sidebar.
    await expect(page.getByText('unprocessed')).toBeHidden();
  });

  test('color the open one, and More for a view with no tab (B00-020)', async ({ page }) => {
    for (const [name, path] of [...VIEWS, ['More', '/more'] as const]) {
      await draw(page, path);
      const accent = await token(page, '--cinder-accent-text');
      const colored = [];
      for (const tab of await main(page).getByRole('link').all()) {
        if ((await style(tab, 'color')) === accent) colored.push(await tab.textContent());
        expect(await style(tab, 'background-color')).toBe('rgba(0, 0, 0, 0)');
      }
      const tab = NOT_A_TAB.includes(name) ? 'More' : name;
      expect(colored.map((text) => text?.trim())).toEqual([tab]);
      // The tab is the open page's own, except when it only stands for one under it.
      await expect(main(page).locator('[aria-current="page"]')).toHaveText(
        NOT_A_TAB.includes(name) ? [] : [tab],
      );
    }
  });
});

test.describe('the top bar', () => {
  test('is 52 pixels tall and says where the page sits (B00-022, 023, 045, 050)', async ({
    page,
  }) => {
    for (const { width, height } of [...Object.values(WIDTHS), { width: 900, height: 900 }]) {
      await page.setViewportSize({ width, height });
      await draw(page, '/');
      expect((await box(page.getByRole('banner'))).height).toBe(52);
      const trail = page.getByRole('navigation', { name: 'Breadcrumb' });
      await expect(trail).toHaveText('Home');
      await expect(trail.locator('[aria-current="page"]')).toHaveText('Home');
    }
    await page.setViewportSize(WIDTHS.desktop);
    await draw(page, '/projects?trail=Projects,Move house');
    const trail = page.getByRole('navigation', { name: 'Breadcrumb' });
    await expect(trail.getByRole('link')).toHaveText(['Projects']);
    await expect(trail.locator('[aria-current="page"]')).toHaveText('Move house');
    await expect(trail.getByText('›')).toHaveAttribute('aria-hidden', 'true');
    await draw(page, '/nowhere');
    await expect(trail).toHaveText('Barnegat');
  });

  test('keeps the last three steps on one line on a phone (B00-024)', async ({ page }) => {
    await page.setViewportSize(WIDTHS.phone);
    const names = [
      'Projects',
      'Move out of the old house',
      'Find somewhere to live by the summer',
      'Measure every room before the movers come',
    ];
    await draw(page, `/projects?trail=${names.join(',')}`);
    const steps = page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('listitem');
    await expect(steps).toHaveText(names.slice(1).map((name) => new RegExp(name)));
    const bar = await box(page.getByRole('banner'));
    expect(bar.height).toBe(52);
    const boxes = [];
    for (const step of await steps.all()) boxes.push(await box(step));
    expect(new Set(boxes.map(({ y, height }) => Math.round(y + height / 2))).size).toBe(1);
    expect(Math.max(...boxes.map(({ height }) => height))).toBeLessThan(30);
    expect(boxes.at(-1)?.right).toBeLessThanOrEqual(bar.width);
    const trail = await box(page.getByRole('navigation', { name: 'Breadcrumb' }));
    expect((boxes.at(-1)?.width ?? 0) / trail.width).toBeLessThanOrEqual(0.65);
  });
});

test.describe('for a keyboard and a screen reader', () => {
  test('the page starts with a way past the navigation (B00-035, 046)', async ({ page }) => {
    await draw(page, '/projects?trail=Projects,Move house');
    const landmarks = await page
      .locator('nav[aria-label="Main"], header, main')
      .evaluateAll((found) =>
        found
          .filter((element) => element.checkVisibility())
          .map((element) => element.tagName.toLowerCase()),
      );
    expect(landmarks).toEqual(['nav', 'header', 'main']);
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to your tasks' });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport({ ratio: 1 });
    // The working app draws it flat, 12 pixels in from both edges, with only the focus ring around it.
    const { x, y } = await box(skip);
    const words = await ink(skip);
    expect({ x, y, inset: words.left - x }).toEqual({ x: 12, y: 12, inset: 16 });
    expect(await style(skip, 'box-shadow')).toBe('none');
    expect(await style(skip, 'outline-width')).toBe('2px');
    const order = [];
    for (let step = 0; step < 11; step += 1) {
      await page.keyboard.press('Tab');
      order.push(await page.locator(':focus').innerText());
    }
    expect(order).toEqual(['Barnegat', ...VIEWS.map(([name]) => name), 'Projects']);
    await skip.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('main#main')).toBeFocused();
  });

  test('nothing moves for someone who asked for that (B00-037)', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await draw(page, '/settings/general');
    const durations = await page
      .locator('a, button, input, [role="radiogroup"]')
      .evaluateAll((controls) =>
        controls
          .flatMap((control) => [control, ...control.querySelectorAll('*')])
          .flatMap((element) => {
            const { transitionDuration, animationDuration } = getComputedStyle(element);
            return [...transitionDuration.split(', '), animationDuration];
          }),
      );
    expect(new Set(durations)).toEqual(new Set(['0s']));
  });

  for (const theme of ['light', 'dark'] as const) {
    for (const [name, viewport] of Object.entries(WIDTHS)) {
      test(`every page is accessible, ${name}, ${theme} (B00-034, 035, B25-011, B63-011, 012)`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme: theme });
        await page.setViewportSize(viewport);
        for (const path of [
          '/?count=3&trail=Projects,Move house&banners=signed-out,offline,back-online',
          '/settings/general?failed',
          '/settings/data?saved',
          '/more',
        ]) {
          await draw(page, path);
          const { violations } = await new AxeBuilder({ page }).analyze();
          expect(violations.map(({ id, nodes }) => [id, nodes.map((node) => node.html)])).toEqual(
            [],
          );
        }
      });
    }
  }
});

test.describe('the frame of Settings', () => {
  const SECTIONS = [
    ['General', '/settings/general'],
    ['Contexts and areas', '/settings/lists'],
    ['Weekly review', '/settings/review'],
    ['Sign-in and devices', '/settings/devices'],
    ['Connected clients', '/settings/clients'],
    ['Assistant', '/settings/assistant'],
    ['Research agents', '/settings/agents'],
    ['Data', '/settings/data'],
    ['Notifications', '/settings/notifications'],
  ] as const;

  test('opens every section by its address and by its tab (B25-001 to 003, 014, 079)', async ({
    page,
  }) => {
    for (const [name, path] of SECTIONS) {
      await draw(page, path);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Settings');
      await expect(page.getByRole('tab', { selected: true })).toHaveText(name);
      const panel = page.getByRole('tabpanel', { name });
      await expect(panel.getByRole('heading').first()).toHaveText(name);
      await expect(panel.getByRole('heading', { level: 2 })).toHaveCount(1);
      const tab = page.getByRole('tab', { selected: true });
      expect(await tab.getAttribute('aria-controls')).toBe(await panel.getAttribute('id'));
      expect(await panel.getAttribute('aria-labelledby')).toBe(await tab.getAttribute('id'));
    }
    const list = page.getByRole('tablist', { name: 'Settings sections' });
    await expect(list).toHaveAttribute('aria-orientation', 'vertical');
    await expect(list.getByRole('tab')).toHaveText(SECTIONS.map(([name]) => name));
    for (const [name, path] of SECTIONS) {
      await list.getByRole('tab', { name }).click();
      await expect(page).toHaveURL(`http://fixture.test${path}`);
      await expect(page.getByRole('tabpanel', { name })).toBeVisible();
    }
    await page.goBack();
    await expect(page.getByRole('tab', { selected: true })).toHaveText('Data');
  });

  test('works by keyboard, with a ring around the focused tab (B25-004)', async ({ page }) => {
    await draw(page, '/settings/general');
    const tab = (name: string) => page.getByRole('tab', { name });
    await tab('General').focus();
    for (const [key, name] of [
      ['ArrowDown', 'Contexts and areas'],
      ['End', 'Notifications'],
      ['ArrowUp', 'Data'],
      ['Home', 'General'],
      ['ArrowDown', 'Contexts and areas'],
    ] as const) {
      await page.keyboard.press(key);
      await expect(tab(name)).toBeFocused();
    }
    expect(await style(tab('Contexts and areas'), 'outline-width')).toBe('2px');
    expect(await style(tab('Contexts and areas'), 'outline-offset')).toBe('2px');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('http://fixture.test/settings/lists');
    await expect(tab('Contexts and areas')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('tabpanel')).toBeFocused();
  });

  test('puts the tabs beside the section, and above it when narrow (B25-001, 006, 007, 069)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 700 });
    await draw(page, '/settings/general');
    const list = page.getByRole('tablist');
    const panel = page.getByRole('tabpanel');
    const [column, section] = [await box(list), await box(panel)];
    expect(column.width).toBe(200);
    expect(section.x - column.right).toBe(40);
    expect(section.width).toBeLessThanOrEqual(760);
    expect(section.right - column.x).toBeLessThanOrEqual(1040);
    expect(await style(panel, 'row-gap')).toBe('28px');
    expect(await style(list, 'position')).toBe('sticky');
    expect(await style(list, 'top')).toBe('76px');
    const [open, closed] = [
      page.getByRole('tab', { selected: true }),
      page.getByRole('tab', { name: 'Data' }),
    ];
    expect(await style(open, 'font-weight')).toBe('600');
    expect(await style(open, 'color')).toBe(await token(page, '--cinder-accent-text'));
    expect(await style(closed, 'color')).toBe(await token(page, '--cinder-text-muted'));
    // A bar inside the open tab's leading edge, which no other tab has.
    expect(await style(open, 'background-color', '::after')).toBe(
      await token(page, '--cinder-accent-solid'),
    );
    expect(await style(open, 'left', '::after')).toBe('0px');
    expect(await style(open, 'width', '::after')).toBe('3px');
    expect(await style(closed, 'content', '::after')).toBe('none');

    await page.setViewportSize({ width: 834, height: 900 });
    expect((await box(panel)).y).toBeGreaterThan((await box(list)).bottom);
    expect(await style(list, 'position')).toBe('static');
    expect(await style(list, 'gap')).toBe('6px');
    expect(await style(closed, 'padding')).toBe('6px 12px');
    expect(await style(closed, 'box-shadow')).toContain('inset');
    expect(await style(open, 'box-shadow')).toBe(
      `${await token(page, '--cinder-accent-solid')} 0px 0px 0px 1px inset`,
    );
    expect(await style(open, 'content', '::after')).toBe('none');
    expect(parseFloat(await style(closed, 'border-radius'))).toBeGreaterThan(16);
    const first = await box(page.getByRole('tab').nth(0));
    expect((await box(page.getByRole('tab').nth(1))).y).toBe(first.y);
  });

  test('marks the open section at three to one, and moves nothing to do it (B25-007, 069)', async ({
    page,
  }) => {
    const places = () =>
      page.getByRole('tab').evaluateAll((tabs) =>
        tabs.map((tab) => {
          const { x, y, width, height } = tab.getBoundingClientRect();
          return { x, y, width, height };
        }),
      );
    for (const { width, height } of Object.values(WIDTHS)) {
      await page.setViewportSize({ width, height });
      await draw(page, '/settings/general');
      const before = await places();
      for (const name of ['Sign-in and devices', 'Notifications']) {
        await page.getByRole('tab', { name }).click();
        await expect(page.getByRole('tab', { selected: true })).toHaveText(name);
        expect(await places(), `${name} at ${width}`).toEqual(before);
      }
    }
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      const [marker, behind] = await Promise.all([
        token(page, '--cinder-accent-solid'),
        token(page, '--cinder-surface-canvas'),
      ]);
      expect(await contrast(page, marker, behind), colorScheme).toBeGreaterThanOrEqual(3);
    }
  });

  test('draws every setting in one pattern, stacked on a phone (B25-008 to 010, 015)', async ({
    page,
  }) => {
    await draw(page, '/settings/general');
    const words = page.getByText('First setting', { exact: true });
    const control = page.getByRole('radiogroup', { name: 'Appearance' });
    await expect(control.getByRole('radio')).toHaveCount(3);
    expect((await box(control)).x).toBeGreaterThan((await box(words)).right);
    for (const label of ['First setting', 'Second setting']) {
      const name = page.getByText(label, { exact: true });
      expect([await style(name, 'font-size'), await style(name, 'font-weight')]).toEqual([
        '14px',
        '500',
      ]);
    }
    // The controls end together, and the row says so to whatever measures it.
    const field = page.getByRole('textbox', { name: 'Second setting' });
    expect((await box(field)).right).toBe((await box(control)).right);
    const cell = control.locator('xpath=ancestor::*[contains(@class, "control")][1]');
    expect(await style(cell, 'justify-self')).toBe('end');
    const description = page.getByText('Anything bigger is offered as steps').first();
    expect(await style(description, 'font-size')).toBe('13px');
    expect(await style(description, 'max-width')).not.toBe('none');
    const heading = page.getByRole('heading', { level: 3, name: 'First group' });
    expect([await style(heading, 'font-size'), await style(heading, 'font-weight')]).toEqual([
      '14px',
      '600',
    ]);
    await page.setViewportSize(WIDTHS.phone);
    expect((await box(control)).y).toBeGreaterThan((await box(description)).bottom);
    expect((await box(control)).x).toBe((await box(words)).x);
    expect((await box(field)).x).toBe((await box(words)).x);
  });

  test('says what was saved, and what was not and how to try again (B25-080, 081)', async ({
    page,
  }) => {
    await draw(page, '/settings/general?saved');
    const saved = page.getByRole('status').filter({ hasText: 'Saved' });
    await expect(saved).toHaveCount(1);
    const control = await box(page.getByRole('radiogroup'));
    const word = await box(saved);
    expect(Math.abs(word.y + word.height / 2 - control.y - control.height / 2)).toBeLessThan(3);

    await draw(page, '/settings/general?failed');
    const alert = page.getByRole('alert').nth(1);
    await expect(alert).toHaveText('Couldn’t save this. Check your connection and try again.');
    const field = page.getByRole('textbox', { name: 'Second setting' });
    await expect(field).toHaveValue('Typed');
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(2);
    await expect(saved).toHaveCount(0);
  });
});

test('a page has at most six styles of type, whatever it has to say (UI-024)', async ({ page }) => {
  for (const banner of ['signed-out', 'offline', 'back-online']) {
    await draw(page, `/settings/general?failed&banners=${banner}`);
    const styles = await page.locator('.banners *, main *').evaluateAll((elements) =>
      elements
        .filter(
          (element) =>
            element.checkVisibility() &&
            [...element.childNodes].some(
              (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
            ),
        )
        .map((element) => {
          const { fontSize, fontWeight } = getComputedStyle(element);
          return `${fontSize} ${fontWeight}`;
        }),
    );
    const distinct = new Set(styles);
    expect(distinct.size, [...distinct].join(', ')).toBeLessThanOrEqual(6);
  }
});

test('a view that couldn’t load says so on the page’s own edge on a phone', async ({ page }) => {
  await page.setViewportSize(WIDTHS.phone);
  await draw(page, '/inbox?problem');
  await expect(page.getByRole('main')).toHaveCount(1);
  const heading = page.getByRole('heading', { level: 1, name: 'Something went wrong on our side' });
  const step = page.getByRole('banner').locator('[aria-current="page"]');
  const again = page.getByRole('main').getByRole('link', { name: 'Try again' });
  await expect(again).toHaveAttribute('href', '/inbox');
  for (const part of [heading, again]) expect((await box(part)).x).toBe((await box(step)).x);
});

test.describe('the More page', () => {
  test.beforeEach(({ page }) => page.setViewportSize(WIDTHS.phone));

  test('lists what has no tab, and Settings apart from it (B63-001 to 014)', async ({ page }) => {
    await draw(page, '/more');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('More');
    const rows = page.getByRole('main').getByRole('link');
    await expect(rows).toHaveText(NOT_A_TAB);
    const boxes: Awaited<ReturnType<typeof box>>[] = [];
    for (const row of await rows.all()) {
      boxes.push(await box(row));
      expect(await style(row, 'font-size')).toBe('16px');
      expect(await style(row, 'gap')).toBe('14px');
      const icons = row.locator('svg');
      await expect(icons).toHaveCount(2);
      for (const icon of await icons.all()) await expect(icon).toHaveAttribute('aria-hidden');
    }
    // Each row holds its own hairlines, so the next starts where it ends.
    expect(boxes.map(({ height }) => height)).toEqual(boxes.map(() => 52));
    const gaps = boxes.slice(1).map(({ y }, index) => y - (boxes[index]?.bottom ?? 0));
    expect(gaps).toEqual([0, 0, 0, 24]);
    for (const name of NOT_A_TAB) {
      await draw(page, '/more');
      await rows.getByText(name).click();
      await expect(page).toHaveURL(`http://fixture.test/${name.toLowerCase()}`);
    }
  });

  test('shows where the keyboard is (B63-012)', async ({ page }) => {
    await draw(page, '/more');
    await page.locator('main').focus();
    await page.keyboard.press('Tab');
    const row = page.getByRole('main').getByRole('link').first();
    await expect(row).toBeFocused();
    expect(await style(row, 'outline-width')).toBe('2px');
    expect(await style(row, 'outline-offset')).toBe('2px');
  });
});

test.describe('for a finger', () => {
  test.use({ hasTouch: true, isMobile: true });

  for (const viewport of [WIDTHS.phone, WIDTHS.tablet]) {
    test(`everything is 44 pixels at ${viewport.width} (PLT-06, B63-010)`, async ({ page }) => {
      await page.setViewportSize(viewport);
      for (const path of [
        '/projects?trail=Projects,Move house&banners=signed-out,back-online',
        '/settings/general?failed',
        '/more',
      ]) {
        await draw(page, path);
        expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
        // What a finger can hit: the control, or the larger area drawn around it.
        const small = await page
          .locator('a[href], button, input, [role="radio"], [role="tab"]')
          .evaluateAll((controls) =>
            controls
              .filter(
                (control) => control.checkVisibility() && control.closest('.shell-skip') === null,
              )
              .flatMap((control) => {
                const hits = (x: number, y: number) => {
                  const hit = document.elementFromPoint(x, y);
                  return hit !== null && (control.contains(hit) || hit === control);
                };
                control.scrollIntoView({ block: 'center' });
                const placed = control.getBoundingClientRect();
                const y = placed.y + placed.height / 2;
                const x = placed.x + placed.width / 2;
                return hits(x, y - 21) && hits(x, y + 21) && hits(x - 21, y) && hits(x + 21, y)
                  ? []
                  : [`${control.textContent.trim() || control.getAttribute('aria-label')}`];
              }),
          );
        expect(small, path).toEqual([]);
      }
    });
  }
});

test.describe('the way from the Inbox into Clarify, which ships with Clarify', () => {
  test('is a button on every row and one for the oldest (B02-004, 012, 015, 018)', async ({
    page,
  }) => {
    await draw(page, '/inbox?rows');
    const top = page.getByRole('link', { name: 'Clarify from the top' });
    await expect(top).toHaveAttribute('href', '/clarify/first');
    // One thing on the page is primary, and that is capturing.
    expect(await style(top, 'background-color')).not.toBe(
      await token(page, '--cinder-accent-solid'),
    );
    await expect(tasks(page).getByRole('link')).toHaveText(['Resume', 'Clarify', 'Clarify']);
    const rows = tasks(page).getByRole('listitem');
    await expect(rows.first()).toContainText('Draft, at Details');
    await expect(rows.nth(1).getByRole('link')).toHaveAttribute('href', '/clarify/second');
    // A word too long for the row wraps in its column, and never pushes the button out.
    const row = await box(rows.nth(2));
    const button = await box(rows.nth(2).getByRole('link'));
    expect(Math.abs(button.right - row.right)).toBeLessThan(1);
    expect(Math.abs((button.y + button.bottom) / 2 - (row.y + row.bottom) / 2)).toBeLessThan(1);
    await rows.first().getByRole('checkbox').focus();
    await page.keyboard.press('Tab');
    await expect(rows.first().getByRole('link')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(rows.nth(1).getByRole('checkbox')).toBeFocused();
  });

  test('fits a phone, with the button for the oldest full width (B02-044, 051)', async ({
    page,
  }) => {
    await page.setViewportSize(WIDTHS.phone);
    await draw(page, '/inbox?rows');
    const header = await box(page.locator('main header'));
    const top = await box(page.getByRole('link', { name: 'Clarify from the top' }));
    expect([top.x, top.width]).toEqual([16, header.width]);
    for (const row of await tasks(page).getByRole('listitem').all()) {
      const button = await box(row.getByRole('link'));
      expect(button.right).toBeLessThanOrEqual(WIDTHS.phone.width - 16);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBe(0);
  });
});

test.describe('status banners', () => {
  const ALL = 'banners=back-online,offline,signed-out';

  test('are in order, are announced, and can go away', async ({ page }) => {
    await draw(page, `/?${ALL}`);
    const status = page.getByRole('status');
    await expect(status.getByRole('region')).toHaveText([
      'You’re signed out. Sign in again to keep working. What you were typing is still on this device. Sign in',
      'You’re offline. Captures are saved on this device and sync when you’re back online. Clarifying and Sort it out need a connection.',
      'Back online. Your captures are synced. Dismiss',
    ]);
    const signIn = status.getByRole('link', { name: 'Sign in' });
    await expect(signIn).toHaveAttribute('href', '/sign-in');
    // The keyboard reaches a banner where the eye does, after the sidebar beside it.
    await link(page, 'Settings').focus();
    await page.keyboard.press('Tab');
    await expect(signIn).toBeFocused();
    await status.getByRole('button', { name: 'Dismiss' }).click();
    await expect(status.getByRole('region')).toHaveCount(2);
  });

  test('line Dismiss up with the words above it, and end it beside them when wide', async ({
    page,
  }) => {
    // Dismiss has no edge of its own, so its word is what lines up, not the button's box.
    for (const { width, height } of Object.values(WIDTHS)) {
      await page.setViewportSize({ width, height });
      await draw(page, '/?banners=back-online');
      const banner = page.getByRole('region', { name: 'Back online' });
      const dismiss = banner.getByRole('button', { name: 'Dismiss' });
      const [words, label] = [
        await ink(banner.getByText('Back online.', { exact: true })),
        await ink(dismiss.getByText('Dismiss', { exact: true })),
      ];
      // The word is whole, on one line.
      expect(label.bottom - label.top, `${width}`).toBeLessThanOrEqual(words.bottom - words.top);
      if (width === WIDTHS.phone.width) {
        expect(label.top).toBeGreaterThan(words.bottom);
        expect(Math.abs(label.left - words.left)).toBeLessThanOrEqual(1);
      } else {
        expect(label.left, `${width}`).toBeGreaterThan(words.left);
        expect((await box(dismiss)).right, `${width}`).toBe(width - 16);
      }
    }
  });

  test('sit above the top bar and never move the navigation', async ({ page }) => {
    const banner = page.getByRole('banner');
    for (const { width, height } of Object.values(WIDTHS)) {
      await page.setViewportSize({ width, height });
      await draw(page, '/');
      const navigation = await box(main(page));
      const last = main(page).getByRole('link').last();
      const foot = await box(last);
      await draw(page, `/?${ALL}`);
      expect(await box(main(page)), `${width}`).toEqual(navigation);
      expect(await box(last), `${width}`).toEqual(foot);
      await expect(last).toBeInViewport({ ratio: 1 });

      const status = await box(page.getByRole('status'));
      const beside = width === WIDTHS.phone.width ? 0 : navigation.right;
      // The sidebar's own edge is one pixel past the navigation inside it, at most.
      expect(Math.abs(status.x - beside), `${width}`).toBeLessThanOrEqual(1);
      expect([status.y, status.right]).toEqual([0, width]);
      expect((await box(banner)).y).toBe(status.bottom);
      // Their words start where the trail under them does.
      const words = await box(page.getByText('You’re offline.', { exact: true }));
      const step = await box(banner.locator('[aria-current="page"]'));
      expect(Math.abs(words.x - step.x), `${width}`).toBeLessThanOrEqual(1);
      // The banners leave with the page. The top bar and the navigation stay.
      await page.evaluate(() => scrollTo(0, 600));
      expect((await box(banner)).y).toBe(0);
      expect(await box(main(page)), `${width}, scrolled`).toEqual(navigation);
    }
  });
});
