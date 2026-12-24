<script lang="ts">
  // The top of the Inbox: what is open, how much waits, and the way to what has left.
  import { Link, PageHeader, Segment, SegmentedControl } from '@lostgradient/cinder';
  import type { Snippet } from 'svelte';

  import { HISTORY_PATH, inboxAddress } from '../captures/addresses.ts';

  let {
    done,
    waiting,
    action,
  }: {
    /** Whether what is done is open, and not what waits. */
    done: boolean;
    /** How much waits, in words. Leave it out when nothing does. */
    waiting?: string | undefined;
    /** What starts on the captures from the top. */
    action?: Snippet | undefined;
  } = $props();
</script>

<header>
  <div class="open">
    <PageHeader title="Inbox" />
    <SegmentedControl
      id="inbox-view"
      label="Show tasks"
      labelVisible={false}
      variant="navigation"
      value={done ? 'done' : 'todo'}
      class="inbox-view"
    >
      <Segment value="todo" href={inboxAddress()} current={!done}>To do</Segment>
      <Segment value="done" href={inboxAddress({ show: 'done' })} current={done}>Done</Segment>
    </SegmentedControl>
  </div>
  {#if !done}
    <div class="summary">
      <p>
        {#if waiting}<span>{waiting}</span>{/if}
        <Link href={HISTORY_PATH} touchTarget>Capture history</Link>
      </p>
      {@render action?.()}
    </div>
  {/if}
</header>

<style>
  header {
    display: flex;
    flex-wrap: wrap;
    gap: var(--cinder-space-3);
    align-items: flex-end;
    justify-content: space-between;
  }

  .open {
    display: flex;
    flex: 1 1 124px;
    flex-direction: column;
    gap: var(--cinder-space-2);
    min-inline-size: 0;
  }

  @media (min-width: 761px) {
    /* The title shrinks in a column of 288px, meant for long ones. This one has room to spare, and
       is the same size as the title of Done. */
    .open > :global(.cinder-page-header) {
      min-inline-size: 289px;
    }
  }

  .open > :global(.inbox-view) {
    align-self: flex-start;
  }

  .summary {
    display: flex;
    flex-direction: column;
    gap: var(--cinder-space-2);
    align-items: flex-end;
  }

  p {
    display: flex;
    flex-wrap: wrap;
    gap: 0 var(--cinder-space-3);
    justify-content: flex-end;
    margin: 0;
    color: var(--cinder-text-subtle);
    font-size: var(--cinder-text-sm);
    font-variant-numeric: tabular-nums;
  }

  @media (max-width: 760px) {
    .summary {
      align-items: stretch;
      inline-size: 100%;
    }

    p {
      justify-content: flex-start;
    }
  }
</style>
