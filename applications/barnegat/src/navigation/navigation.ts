// The application's navigation: every view there will be, which of them exist yet, and where a
// page sits among them. The sidebar, the phone's tabs, the More page and the breadcrumb all read
// this one list, so they can't disagree about what there is or what is open.

export type ViewName =
  | 'home'
  | 'inbox'
  | 'actions'
  | 'projects'
  | 'people'
  | 'calendar'
  | 'library'
  | 'review'
  | 'settings';

/** What a link is drawn with. More is a link and not a view, so it has an icon of its own. */
export type NavigationIconName = ViewName | 'more';

export interface NavigationLink {
  readonly label: string;
  readonly path: string;
  readonly icon: NavigationIconName;
}

export interface NavigationEntry extends NavigationLink {
  readonly view: ViewName;
  /**
   * Where a phone keeps it: a tab of its own, or a row on the More page. A sidebar lists both.
   * `pinned` is a row on the More page that a sidebar keeps at its foot.
   */
  readonly place: 'tab' | 'more' | 'pinned';
}

const entry = (
  view: ViewName,
  label: string,
  path: string,
  place: NavigationEntry['place'],
): NavigationEntry => ({ view, label, path, place, icon: view });

/** Every view, in the order the sidebar lists them. */
export const EVERY_VIEW: readonly NavigationEntry[] = [
  entry('home', 'Home', '/', 'tab'),
  entry('inbox', 'Inbox', '/inbox', 'tab'),
  entry('actions', 'Actions', '/actions', 'tab'),
  entry('projects', 'Projects', '/projects', 'more'),
  entry('people', 'People', '/people', 'more'),
  entry('calendar', 'Calendar', '/calendar', 'more'),
  entry('library', 'Library', '/library', 'more'),
  entry('review', 'Review', '/review', 'tab'),
  entry('settings', 'Settings', '/settings', 'pinned'),
];

/** The views that exist. The issue that builds a view adds it here, and its links appear. */
export const SHIPPED_VIEWS: ReadonlySet<ViewName> = new Set<ViewName>([
  'home',
  'inbox',
  'settings',
]);

export const MORE_PATH = '/more';

/** The pages that sit below a view at an address of their own. */
const PAGES_BELOW_A_VIEW: ReadonlyArray<{
  readonly path: string;
  readonly label: string;
  readonly view: ViewName;
}> = [{ path: '/history', label: 'Capture history', view: 'inbox' }];

const MORE_TAB: NavigationTab = { tab: 'more', label: 'More', path: MORE_PATH, icon: 'more' };

export interface NavigationTab extends NavigationLink {
  /** The view the tab opens, or `more`. */
  readonly tab: ViewName | 'more';
}

export interface Navigation {
  /** The sidebar's list. */
  readonly views: readonly NavigationEntry[];
  /** The sidebar's foot. */
  readonly pinned: readonly NavigationEntry[];
  /** The phone's tabs. The last is More, when there is anything to put under it. */
  readonly tabs: readonly NavigationTab[];
  /** The groups of rows on the More page. */
  readonly more: ReadonlyArray<readonly NavigationEntry[]>;
}

/** The navigation when only `available` views exist. */
export function navigationFor(available: ReadonlySet<ViewName>): Navigation {
  const entries = EVERY_VIEW.filter((candidate) => available.has(candidate.view));
  const at = (place: NavigationEntry['place']): NavigationEntry[] =>
    entries.filter((candidate) => candidate.place === place);
  const more = [at('more'), at('pinned')].filter((group) => group.length > 0);
  const tabs = at('tab').map((candidate) => ({ ...candidate, tab: candidate.view }));
  return {
    views: entries.filter((candidate) => candidate.place !== 'pinned'),
    pinned: at('pinned'),
    tabs: more.length > 0 ? [...tabs, MORE_TAB] : tabs,
    more,
  };
}

export interface Place {
  /** The view this page belongs to, when it belongs to one. */
  readonly view: ViewName | undefined;
  /** The phone tab that stands for it: More, for a view that has no tab of its own. */
  readonly tab: ViewName | 'more' | undefined;
  readonly onMorePage: boolean;
}

function isWithin(pathname: string, path: string): boolean {
  if (path === '/') return pathname === '/';
  return pathname === path || pathname.startsWith(`${path}/`);
}

/** Where the page at `pathname` sits. */
export function placeIn(navigation: Navigation, pathname: string): Place {
  if (isWithin(pathname, MORE_PATH)) return { view: undefined, tab: 'more', onMorePage: true };
  const below = PAGES_BELOW_A_VIEW.find((page) => isWithin(pathname, page.path))?.view;
  const open = [...navigation.views, ...navigation.pinned].find((candidate) =>
    below === undefined ? isWithin(pathname, candidate.path) : candidate.view === below,
  );
  if (open === undefined) return { view: undefined, tab: undefined, onMorePage: false };
  return { view: open.view, tab: open.place === 'tab' ? open.view : 'more', onMorePage: false };
}

/** One step of the breadcrumb. The last is the page itself, and has no address. */
export interface TrailItem {
  readonly label: string;
  readonly href?: string;
}

/**
 * The breadcrumb of a page: its view's label, or the application's name without one. A page below a
 * view comes after a link to the view.
 */
export function trailFor(navigation: Navigation, pathname: string): TrailItem[] {
  const { view, onMorePage } = placeIn(navigation, pathname);
  if (onMorePage) return [{ label: MORE_TAB.label }];
  const open = EVERY_VIEW.find((known) => known.view === view);
  if (open === undefined) return [{ label: 'Barnegat' }];
  const page = PAGES_BELOW_A_VIEW.find(({ path }) => isWithin(pathname, path));
  if (page === undefined) return [{ label: open.label }];
  return [{ label: open.label, href: open.path }, { label: page.label }];
}
