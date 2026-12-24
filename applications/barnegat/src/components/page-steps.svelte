<script lang="ts">
  // The way through a long list: which part is open, and the pages before and after it. A page starts
  // at a place that only its neighbour knows, so those and the first are the ones a link can open.
  import { Button } from '@lostgradient/cinder';
  import { getNavigation } from '@lostgradient/velveteen/navigation';

  import { pageNumbers } from '../captures/page-numbers.ts';

  let {
    before,
    shown,
    total,
    previous,
    next,
    hrefOf,
    previousLabel,
    nextLabel,
  }: {
    /** How many of the list come before this page. */
    before: number;
    /** How many this page shows. */
    shown: number;
    /** How many there are in all, when that is known. */
    total: number | undefined;
    /** Where the page before starts, or null when it is the first. */
    previous: string | null;
    /** Where the next page starts, or null when this is the last. */
    next: string | null;
    /** The address of the page that starts at a place. The first page starts at none. */
    hrefOf: (place: string | undefined) => string;
    previousLabel: string;
    nextLabel: string;
  } = $props();

  const { goto } = getNavigation();

  const range = $derived(shown === 0 ? undefined : `${before + 1} to ${before + shown}`);
  const words = $derived(
    range === undefined || total === undefined ? range : `${range} of ${total}`,
  );

  const numbers = $derived(pageNumbers({ before, hasNext: next !== null }));
  const previousHref = $derived(before === 0 ? undefined : hrefOf(previous ?? undefined));
  const nextHref = $derived(next === null ? undefined : hrefOf(next));

  /**
   * Opens the page from here, so the page can put the keyboard on it. A link's own navigation takes
   * the keyboard to the top of the document. Any other kind of press is the browser's.
   */
  function step(event: MouseEvent, href: string): void {
    const modified = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
    if (event.button !== 0 || modified) return;
    event.preventDefault();
    void goto(href, { keepFocus: true });
  }
</script>

{#snippet number(page: number, href: string)}
  <Button
    variant="ghost"
    aria-label={`Page ${page}`}
    {href}
    onclick={(event) => {
      step(event, href);
    }}
  >
    {page}
  </Button>
{/snippet}

<nav aria-label="Pages">
  <span class="range">{words}</span>
  <div class="numbers">
    {#if numbers.first !== undefined}
      {@render number(numbers.first, hrefOf(undefined))}
      {#if numbers.gap}<span aria-hidden="true">…</span>{/if}
    {/if}
    {#if numbers.previous !== undefined && previousHref !== undefined}
      {@render number(numbers.previous, previousHref)}
    {/if}
    <span class="current" aria-current="page">{numbers.current}</span>
    {#if numbers.next !== undefined && nextHref !== undefined}
      {@render number(numbers.next, nextHref)}
    {/if}
  </div>
  <div>
    {#if previousHref !== undefined}
      <Button
        variant="secondary"
        href={previousHref}
        onclick={(event) => {
          step(event, previousHref);
        }}
      >
        <span aria-hidden="true">←</span>
        {previousLabel}
      </Button>
    {/if}
    {#if nextHref !== undefined}
      <Button
        variant="secondary"
        href={nextHref}
        onclick={(event) => {
          step(event, nextHref);
        }}
      >
        {nextLabel}
        <span aria-hidden="true">→</span>
      </Button>
    {/if}
  </div>
</nav>

<style>
  nav {
    display: flex;
    flex-wrap: wrap;
    gap: var(--cinder-space-2) var(--cinder-space-4);
    align-items: center;
  }

  .range {
    margin-inline-end: auto;
    color: var(--cinder-text-subtle);
    font-size: var(--cinder-text-sm);
    font-variant-numeric: tabular-nums;
  }

  div {
    display: flex;
    flex-wrap: wrap;
    gap: var(--cinder-space-2);
    align-items: center;
  }

  .numbers {
    gap: var(--cinder-space-1);
    font-variant-numeric: tabular-nums;
  }

  .current {
    min-inline-size: 32px;
    padding: var(--cinder-space-1) var(--cinder-space-2);
    border-radius: var(--cinder-radius-md);
    background: var(--cinder-surface-inset);
    color: var(--cinder-text-default);
    font-size: var(--cinder-text-sm);
    font-weight: var(--cinder-font-medium);
    text-align: center;
  }
</style>
