<script lang="ts">
  // Cinder's root entry brings its base stylesheet: cascade layers, tokens and foundation rules.
  import '@lostgradient/cinder';
  import Provider from '@lostgradient/backchannel-svelte/provider';
  import type { LayoutProps } from './$types';

  import { catalogTransports } from '../browser/catalog.ts';
  import { personCache } from '../browser/person-cache.ts';
  import SignedInFrame from '../browser/signed-in-frame.svelte';

  let { data, children }: LayoutProps = $props();

  const { transport, subscription } = catalogTransports();
</script>

{#if data.signedIn}
  {const { person, settings, inboxCount } = $derived(data.signedIn)}
  <!-- Everything inside reads and listens as this person, in this person's own cache. -->
  <Provider scope={person.id} cache={personCache(person.id)} {transport} {subscription}>
    <SignedInFrame {settings} {inboxCount} {children} />
  </Provider>
{:else}
  {@render children()}
{/if}
