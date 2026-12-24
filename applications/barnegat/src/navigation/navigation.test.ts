import { describe, expect, test } from 'bun:test';

import {
  EVERY_VIEW,
  SHIPPED_VIEWS,
  navigationFor,
  placeIn,
  trailFor,
  type ViewName,
} from './navigation.ts';

const everything = navigationFor(new Set<ViewName>(EVERY_VIEW.map((entry) => entry.view)));
const shipped = navigationFor(SHIPPED_VIEWS);

const labels = (entries: readonly { label: string }[]): string[] =>
  entries.map((entry) => entry.label);

describe('the navigation with every view switched on', () => {
  test('lists the eight views, then Settings, in the sidebar', () => {
    expect(labels(everything.views)).toEqual([
      'Home',
      'Inbox',
      'Actions',
      'Projects',
      'People',
      'Calendar',
      'Library',
      'Review',
    ]);
    expect(labels(everything.pinned)).toEqual(['Settings']);
  });

  test('gives a phone five tabs, and puts the rest under More', () => {
    expect(labels(everything.tabs)).toEqual(['Home', 'Inbox', 'Actions', 'Review', 'More']);
    expect(everything.more.map(labels)).toEqual([
      ['Projects', 'People', 'Calendar', 'Library'],
      ['Settings'],
    ]);
  });

  test('gives every view an address of its own', () => {
    const paths = EVERY_VIEW.map((entry) => entry.path);
    expect(new Set(paths).size).toBe(paths.length);
    for (const path of paths) expect(path).toMatch(/^\/[a-z]*$/);
  });
});

describe('the navigation the application shows', () => {
  test('links only to the views that exist', () => {
    expect(labels(shipped.views)).toEqual(['Home', 'Inbox']);
    expect(labels(shipped.pinned)).toEqual(['Settings']);
    expect(labels(shipped.tabs)).toEqual(['Home', 'Inbox', 'More']);
    expect(shipped.more.map(labels)).toEqual([['Settings']]);
  });

  test('has no More tab when nothing would be under it', () => {
    const small = navigationFor(new Set<ViewName>(['home', 'inbox']));
    expect(labels(small.tabs)).toEqual(['Home', 'Inbox']);
    expect(small.more).toEqual([]);
  });
});

describe('the place a page is at', () => {
  test.each([
    ['/', 'home', 'home', 'Home'],
    ['/inbox', 'inbox', 'inbox', 'Inbox'],
    ['/inbox/history', 'inbox', 'inbox', 'Inbox'],
    ['/actions', 'actions', 'actions', 'Actions'],
    ['/review', 'review', 'review', 'Review'],
    ['/projects', 'projects', 'more', 'Projects'],
    ['/projects/0b8f6f0e', 'projects', 'more', 'Projects'],
    ['/people', 'people', 'more', 'People'],
    ['/calendar', 'calendar', 'more', 'Calendar'],
    ['/library', 'library', 'more', 'Library'],
    ['/settings/general', 'settings', 'more', 'Settings'],
    ['/more', undefined, 'more', 'More'],
    // A page with no entry of its own, and an address that only starts like one.
    ['/profile', undefined, undefined, 'Barnegat'],
    ['/inboxes', undefined, undefined, 'Barnegat'],
  ])('%s is at %s, with the %s tab and the trail %s', (pathname, view, tab, trail) => {
    expect(placeIn(everything, pathname)).toMatchObject({ view, tab });
    expect(labels(trailFor(everything, pathname))).toEqual([trail]);
  });

  test('capture history is part of the Inbox, below it', () => {
    expect(placeIn(shipped, '/history')).toEqual({
      view: 'inbox',
      tab: 'inbox',
      onMorePage: false,
    });
    expect(trailFor(shipped, '/history')).toEqual([
      { label: 'Inbox', href: '/inbox' },
      { label: 'Capture history' },
    ]);
  });

  test('only the More page itself is the current page of the More tab', () => {
    expect(placeIn(everything, '/more').onMorePage).toBe(true);
    expect(placeIn(everything, '/settings/general').onMorePage).toBe(false);
  });

  test('a view that is not switched on is no place', () => {
    expect(placeIn(shipped, '/projects')).toEqual({
      view: undefined,
      tab: undefined,
      onMorePage: false,
    });
  });
});
