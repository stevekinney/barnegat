<script lang="ts">
  import type { PageProps } from './$types';

  import HomePanel from '../browser/home-panel.svelte';
  import SignedOut from '../components/signed-out.svelte';

  let { data }: PageProps = $props();
</script>

{#if data.signedIn}
  <HomePanel displayName={data.signedIn.person.displayName} signOutPath={data.signOutPath} />
{:else}
  <SignedOut signIn={data.signIn} />
{/if}
