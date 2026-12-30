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
  <div class="title"><PageHeader title="Inbox" /></div>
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
  {#if !done}
    <p>
      {#if waiting}<span>{waiting}</span>{/if}
      <Link href={HISTORY_PATH} touchTarget>Capture history</Link>
    </p>
    {#if action}<div class="action">{@render action()}</div>{/if}
  {/if}
</header>

<style>
  /* On a phone, one part under another. */
  header {
    display: flex;
    flex-direction: column;
    gap: var(--cinder-space-2);
  }

  header > :global(.inbox-view) {
    align-self: flex-start;
  }

  p {
    display: flex;
    flex-wrap: wrap;
    gap: 0 var(--cinder-space-3);
    margin: var(--cinder-space-1) 0 0;
    color: var(--cinder-text-subtle);
    font-size: var(--cinder-text-sm);
    font-variant-numeric: tabular-nums;
  }

  .action {
    display: grid;
  }

  /* With room for two columns, how much waits is on the title's line, and what starts on it is
     beside the views. The title is a short one, so both have the whole line. */
  @media (min-width: 761px) {
    header {
      display: grid;
      grid-template-columns: 1fr auto;
      align-items: baseline;
    }

    .title,
    p {
      grid-area: 1 / 1 / auto / -1;
    }

    p {
      position: relative;
      justify-self: end;
      margin: 0;
    }

    .action {
      justify-self: end;
    }
  }
</style>
