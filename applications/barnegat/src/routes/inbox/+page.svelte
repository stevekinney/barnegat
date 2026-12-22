<script lang="ts">
  import Provider from '@lostgradient/backchannel-svelte/provider';
  import type { PageProps } from './$types';

  import { catalogTransports } from '../../browser/catalog.ts';
  import InboxPanel from '../../browser/inbox-panel.svelte';
  import { personCache } from '../../browser/person-cache.ts';

  let { data, form }: PageProps = $props();

  const { transport, subscription } = catalogTransports();
</script>

<svelte:head>
  <title>Inbox</title>
</svelte:head>

<!-- Everything inside reads and listens as this person, in this person's own cache. -->
<Provider scope={data.person.id} cache={personCache(data.person.id)} {transport} {subscription}>
  <InboxPanel
    person={data.person}
    inbox={data.inbox}
    captureId={data.captureId}
    signOutPath={data.signOutPath}
    {form}
  />
</Provider>
