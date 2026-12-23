<script lang="ts">
  import MoreMenu from '../../components/more-menu.svelte';
  import { SHIPPED_VIEWS, navigationFor } from '../../navigation/navigation.ts';

  const navigation = navigationFor(SHIPPED_VIEWS);
</script>

<svelte:head>
  <title>More</title>
</svelte:head>

<MoreMenu {navigation} />
