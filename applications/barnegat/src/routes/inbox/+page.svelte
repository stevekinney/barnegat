<script lang="ts">
  import type { PageProps } from './$types';

  import InboxPanel from '../../browser/inbox-panel.svelte';

  let { data, form }: PageProps = $props();
</script>

<InboxPanel inbox={data.inbox} captureId={data.captureId} {form} />
