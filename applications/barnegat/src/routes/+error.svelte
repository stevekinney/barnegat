<script lang="ts">
  import { getNavigationState } from '@lostgradient/velveteen/navigation';

  import Problem from '../components/problem.svelte';

  let { status }: { status: number } = $props();

  const application = getNavigationState();
  const path = $derived.by(() => {
    const { pathname, search } = new URL(application.page.payload.url, 'http://page.invalid');
    return pathname + search;
  });
</script>

<svelte:head>
  <title>{status === 404 ? 'Page not found' : 'Something went wrong'}</title>
</svelte:head>

<Problem {status} {path} />
