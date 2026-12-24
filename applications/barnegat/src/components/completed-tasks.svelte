<script lang="ts">
  // What was checked off or clarified, under the day it was. It is a record, so nothing here works.
  import { captureLine } from '@barnegat/domain';
  import type { Capture } from '@barnegat/protocol';

  import { byDayClosed, finishedLabel, type PersonClock } from '../captures/capture-words.ts';
  import ApplicationIcon from './application-icon.svelte';

  let { items, clock }: { items: readonly Capture[]; clock: PersonClock } = $props();

  const days = $derived(byDayClosed(items, clock));
</script>

{#each days as day, index (day.label)}
  <section aria-labelledby={`done-day-${index}`}>
    <h2 id={`done-day-${index}`}>{day.label}</h2>
    <ul aria-label="Completed tasks">
      {#each day.items as item (item.id)}
        <li>
          <span class="tick" role="img" aria-label="Completed">
            <ApplicationIcon name="check" size={14} />
          </span>
          <span class="words">
            <span class="title">{captureLine(item.text)}</span>
            <span class="detail">{finishedLabel(item, clock.timeZone)}</span>
          </span>
        </li>
      {/each}
    </ul>
  </section>
{/each}

<style>
  h2 {
    margin: 18px 0 var(--cinder-space-2);
    color: var(--cinder-text-muted);
    font-size: var(--cinder-text-xs);
    font-weight: var(--cinder-font-medium);
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  ul {
    margin: 0;
    padding: 6px 0;
    border: 1px solid var(--cinder-border);
    border-radius: var(--cinder-radius-lg);
    background: var(--cinder-surface-raised);
    list-style: none;
  }

  li {
    display: flex;
    gap: var(--cinder-space-3);
    align-items: flex-start;
    padding-block: 10px;
  }

  li + li {
    border-block-start: 1px solid var(--cinder-border-muted);
  }

  .tick {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    inline-size: 22px;
    block-size: 22px;
    border-radius: 50%;
    background: var(--cinder-status-success-text);
    color: var(--cinder-surface-raised);
  }

  .tick > :global(svg) {
    stroke-width: 3;
  }

  .words {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-inline-size: 0;
    padding-inline-end: var(--cinder-space-4);
    overflow-wrap: anywhere;
  }

  .title {
    max-inline-size: 50ch;
    color: var(--cinder-text-muted);
    font-size: var(--cinder-text-base);
  }

  .detail {
    color: var(--cinder-text-subtle);
    font-size: var(--cinder-text-sm);
  }
</style>
