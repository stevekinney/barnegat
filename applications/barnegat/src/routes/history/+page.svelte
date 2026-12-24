<script lang="ts">
  import type { PageProps } from './$types';

  import HistoryPanel from '../../browser/history-panel.svelte';

  let { data }: PageProps = $props();
</script>

<HistoryPanel address={data.address} history={data.history} />
