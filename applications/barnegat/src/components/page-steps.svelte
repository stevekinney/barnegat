<script lang="ts">
  // The way through a long list: which part is open, back to its start, and on to the next part.
  import { Button } from '@lostgradient/cinder';

  let {
    words,
    first,
    next,
  }: {
    /** Which part of the list this is, such as `Newest 50 of 120`. */
    words: string;
    /** The start of the list, unless this is it. */
    first?: { readonly href: string; readonly label: string } | undefined;
    /** What comes after this, if anything does. */
    next?: { readonly href: string; readonly label: string } | undefined;
  } = $props();
</script>

<nav aria-label="Pages">
  <span>{words}</span>
  <div>
    {#if first}
      <Button variant="secondary" href={first.href}>
        <span aria-hidden="true">←</span>
        {first.label}
      </Button>
    {/if}
    {#if next}
      <Button variant="secondary" href={next.href}>
        {next.label}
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
    justify-content: space-between;
  }

  nav > span {
    color: var(--cinder-text-subtle);
    font-size: var(--cinder-text-sm);
    font-variant-numeric: tabular-nums;
  }

  div {
    display: flex;
    flex-wrap: wrap;
    gap: var(--cinder-space-2);
  }
</style>
