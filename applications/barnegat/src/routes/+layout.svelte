<script lang="ts">
  // Cinder's root entry brings its base stylesheet: cascade layers, tokens and foundation rules.
  import '@lostgradient/cinder';
  import Provider from '@lostgradient/backchannel-svelte/provider';
  import type { LayoutProps } from './$types';

  import { catalogTransports } from '../browser/catalog.ts';
  import { personCache } from '../browser/person-cache.ts';
  import SignedInFrame from '../browser/signed-in-frame.svelte';

  let { data, children }: LayoutProps = $props();
</script>

{#if data.signedIn}
  {const { address, person, settings, inboxCount, renderedAt } = $derived(data.signedIn)}
  {const { transport, subscription } = $derived(catalogTransports(person.id))}
  <!-- Everything inside reads and listens as this person, in this person's own cache. It is drawn
       again, with nothing left of the last person, when somebody else has signed in. -->
  <Provider scope={person.id} cache={personCache(person.id)} {transport} {subscription}>
    <SignedInFrame {address} {settings} {inboxCount} {renderedAt} {children} />
  </Provider>
{:else}
  {@render children()}
{/if}
