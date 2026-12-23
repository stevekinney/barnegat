import { describe, expect, test } from 'bun:test';

import {
  EVERY_SECTION,
  FIRST_SECTION,
  SHIPPED_SECTIONS,
  sectionPath,
  sectionsFor,
  shippedSection,
} from './sections.ts';

describe('the sections of Settings', () => {
  test('are nine, in the order the tabs list them', () => {
    expect(EVERY_SECTION.map((section) => section.label)).toEqual([
      'General',
      'Contexts and areas',
      'Weekly review',
      'Sign-in and devices',
      'Connected clients',
      'Assistant',
      'Research agents',
      'Data',
      'Notifications',
    ]);
  });

  test('ship one at a time, and the first is General', () => {
    expect(sectionsFor(SHIPPED_SECTIONS).map((section) => section.label)).toEqual(['General']);
    expect(FIRST_SECTION).toBe('general');
  });

  test('each have an address of their own', () => {
    const paths = EVERY_SECTION.map((section) => sectionPath(section.name));
    expect(new Set(paths).size).toBe(paths.length);
    expect(sectionPath('general')).toBe('/settings/general');
  });

  test.each([
    ['general', 'general'],
    // A section that has not shipped has no page, and neither does a name nobody has.
    ['data', undefined],
    ['General', undefined],
    ['constructor', undefined],
    ['', undefined],
  ])('the address for %p opens %p', (name, section) => {
    expect(shippedSection(name)?.name as string | undefined).toBe(section);
  });
});
