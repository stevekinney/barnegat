<script lang="ts">
  // The Inbox with nothing in it, which is what it is for.
  import { Button, EmptyState } from '@lostgradient/cinder';

  import { lastClarifiedLabel, type PersonClock } from '../captures/capture-words.ts';
  import ApplicationIcon from '../components/application-icon.svelte';

  let {
    lastClarifiedAt,
    clock,
    stopped,
    focusField,
  }: {
    lastClarifiedAt: string | null;
    clock: PersonClock;
    stopped: { disabled?: boolean; 'aria-describedby'?: string; title?: string };
    focusField: () => void;
  } = $props();
</script>

<EmptyState class="inbox-empty" title="Your Inbox is clear" headingLevel={2}>
  {#snippet illustration()}<ApplicationIcon name="inbox" size={28} />{/snippet}
</EmptyState>
<div class="next">
  {#if lastClarifiedAt !== null}<p>{lastClarifiedLabel(lastClarifiedAt, clock)}</p>{/if}
  <div class="buttons">
    <Button variant="secondary" label="Capture something" {...stopped} onclick={focusField} />
    <Button variant="secondary" href="/" label="Go to Home" />
  </div>
</div>

<style>
  .next {
    display: flex;
    flex-direction: column;
    gap: 10px;
    align-items: center;
    text-align: center;
  }

  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: var(--cinder-space-2);
    justify-content: center;
  }

  p {
    margin: 0;
    color: var(--cinder-text-muted);
    font-size: var(--cinder-text-base);
  }
</style>
