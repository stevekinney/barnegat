<script lang="ts">
  // What a page says when its list couldn't be read, or couldn't be read again, and the way to try.
  import { Alert, Button } from '@lostgradient/cinder';

  let {
    name,
    standing,
    refresh,
    onRead,
  }: {
    /** What the list is of, such as `The Inbox`. */
    name: string;
    standing: 'failed' | 'stale';
    refresh: () => Promise<unknown>;
    /** The list was read, so this is going away with the keyboard in it. */
    onRead: () => void;
  } = $props();

  let reading = $state(false);

  async function readAgain(): Promise<void> {
    reading = true;
    try {
      await refresh();
      onRead();
    } catch {
      // This says so for as long as it is true.
    } finally {
      reading = false;
    }
  }
</script>

{#snippet actions()}
  <Button
    size="sm"
    variant="secondary"
    label="Try again"
    loading={reading}
    onclick={() => void readAgain()}
  />
{/snippet}

{#if standing === 'failed'}
  <Alert variant="danger" heading={`${name} didn’t load`} {actions}>
    Check your connection, then try again.
  </Alert>
{:else}
  <Alert variant="warning" {actions}>
    {name} couldn’t be refreshed. It shows what was last read.
  </Alert>
{/if}
