<script lang="ts">
  // Home, before the screen that answers "What can I do now?" is built: the way to the Inbox, and
  // who is signed in.
  import { catalog } from '@barnegat/protocol';
  import { activateResource, getCatalogHost } from '@lostgradient/backchannel-svelte';
  import { Button, PageHeader, Text } from '@lostgradient/cinder';

  import { catalogRead } from './catalog.ts';

  let { displayName, signOutPath }: { displayName: string; signOutPath: string | undefined } =
    $props();

  const host = getCatalogHost();
  const count = catalogRead(host, catalog['inbox.count'], () => ({}));
  const label = $derived.by(() => {
    if (count.data === undefined || count.refreshError) return 'Open the Inbox';
    const { unprocessed } = count.data;
    if (unprocessed === 0) return 'Your Inbox is clear';
    return `${unprocessed.toLocaleString('en-US')} ${unprocessed === 1 ? 'capture' : 'captures'} to clarify`;
  });
</script>

<div {@attach activateResource(count)}>
  <PageHeader title="Home" compactActions={false}>
    {#snippet actions()}<Button variant="secondary" href="/inbox" {label} />{/snippet}
  </PageHeader>
</div>

<div class="person">
  <Text>Signed in as {displayName}.</Text>
  {#if signOutPath}
    <form method="post" action={signOutPath}>
      <Button type="submit" variant="ghost" label="Sign out" />
    </form>
  {/if}
</div>

<style>
  .person {
    display: flex;
    flex-wrap: wrap;
    gap: var(--cinder-space-2) var(--cinder-space-3);
    align-items: center;
    justify-content: space-between;
    padding: var(--cinder-space-3) var(--cinder-space-4);
    border: 1px solid var(--cinder-border);
    border-radius: var(--cinder-radius-lg);
    background: var(--cinder-surface-raised);
  }
</style>
