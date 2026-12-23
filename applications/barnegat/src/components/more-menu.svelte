<script lang="ts">
  // The More page: the views that have no tab of their own on a phone.
  import { ChevronRight } from '@lostgradient/cinder/icons';
  import { PageHeader } from '@lostgradient/cinder';

  import type { Navigation } from '../navigation/navigation.ts';
  import ApplicationIcon from './application-icon.svelte';

  let { navigation }: { navigation: Navigation } = $props();
</script>

<div class="header"><PageHeader title="More" /></div>

{#each navigation.more as group, index (index)}
  <ul class="group">
    {#each group as entry (entry.view)}
      <li>
        <a class="row" href={entry.path}>
          <span class="icon"><ApplicationIcon name={entry.icon} size={18} /></span>
          <span>{entry.label}</span>
          <span class="chevron"><ChevronRight size={16} aria-hidden="true" /></span>
        </a>
      </li>
    {/each}
  </ul>
{/each}

<style>
  /* The header reaches the edges of the page it sits in. */
  .header {
    margin: calc(-1 * var(--page-padding-block-start)) calc(-1 * var(--page-padding-inline))
      calc(var(--cinder-space-8) - var(--page-gap));
    padding: var(--page-padding-block-start) var(--page-padding-inline) 10px;
    border-block-end: 1px solid var(--cinder-border);
    background: var(--cinder-surface);
  }

  .group {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .group + .group {
    margin-block-start: calc(var(--cinder-space-6) - var(--page-gap));
  }

  li {
    margin: 0;
    border-block-start: 1px solid var(--cinder-border-muted);
  }

  li:last-child {
    border-block-end: 1px solid var(--cinder-border-muted);
  }

  .row {
    display: grid;
    grid-template-columns: 24px minmax(0, 1fr) 16px;
    gap: 14px;
    align-items: center;
    min-block-size: 52px;
    padding-inline: var(--cinder-space-1);
    border-radius: var(--cinder-radius-sm);
    color: var(--cinder-text-default);
    font-size: 1rem;
    text-decoration: none;
  }

  .row:focus-visible {
    outline: var(--cinder-ring-width) solid var(--cinder-ring-color);
    outline-offset: 2px;
  }

  @media (hover: hover) {
    .row:hover {
      background: var(--cinder-surface-hover);
    }
  }

  .icon {
    display: inline-flex;
    color: var(--cinder-accent-text);
  }

  .chevron {
    display: inline-flex;
    color: var(--cinder-text-subtle);
  }
</style>
