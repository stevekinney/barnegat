<script lang="ts" module>
  import { getContext, setContext } from 'svelte';

  const SHELL = Symbol('shell');

  /** Whether the calling component is drawn inside the shell, which already has a main region. */
  export function isInShell(): boolean {
    return getContext(SHELL) === true;
  }
</script>

<script lang="ts">
  // The frame around every page of a signed-in person: a sidebar on a desktop, narrower on a
  // tablet, and tabs along the bottom of a phone. Both navigations are in the document and the
  // stylesheet shows one, so the first paint is already right at any width.
  import {
    Breadcrumbs,
    NavigationBar,
    NavigationItem,
    Sidebar,
    SkipLink,
    VisuallyHidden,
  } from '@lostgradient/cinder';
  import type { Snippet } from 'svelte';

  import {
    placeIn,
    trailFor,
    type Navigation,
    type NavigationEntry,
    type TrailItem,
  } from '../navigation/navigation.ts';
  import ApplicationIcon from './application-icon.svelte';
  import './application.css';

  let {
    navigation: links,
    pathname,
    unprocessed,
    trail,
    banners,
    children,
  }: {
    navigation: Navigation;
    /** The path of the open page. */
    pathname: string;
    /** How many captures wait in the Inbox. Leave it out while that isn't known. */
    unprocessed?: number | undefined;
    /** The breadcrumb of a page below a view. A view's own page needs none. */
    trail?: readonly TrailItem[] | undefined;
    /** Status banners, above the top bar and beside the sidebar, which they never move. */
    banners?: Snippet | undefined;
    children: Snippet;
  } = $props();

  setContext(SHELL, true);

  const place = $derived(placeIn(links, pathname));
  const steps = $derived([...(trail ?? trailFor(links, pathname))]);
  const count = $derived(
    unprocessed === undefined ? undefined : unprocessed > 999 ? '999+' : String(unprocessed),
  );
</script>

{#snippet sidebarItem(entry: NavigationEntry)}
  <NavigationItem
    href={entry.path}
    active={place.view === entry.view}
    variant="vertical"
    class="shell-item"
  >
    {#snippet icon()}<ApplicationIcon name={entry.icon} />{/snippet}
    <span class="shell-item-label">{entry.label}</span>
    {#if entry.view === 'inbox' && count !== undefined}
      <span class="shell-count">{count}<VisuallyHidden>&nbsp;unprocessed</VisuallyHidden></span>
    {/if}
  </NavigationItem>
{/snippet}

<div class="shell">
  <SkipLink target="main" class="shell-skip">Skip to your tasks</SkipLink>

  <!-- Cinder draws a sidebar as a complementary region and never as the navigation itself, and
       below a width of its own it would become a drawer. The tabs take over here instead, so that
       width is zero. -->
  <Sidebar label="Sidebar" mobileBreakpoint="0px" class="shell-sidebar">
    {#snippet navigation()}
      <nav class="sidebar" aria-label="Main">
        <a class="brand" href="/inbox">
          <ApplicationIcon name="brand" size={20} />
          <span>Barnegat</span>
        </a>
        {#each links.views as entry (entry.view)}
          {@render sidebarItem(entry)}
        {/each}
        <div class="spacer"></div>
        {#each links.pinned as entry (entry.view)}
          {@render sidebarItem(entry)}
        {/each}
      </nav>
    {/snippet}
  </Sidebar>

  <NavigationBar placement="bottom" label="Main" class="shell-tabs">
    {#snippet items({ variant })}
      {#each links.tabs as tab (tab.tab)}
        <NavigationItem
          href={tab.path}
          active={tab.tab === 'more' ? place.onMorePage : place.tab === tab.tab}
          {variant}
          aria-describedby={tab.tab === 'more' ? 'more-views' : undefined}
          class={place.tab === tab.tab ? 'shell-tab shell-tab-open' : 'shell-tab'}
        >
          {#snippet icon()}<ApplicationIcon name={tab.icon} size={22} />{/snippet}
          {tab.label}
        </NavigationItem>
      {/each}
    {/snippet}
  </NavigationBar>
  <span id="more-views" hidden>
    {links.more
      .flat()
      .map(({ label }) => label)
      .join(', ')}
  </span>

  {#if banners}
    <!-- Always here, so a banner that appears is announced. -->
    <div class="banners" role="status">{@render banners()}</div>
  {/if}

  <header class="top-bar">
    <Breadcrumbs
      items={steps}
      separator="›"
      collapseBelow={false}
      maxVisible={steps.length}
      class="shell-trail"
    />
  </header>

  <main id="main" class="page" tabindex="-1">{@render children()}</main>
</div>

<style>
  .shell {
    --top-bar-height: 52px;
    --page-padding-block-start: var(--cinder-space-5);
    --page-padding-block-end: var(--cinder-space-8);
    --page-padding-inline: var(--cinder-space-6);
    --page-gap: var(--cinder-space-5);

    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    /* Banners, the top bar and the page. The sidebar is beside all three. */
    grid-template-rows: auto auto minmax(0, 1fr);
    min-block-size: 100dvh;
    background: var(--cinder-surface-canvas);
    color: var(--cinder-text-default);
  }

  /* Only while it is shown: until then Cinder keeps it to one hidden pixel. */
  .shell :global(.shell-skip:focus-within) {
    z-index: 5;
    inset-block-start: var(--cinder-space-3);
    inset-inline-start: var(--cinder-space-3);
    padding: var(--cinder-space-2) var(--cinder-space-4);
    background: var(--cinder-surface-inverse);
    color: var(--cinder-text-inverse);
    font-weight: var(--cinder-font-semibold);
    text-decoration: none;
    border: 0;
    border-radius: var(--cinder-radius-md);
    box-shadow: none;
  }

  /* The sidebar. */

  .shell :global(.shell-sidebar) {
    grid-column: 1;
    grid-row: 1 / -1;
    position: sticky;
    inset-block-start: 0;
    z-index: 4;
    align-self: start;
    inline-size: 240px;
    block-size: 100dvh;
  }

  .shell :global(.shell-sidebar)::after {
    border-inline-end-color: var(--cinder-border);
  }

  .shell :global(.shell-sidebar .cinder-sidebar__nav) {
    padding: 0;
  }

  .sidebar {
    display: flex;
    flex: 1 0 auto;
    flex-direction: column;
    gap: 2px;
    box-sizing: border-box;
    padding: 0 calc(var(--cinder-space-2) + 1px)
      max(var(--cinder-space-3), env(safe-area-inset-bottom))
      max(var(--cinder-space-2), env(safe-area-inset-left));
  }

  .brand {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--cinder-space-2);
    box-sizing: border-box;
    block-size: var(--top-bar-height);
    margin-block-end: var(--cinder-space-1);
    padding-inline: var(--cinder-space-2);
    border-radius: var(--cinder-radius-sm);
    color: var(--cinder-text-default);
    font-size: var(--cinder-text-lg);
    font-weight: var(--cinder-font-semibold);
    letter-spacing: -0.01em;
    line-height: 1;
    text-decoration: none;
  }

  .brand :global(svg) {
    flex: none;
    color: var(--cinder-accent-text);
  }

  .brand:focus-visible {
    outline: var(--cinder-ring-width) solid var(--cinder-ring-color);
    outline-offset: calc(-1 * var(--cinder-ring-width));
  }

  .spacer {
    flex: 1;
    min-block-size: var(--cinder-space-4);
  }

  /* Cinder rules between the rows of a list. A navigation is not one. */
  .shell :global(:is(.shell-item, .shell-tab)::after) {
    content: none;
  }

  .shell :global(.shell-item) {
    flex: none;
    min-block-size: max(2rem, var(--cinder-list-row-min-height));
  }

  .shell :global(.shell-item .cinder-navigation-item__icon) {
    color: var(--cinder-text-subtle);
  }

  .shell :global(.shell-item .cinder-navigation-item__label) {
    display: flex;
    align-items: center;
    gap: var(--cinder-space-2);
  }

  .shell :global(.shell-item[data-active='true'] .cinder-navigation-item__icon) {
    color: var(--cinder-accent-text);
  }

  .shell-count {
    color: var(--cinder-text-subtle);
    font-weight: var(--cinder-font-normal);
    font-variant-numeric: tabular-nums;
  }

  .shell :global(.shell-item[data-active='true'] .shell-count) {
    color: var(--cinder-text-muted);
  }

  @media (hover: hover) {
    .shell :global(.shell-item:not([data-active='true']):hover) {
      background: var(--cinder-surface-hover);
      color: var(--cinder-text-default);
    }

    .shell :global(.shell-item:not([data-active='true']):hover .cinder-navigation-item__icon) {
      color: currentColor;
    }
  }

  /* The bar at the top, and the banners above it. */

  .banners {
    grid-column: 2;
    grid-row: 1;
    min-inline-size: 0;
  }

  .top-bar {
    grid-column: 2;
    grid-row: 2;
    position: sticky;
    inset-block-start: 0;
    z-index: 3;
    display: flex;
    align-items: center;
    gap: var(--cinder-space-2);
    box-sizing: border-box;
    block-size: var(--top-bar-height);
    padding-inline: var(--cinder-space-6) var(--cinder-space-4);
    border-block-end: 1px solid var(--cinder-border);
    background: var(--cinder-surface);
  }

  .shell :global(.shell-trail) {
    flex: 1 1 0;
    min-inline-size: 0;
  }

  .shell :global(.shell-trail .cinder-breadcrumbs__list) {
    gap: var(--cinder-space-1-5);
  }

  .shell :global(.shell-trail .cinder-breadcrumbs__item) {
    gap: var(--cinder-space-1-5);
  }

  .shell :global(.shell-trail .cinder-breadcrumbs__current) {
    font-weight: var(--cinder-font-semibold);
  }

  .shell :global(.shell-trail .cinder-breadcrumbs__separator) {
    color: var(--cinder-text-subtle);
  }

  /* The page. */

  .page {
    grid-column: 2;
    grid-row: 3;
    display: flex;
    flex-direction: column;
    gap: var(--page-gap);
    box-sizing: border-box;
    min-inline-size: 0;
    padding: var(--page-padding-block-start) var(--page-padding-inline)
      var(--page-padding-block-end);
  }

  .page:focus {
    outline: none;
  }

  /* The tabs stand in for the sidebar on a phone. */

  .shell :global(.shell-tabs) {
    display: none;
  }

  @media (max-width: 1100px) {
    .shell {
      --page-padding-inline: var(--cinder-space-5);
    }

    .shell :global(.shell-sidebar) {
      inline-size: 208px;
    }
  }

  @media (max-width: 760px) {
    .shell {
      --page-padding-block-start: var(--cinder-space-4);
      --page-padding-block-end: var(--cinder-space-6);
      --page-padding-inline: var(--cinder-space-4);
      --page-gap: var(--cinder-space-4);
      --cinder-text-page-title: var(--cinder-text-2xl);

      /* What a bar docked to the foot of a page keeps clear of. */
      --tab-bar-height: calc(73px + env(safe-area-inset-bottom));

      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto auto minmax(0, 1fr) auto;
    }

    .shell :global(.shell-sidebar) {
      display: none;
    }

    .banners {
      grid-column: 1;
    }

    .top-bar {
      grid-column: 1;
      padding-inline: max(var(--cinder-space-4), env(safe-area-inset-left)) var(--cinder-space-2);
    }

    .shell :global(.shell-trail .cinder-breadcrumbs__list) {
      font-size: var(--cinder-text-base);
    }

    /* The last three steps stay, on one line. The steps before the page shorten before it does. */
    .shell :global(.shell-trail .cinder-breadcrumbs__item:not(:nth-last-child(-n + 3))) {
      display: none;
    }

    .shell :global(.shell-trail .cinder-breadcrumbs__item:last-child) {
      flex-shrink: 0;
      max-inline-size: 65%;
    }

    .page {
      grid-column: 1;
    }

    .shell :global(.shell-tabs) {
      grid-column: 1;
      grid-row: 4;
      position: sticky;
      inset-block-end: 0;
      z-index: 2;
      display: flex;
      align-items: stretch;
      box-sizing: border-box;
      min-block-size: 0;
      padding: 4px max(4px, env(safe-area-inset-right)) calc(20px + env(safe-area-inset-bottom))
        max(4px, env(safe-area-inset-left));
      border-block-start: 1px solid var(--cinder-border);
      background: var(--cinder-surface);
    }

    .shell :global(.shell-tabs .cinder-navigation-bar__items) {
      flex: 1;
      margin: 0;
      padding: 0;
    }

    .shell :global(.shell-tabs .shell-tab) {
      gap: 3px;
      min-block-size: 48px;
      padding: 0;
      border-radius: var(--cinder-radius-md);
      font-size: var(--cinder-text-xs);
      /* Twenty pixels, and more when the reader's text is larger. */
      line-height: calc(20 / 12);
    }

    .shell :global(.shell-tabs .shell-tab .cinder-navigation-item__icon > svg) {
      inline-size: 22px;
      block-size: 22px;
    }

    .shell :global(.shell-tabs .shell-tab-open) {
      color: var(--cinder-accent-text);
      font-weight: var(--cinder-font-semibold);
    }
  }
</style>
