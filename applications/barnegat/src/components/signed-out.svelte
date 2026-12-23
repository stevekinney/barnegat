<script lang="ts">
  // What a signed-out person sees at any address that needs a session. How to sign in comes from
  // whichever way of signing in the Worker has.
  import { Button } from '@lostgradient/cinder';

  import Gate from './gate.svelte';

  let { signIn }: { signIn: { path: string; label: string } | undefined } = $props();
</script>

<Gate
  title="You’re signed out."
  description={signIn ? 'Sign in to see your lists.' : 'A personal Getting Things Done app.'}
>
  {#if signIn}
    <!-- The sign-in page is not a route of this application, so the browser loads it. -->
    <Button
      variant="primary"
      size="lg"
      fullWidth
      class="signed-out-action"
      href={signIn.path}
      label={signIn.label}
      data-velveteen-reload
    />
  {/if}
</Gate>

<style>
  :global(.signed-out-action) {
    min-block-size: 48px;
    font-size: 1rem;
  }
</style>
