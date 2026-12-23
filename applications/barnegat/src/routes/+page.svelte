<script lang="ts">
  import { Button, Link, PageHeader, Stack, Text } from '@lostgradient/cinder';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<svelte:head>
  <title>Barnegat</title>
</svelte:head>

<Stack gap="var(--cinder-space-6)">
  <PageHeader title="Barnegat" description="A personal Getting Things Done app." />
  <Stack gap="var(--cinder-space-6)" align="start">
    {#if data.person}
      <Text>Signed in as {data.person.displayName}.</Text>
      <Link href="/inbox">Inbox</Link>
      {#if data.signOutPath}
        <form method="post" action={data.signOutPath}>
          <Button type="submit" variant="secondary" label="Sign out" />
        </form>
      {/if}
    {:else}
      <Text>You’re signed out.</Text>
      {#if data.signIn}
        <!-- The sign-in page is not a route of this application, so the browser loads it. -->
        <Link href={data.signIn.path} data-velveteen-reload>{data.signIn.label}</Link>
      {/if}
    {/if}
  </Stack>
</Stack>
