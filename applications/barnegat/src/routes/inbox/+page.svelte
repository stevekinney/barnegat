<script lang="ts">
  import type { PageProps } from './$types';

  import InboxPanel from '../../browser/inbox-panel.svelte';

  let { data, form }: PageProps = $props();
</script>

<InboxPanel
  address={data.address}
  waiting={data.waiting}
  done={data.done}
  captureId={data.captureId}
  {form}
/>
