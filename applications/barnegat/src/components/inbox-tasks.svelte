<script lang="ts">
  // What waits in the Inbox: one row for each capture, with a box that checks it off.
  import type { Capture } from '@barnegat/protocol';
  import { captureLine } from '@barnegat/domain';
  import { Badge, Checkbox } from '@lostgradient/cinder';
  import type { Snippet } from 'svelte';

  import {
    capturedLabel,
    skippedLabel,
    sourceLabel,
    type PersonClock,
  } from '../captures/capture-words.ts';

  let {
    items,
    clock,
    isTicked = () => false,
    onTick,
    stopped = {},
    action,
  }: {
    items: readonly Capture[];
    clock: PersonClock;
    /** Whether this one is being checked off now. */
    isTicked?: (item: Capture) => boolean;
    onTick: (item: Capture) => void;
    /** What each box says of itself while none of them works. */
    stopped?: { disabled?: boolean; 'aria-describedby'?: string; title?: string };
    /** What a row offers besides its box. */
    action?: Snippet<[Capture]> | undefined;
  } = $props();
</script>

<div class="card" role="group" aria-label="Inbox tasks">
  <ul>
    {#each items as item (item.id)}
      <li>
        <div class="task">
          <!-- The box shows what is being saved, so a press can check it and only a failure clears it. -->
          <Checkbox
            id={`inbox-box-${item.id}`}
            aria-labelledby={`inbox-title-${item.id}`}
            aria-describedby={`inbox-captured-${item.id} inbox-source-${item.id}`}
            bind:checked={() => isTicked(item), () => onTick(item)}
            onCheckedChangeRequest={() => true}
            {...stopped}
          />
          <!-- A press anywhere on the words checks the box. The first line names it, and the others
               describe it. -->
          <label class="words" for={`inbox-box-${item.id}`}>
            <span class="title" id={`inbox-title-${item.id}`}>{captureLine(item.text)}</span>
            <span class="detail" id={`inbox-captured-${item.id}`}>
              {capturedLabel(item.capturedAt, clock)}
            </span>
            <span class="detail source" id={`inbox-source-${item.id}`}>
              {sourceLabel(item.source)}
              {#if item.draft}
                <Badge variant="info" appearance="outlined" size="sm">
                  Draft, at {item.draft.stage}
                </Badge>
              {/if}
              {#if item.skippedAt !== null}
                <Badge appearance="outlined" size="sm">{skippedLabel(item.skippedAt, clock)}</Badge>
              {/if}
            </span>
          </label>
        </div>
        {@render action?.(item)}
      </li>
    {/each}
  </ul>
</div>

<style>
  .card {
    padding: 6px var(--cinder-space-4);
    border: 1px solid var(--cinder-border);
    border-radius: var(--cinder-radius-lg);
    background: var(--cinder-surface-raised);
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: var(--cinder-space-3);
    align-items: center;
    padding-block: 10px;
  }

  li + li {
    border-block-start: 1px solid var(--cinder-border-muted);
  }

  .task {
    display: flex;
    gap: var(--cinder-space-3);
    align-items: flex-start;
    min-inline-size: 0;
  }

  .words {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: var(--cinder-space-1);
    min-inline-size: 0;
    overflow-wrap: anywhere;
    cursor: pointer;
  }

  .title {
    max-inline-size: 50ch;
    font-size: var(--cinder-text-base);
    font-weight: var(--cinder-font-medium);
  }

  .detail {
    color: var(--cinder-text-subtle);
    font-size: var(--cinder-text-sm);
  }

  .source {
    display: flex;
    flex-wrap: wrap;
    gap: var(--cinder-space-1) var(--cinder-space-2);
    align-items: center;
  }
</style>
