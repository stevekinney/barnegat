<script lang="ts">
  // The Inbox with nothing in it, which is what it is for.
  import { Button, EmptyState } from '@lostgradient/cinder';

  import { lastClarifiedLabel, type PersonClock } from '../captures/capture-words.ts';
  import ApplicationIcon from '../components/application-icon.svelte';

  let {
    lastClarifiedAt,
    clock,
  }: {
    lastClarifiedAt: string | null;
    clock: PersonClock;
  } = $props();
</script>

<EmptyState class="inbox-empty" title="Your Inbox is clear" headingLevel={2}>
  {#snippet illustration()}<ApplicationIcon name="inbox" size={28} />{/snippet}
</EmptyState>
<div class="next">
  {#if lastClarifiedAt !== null}<p>{lastClarifiedLabel(lastClarifiedAt, clock)}</p>{/if}
  <Button variant="secondary" href="/" label="Go to Home" />
</div>

<style>
  .next {
    display: flex;
    flex-direction: column;
    gap: 10px;
    align-items: center;
    text-align: center;
  }

  p {
    margin: 0;
    color: var(--cinder-text-muted);
    font-size: var(--cinder-text-base);
  }
</style>
