<script lang="ts">
  // A plain Inbox: a capture form and the list, kept current by the live feed. The finished
  // Inbox screen is a later issue's; this shows that a capture reaches every open tab.
  import { catalog, type OperationOutput } from '@barnegat/protocol';
  import { activateResource, getCatalogHost } from '@lostgradient/backchannel-svelte';
  import {
    Alert,
    Button,
    DataList,
    Input,
    Link,
    PageHeader,
    Stack,
    StackedListItem,
    Text,
  } from '@lostgradient/cinder';
  import { getNavigation } from '@lostgradient/velveteen/navigation';
  import { onMount, untrack } from 'svelte';
  import { fromAction } from 'svelte/attachments';

  import {
    afterConflict,
    afterSaving,
    afterSending,
    captureIdOf,
    type CaptureDraft,
  } from './capture-draft.ts';
  import { catalogRead, changeSubscription, seedRead } from './catalog.ts';
  import { follow, waitInBrowser } from './live-updates.ts';

  type Inbox = OperationOutput<'inbox.list'>;
  type CaptureResult =
    | { savedId: string; nextCaptureId: string; message?: undefined; text?: undefined }
    | { message: string; text: string; savedId?: undefined; nextCaptureId?: undefined };

  let {
    person,
    inbox,
    captureId,
    signOutPath,
    form,
  }: {
    person: { id: string; displayName: string };
    inbox: Inbox;
    captureId: string;
    signOutPath: string | undefined;
    form: CaptureResult | null | undefined;
  } = $props();

  const host = getCatalogHost();
  const { enhance } = getNavigation();

  // What the server rendered with. The cache and the feed take over from here, so a later
  // render's props are not read again.
  const rendered = untrack(() => ({ inbox, form, captureId }));

  // The page starts with what the server read, and the feed starts after that version.
  seedRead(host, catalog['inbox.list'], {}, rendered.inbox);
  const list = catalogRead(host, catalog['inbox.list'], () => ({}));
  const items = $derived((list.data ?? inbox).items);

  // A capture's id is made before it is sent, so sending it again saves it once.
  let draft = $state<CaptureDraft>({
    text: rendered.form?.text ?? '',
    freshId: rendered.form?.nextCaptureId ?? rendered.captureId,
    sent: undefined,
  });

  onMount(() => {
    const stop = new AbortController();
    void follow(changeSubscription(host, rendered.inbox.version), {
      signal: stop.signal,
      wait: waitInBrowser,
    });
    return () => {
      stop.abort();
    };
  });
</script>

<Stack gap="var(--cinder-space-6)" {@attach activateResource(list)}>
  <PageHeader title="Inbox" description={`Signed in as ${person.displayName}.`} />

  <form
    method="post"
    onsubmit={() => {
      draft = afterSending(draft, crypto.randomUUID());
    }}
    {@attach fromAction(enhance, () => ({
      // Words typed while a capture is being saved stay, so the draft empties the field itself.
      reset: false,
      onResult: (result) => {
        if (result.type !== 'success') {
          if (result.status === 409) draft = afterConflict(draft);
          return;
        }
        draft = afterSaving(draft);
        // This tab shows its own capture without waiting for the feed to say so.
        host.invalidate([catalog['inbox.list'].name]);
      },
    }))}
  >
    <Stack gap="var(--cinder-space-3)" align="start">
      <input type="hidden" name="id" value={captureIdOf(draft)} />
      <Input
        id="capture-text"
        name="text"
        label="Capture"
        bind:value={draft.text}
        error={form?.message}
        autocomplete="off"
        required
      />
      <Button type="submit" variant="primary" label="Capture" />
    </Stack>
  </form>

  {#if list.refreshError}
    <Alert variant="warning">The Inbox could not be refreshed. It shows what was last read.</Alert>
  {/if}

  {#if items.length === 0}
    <Text>Nothing in the Inbox.</Text>
  {:else}
    <DataList {items} key={(item) => item.id} aria-label="Inbox">
      {#snippet children(item)}
        <StackedListItem>
          {#snippet title()}{item.text}{/snippet}
        </StackedListItem>
      {/snippet}
    </DataList>
  {/if}

  <Stack direction="row" gap="var(--cinder-space-4)" align="center">
    <Link href="/">Home</Link>
    {#if signOutPath}
      <form method="post" action={signOutPath}>
        <Button type="submit" variant="ghost" label="Sign out" />
      </form>
    {/if}
  </Stack>
</Stack>
