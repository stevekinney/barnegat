<script lang="ts">
  import { DescriptionList, PageHeader } from '@lostgradient/cinder';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<svelte:head>
  <title>Barnegat</title>
</svelte:head>

<PageHeader title="Barnegat" description="A personal Getting Things Done app." />

<DescriptionList
  variant="two-column"
  items={[{ term: 'Environment', definition: data.environment }]}
/>
