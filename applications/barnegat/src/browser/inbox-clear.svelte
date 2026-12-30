<script lang="ts">
  // The Inbox with nothing in it, which is what it is for.
  import { Button, EmptyState, Link } from '@lostgradient/cinder';

  import { HISTORY_PATH } from '../captures/addresses.ts';
  import { lastClarifiedLabel, type PersonClock } from '../captures/capture-words.ts';
  import ApplicationIcon from '../components/application-icon.svelte';
  import { getLongerCapture } from './longer-capture-context.ts';

  let {
    lastClarifiedAt,
    clock,
  }: {
    lastClarifiedAt: string | null;
    clock: PersonClock;
  } = $props();

  const longerCapture = getLongerCapture();
</script>

<EmptyState class="inbox-empty" title="Your Inbox is clear" headingLevel={2}>
  {#snippet illustration()}<ApplicationIcon name="inbox" size={28} />{/snippet}
</EmptyState>
<div class="next">
  {#if lastClarifiedAt !== null}<p>{lastClarifiedLabel(lastClarifiedAt, clock)}</p>{/if}
  <div class="actions">
    <Button variant="secondary" label="Capture something" onclick={() => longerCapture.open()} />
    <Button variant="secondary" href="/" label="Go to Home" />
  </div>
  <span class="history">
    <Link href={HISTORY_PATH} color="inherit" touchTarget>Find an earlier capture</Link>
  </span>
</div>

<style>
  .next {
    display: flex;
    flex-direction: column;
    gap: 10px;
    align-items: center;
    text-align: center;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--cinder-space-2);
    justify-content: center;
  }

  .history {
    color: var(--cinder-text-subtle);
    font-size: var(--cinder-text-sm);
  }

  p {
    margin: 0;
    color: var(--cinder-text-muted);
    font-size: var(--cinder-text-base);
  }
</style>
