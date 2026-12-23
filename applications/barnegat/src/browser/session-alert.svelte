<script lang="ts">
  // What a page says when its session ended or became someone else's in another tab, and the way
  // back. Trying again can't help until then, so it isn't offered.
  import { Alert, Button } from '@lostgradient/cinder';

  import type { SessionChange } from './session-change.ts';

  let {
    change,
    kept,
  }: {
    change: SessionChange;
    /** Whether something typed here is kept for when this person is back. */
    kept: boolean;
  } = $props();
</script>

{#if change === 'signed-out'}
  <Alert variant="danger" heading="Your session ended">
    {kept
      ? 'Sign in again to save. What you typed is kept on this device until you’re back.'
      : 'Sign in again to keep working.'}
    {#snippet actions()}
      <!-- Signing in again leaves the application, so the browser loads that page. -->
      <Button size="sm" variant="secondary" href="/" label="Sign in again" data-velveteen-reload />
    {/snippet}
  </Alert>
{:else}
  <Alert variant="danger" heading="Someone else signed in">
    Nothing more can be saved here.
    {#if kept}What you typed is kept on this device until you’re back.{/if}
    {#snippet actions()}
      <Button
        size="sm"
        variant="secondary"
        label="Reload the page"
        onclick={() => {
          location.reload();
        }}
      />
    {/snippet}
  </Alert>
{/if}
