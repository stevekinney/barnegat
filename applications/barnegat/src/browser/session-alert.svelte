<script lang="ts">
  // What a page says when its session ended or became someone else's in another tab, and the way
  // back. Trying again can't help until then, so it isn't offered, and the page's own controls stop
  // working: each is described by this notice, which says why.
  import { Alert, Link } from '@lostgradient/cinder';
  import { onMount } from 'svelte';

  import { SESSION_ALERT_ID, type SessionChange } from './session-change.ts';

  let {
    change,
    address,
    kept = false,
    lost = false,
  }: {
    change: SessionChange;
    /** The page's own address, to load it again as whoever is signed in now. */
    address: string;
    /** Something typed here is kept for when this person is back. */
    kept?: boolean;
    /** A change made here was refused and is not kept. */
    lost?: boolean;
  } = $props();

  // The control that found this out may go away or stop working as this appears. If it does, the
  // keyboard moves to the one control that helps. Read before the rest of the page changes.
  const held = typeof document === 'undefined' ? null : document.activeElement;

  onMount(() => {
    if (held === null || held === document.body) return;
    if (held.isConnected && !held.matches(':disabled')) return;
    document.querySelector<HTMLElement>(`#${SESSION_ALERT_ID} a`)?.focus();
  });
</script>

<Alert id={SESSION_ALERT_ID} variant="danger" icon={false} class="session-alert">
  <strong>{change === 'signed-out' ? 'Your session ended' : 'Someone else signed in'}</strong>
  <span>
    {#if lost}That change wasn’t saved.{/if}
    {#if change === 'someone-else'}
      Nothing more can be saved here.
      {#if kept}What you typed is kept on this device until you’re back.{/if}
    {:else if kept}
      Sign in again to save. What you typed is kept on this device until you’re back.
    {:else}
      Sign in again to keep working.
    {/if}
  </span>
  <!-- The session is the browser's, so the browser loads either page. -->
  <Link href={change === 'signed-out' ? '/' : address} touchTarget data-velveteen-reload>
    {change === 'signed-out' ? 'Sign in again' : 'Reload the page'}
  </Link>
</Alert>

<style>
  /* The working app's notice: one line that wraps, in the status's own color, with an edge. */
  :global(.cinder-alert.session-alert) {
    padding: var(--cinder-space-3) var(--cinder-space-4);
    border-color: var(--cinder-status-danger-border);
    background: color-mix(
      in oklab,
      var(--cinder-status-danger-solid) 12%,
      var(--cinder-surface-raised)
    );
    color: var(--cinder-status-danger-text);
    font-size: var(--cinder-text-base);
  }

  :global(.cinder-alert.session-alert .cinder-alert__content) {
    display: flex;
    flex-wrap: wrap;
    gap: var(--cinder-space-1) var(--cinder-space-3);
    align-items: baseline;
  }

  strong {
    font-weight: var(--cinder-font-semibold);
  }

  /* No line of one word at the end. */
  span {
    text-wrap: pretty;
  }
</style>
