<script lang="ts">
  import type { PageProps } from './$types';

  import InboxPanel from '../../browser/inbox-panel.svelte';

  let { data, form }: PageProps = $props();
</script>

<svelte:head>
  <title>Inbox</title>
</svelte:head>

<InboxPanel inbox={data.inbox} captureId={data.captureId} {form} />
