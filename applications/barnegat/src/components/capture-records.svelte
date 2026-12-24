<script lang="ts">
  // Captures that have left the Inbox: what each said, what became of it and when. A discarded one
  // can go back.
  import { searchExcerpt } from '@barnegat/domain';
  import type { Capture } from '@barnegat/protocol';
  import { Badge, Button } from '@lostgradient/cinder';

  import { closedLabel, outcomeOf, type PersonClock } from '../captures/capture-words.ts';

  let {
    items,
    search,
    clock,
    isRestoring,
    onRestore,
    stopped,
  }: {
    items: readonly Capture[];
    /** What was searched for, to mark in what was found. */
    search: string;
    clock: PersonClock;
    isRestoring: (item: Capture) => boolean;
    onRestore: (item: Capture) => void;
    /** What each button says of itself while none of them works. */
    stopped: { disabled?: boolean; 'aria-describedby'?: string; title?: string };
  } = $props();
</script>

<ul aria-label="Captures">
  {#each items as item (item.id)}
    {const outcome = $derived(outcomeOf(item.state))}
    {const parts = $derived(searchExcerpt(item.text, search))}
    <li>
      <div class="record">
        <!-- prettier-ignore -->
        <span class={{ words: true, discarded: item.state === 'discarded' }}>“{#each parts as part, index (index)}{#if part.matched}<mark>{part.text}</mark>{:else}{part.text}{/if}{/each}”</span>
        {#if outcome}
          <span class="outcome">
            <Badge
              variant={item.state === 'discarded' ? 'neutral' : 'success'}
              appearance="outlined"
              size="sm"
            >
              {outcome.label}
            </Badge>
            <span>{outcome.detail}</span>
          </span>
        {/if}
      </div>
      <div class="end">
        {#if item.closedAt !== null}<span>{closedLabel(item.closedAt, clock)}</span>{/if}
        {#if item.state === 'discarded'}
          <Button
            size="sm"
            variant="ghost"
            label="Restore to Inbox"
            aria-label={`Restore to Inbox: ${parts.map(({ text }) => text).join('')}`}
            loading={isRestoring(item)}
            onclick={() => {
              onRestore(item);
            }}
            {...stopped}
          />
        {/if}
      </div>
    </li>
  {/each}
</ul>

<style>
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: var(--cinder-space-4);
    align-items: center;
    padding-block: 14px;
    border-block-start: 1px solid var(--cinder-border-muted);
  }

  .record {
    display: flex;
    flex-direction: column;
    gap: var(--cinder-space-1);
    min-inline-size: 0;
  }

  .words {
    max-inline-size: 50ch;
    font-size: var(--cinder-text-base);
    line-height: 1.5;
    overflow-wrap: anywhere;
  }

  .discarded {
    color: var(--cinder-text-muted);
  }

  mark {
    border-radius: 2px;
    background: var(--cinder-status-warning-background);
    color: var(--cinder-text-default);
  }

  .outcome {
    display: flex;
    flex-wrap: wrap;
    gap: var(--cinder-space-1) var(--cinder-space-2);
    align-items: center;
    color: var(--cinder-text-muted);
    font-size: var(--cinder-text-sm);
  }

  .end {
    display: flex;
    gap: 6px;
    align-items: center;
    color: var(--cinder-text-subtle);
    font-size: var(--cinder-text-sm);
  }

  @media (max-width: 640px) {
    li {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
