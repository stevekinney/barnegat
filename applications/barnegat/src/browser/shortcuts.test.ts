import { describe, expect, it } from 'bun:test';

import {
  isApplePlatform,
  opensPalette,
  paletteKeyShortcuts,
  type PressedKey,
  type ShortcutConditions,
} from './shortcuts.ts';

const press = (key: string, held: Partial<PressedKey> = {}): PressedKey => ({
  key,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  repeat: false,
  isComposing: false,
  ...held,
});

const apple: ShortcutConditions = {
  apple: true,
  singleKeys: true,
  typing: false,
  dialogOpen: false,
};
const elsewhere = { ...apple, apple: false };
const off = { ...apple, singleKeys: false };
const typing = { ...apple, typing: true };

describe('the palette’s shortcuts', () => {
  it.each<[string, PressedKey, ShortcutConditions, boolean]>([
    ['Command+K on a Mac', press('k', { metaKey: true }), apple, true],
    ['Command+K with caps lock on', press('K', { metaKey: true }), apple, true],
    ['Command+K while typing', press('k', { metaKey: true }), typing, true],
    ['Command+K with single keys off', press('k', { metaKey: true }), off, true],
    // Control+K deletes to the end of a line in a Mac’s text fields.
    ['Control+K on a Mac', press('k', { ctrlKey: true }), apple, false],
    ['Control+K elsewhere', press('k', { ctrlKey: true }), elsewhere, true],
    ['Windows+K', press('k', { metaKey: true }), elsewhere, false],
    ['Command+Shift+K', press('k', { metaKey: true, shiftKey: true }), apple, false],
    ['Command+C, which copies', press('c', { metaKey: true }), apple, false],
    ['K alone', press('k'), apple, false],
    ['C', press('c'), apple, true],
    ['C with caps lock on', press('C'), apple, true],
    ['Shift+C', press('C', { shiftKey: true }), apple, false],
    ['/', press('/'), apple, true],
    ['/ on a keyboard that needs Shift for it', press('/', { shiftKey: true }), apple, true],
    ['Option+C', press('ç', { altKey: true }), apple, false],
    ['C while typing', press('c'), typing, false],
    ['/ while typing', press('/'), typing, false],
    ['C with single keys off', press('c'), off, false],
    ['/ with single keys off', press('/'), off, false],
    ['C as part of a longer character', press('c', { isComposing: true }), apple, false],
    ['C held down', press('c', { repeat: true }), apple, false],
    ['C over a dialog', press('c'), { ...apple, dialogOpen: true }, false],
    [
      'Command+K over a dialog',
      press('k', { metaKey: true }),
      { ...apple, dialogOpen: true },
      false,
    ],
  ])('%s', (_, pressed, conditions, opens) => {
    expect(opensPalette(pressed, conditions)).toBe(opens);
  });

  it.each([
    [true, true, 'Meta+K C /'],
    [false, true, 'Control+K C /'],
    [true, false, 'Meta+K'],
  ])('on the trigger, Apple %p and single keys %p', (onApple, singleKeys, said) => {
    expect(paletteKeyShortcuts({ apple: onApple, singleKeys })).toBe(said);
  });

  it.each([
    ['MacIntel', true],
    ['iPhone', true],
    ['Win32', false],
    ['Linux x86_64', false],
    ['', false],
  ])('the platform %p', (platform, is) => {
    expect(isApplePlatform(platform)).toBe(is);
  });
});
