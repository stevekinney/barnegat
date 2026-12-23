<script lang="ts">
  // A plain Inbox: a capture form and the list, kept current by the live feed. The finished
  // Inbox screen is a later issue's; this shows that a capture reaches every open tab.
  import { catalog, type OperationOutput } from '@barnegat/protocol';
  import { activateResource, getCatalogHost } from '@lostgradient/backchannel-svelte';
  import {
    Alert,
    Button,
    DataList,
    EmptyState,
    Input,
    PageHeader,
    StackedListItem,
  } from '@lostgradient/cinder';
  import { getNavigation } from '@lostgradient/velveteen/navigation';
  import { untrack } from 'svelte';
  import { fromAction } from 'svelte/attachments';

  import {
    afterConflict,
    afterSaving,
    afterSending,
    captureIdOf,
    type CaptureDraft,
  } from './capture-draft.ts';
  import ApplicationIcon from '../components/application-icon.svelte';
  import { catalogRead, seedPageRead } from './catalog.ts';
  import { getChanges } from './changes-context.ts';

  type Inbox = OperationOutput<'inbox.list'>;
  type CaptureResult =
    | { savedId: string; nextCaptureId: string; message?: undefined; text?: undefined }
    | { message: string; text: string; savedId?: undefined; nextCaptureId?: undefined };

  let {
    inbox,
    captureId,
    form,
  }: {
    inbox: Inbox;
    captureId: string;
    form: CaptureResult | null | undefined;
  } = $props();

  const FIELD_ID = 'capture-text';

  const host = getCatalogHost();
  const { enhance } = getNavigation();

  // What the server rendered with. The cache and the feed take over from here, so a later
  // render's props are not read again.
  const rendered = untrack(() => ({ inbox, form, captureId }));

  // The page starts with what the server read, and the frame's feed keeps it current.
  seedPageRead(host, catalog['inbox.list'], {}, rendered.inbox, getChanges().version);
  const list = catalogRead(host, catalog['inbox.list'], () => ({}));
  const items = $derived((list.data ?? inbox).items);

  // A capture's id is made before it is sent, so sending it again saves it once.
  let draft = $state<CaptureDraft>({
    text: rendered.form?.text ?? '',
    freshId: rendered.form?.nextCaptureId ?? rendered.captureId,
    sent: undefined,
  });

  function focusField(): void {
    document.getElementById(FIELD_ID)?.focus();
  }
</script>

<div class="inbox" {@attach activateResource(list)}>
  <PageHeader title="Inbox" />

  <form
    method="post"
    novalidate
    aria-label="Capture"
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
        host.invalidate([catalog['inbox.list'].name, catalog['inbox.count'].name]);
      },
    }))}
  >
    <Input
      id={FIELD_ID}
      name="text"
      label="Capture a task"
      labelVisible={false}
      placeholder="What’s on your mind?"
      bind:value={draft.text}
      error={form?.message}
      autocomplete="off"
      groupClassName="capture-field"
      trailingInteractive
    >
      {#snippet trailing()}
        <!-- The button carries the capture's id, so the form sends it with or without JavaScript. -->
        <Button
          type="submit"
          variant="primary"
          label="Capture"
          name="id"
          value={captureIdOf(draft)}
        />
      {/snippet}
    </Input>
  </form>

  {#if list.refreshError}
    <Alert variant="warning">
      The Inbox couldn’t be refreshed. It shows what was last read.
      {#snippet actions()}
        <Button
          size="sm"
          variant="secondary"
          label="Try again"
          onclick={() => {
            list.refresh().catch(() => undefined);
          }}
        />
      {/snippet}
    </Alert>
  {/if}

  {#if items.length === 0}
    <EmptyState class="inbox-clear" title="Your Inbox is clear" headingLevel={2}>
      {#snippet illustration()}<ApplicationIcon name="inbox" size={28} />{/snippet}
    </EmptyState>
    <div class="next">
      <Button variant="secondary" label="Capture something" onclick={focusField} />
      <Button variant="secondary" href="/" label="Go to Home" />
    </div>
  {:else}
    <div class="captures">
      <DataList {items} key={(item) => item.id} aria-label="Inbox tasks">
        {#snippet children(item)}
          <StackedListItem>
            {#snippet title()}<span class="capture">{item.text}</span>{/snippet}
          </StackedListItem>
        {/snippet}
      </DataList>
    </div>
  {/if}
</div>

<style>
  .inbox {
    display: flex;
    flex-direction: column;
    gap: var(--page-gap);
  }

  /* One framed field with its button inside. */
  .inbox :global(.capture-field) {
    display: flex;
    gap: var(--cinder-space-2);
    align-items: center;
    padding: 6px;
    /* The one line that says where the field is, so it stands out from the page three to one. */
    border: 1px solid var(--cinder-control-border);
    border-radius: var(--cinder-radius-lg);
    background: var(--cinder-surface-raised);
  }

  .inbox :global(.capture-field:focus-within) {
    box-shadow: 0 0 0 2px var(--cinder-accent-solid);
  }

  .inbox :global(.capture-field:has([aria-invalid='true'])) {
    border-color: var(--cinder-status-danger-solid);
  }

  .inbox :global(.capture-field .cinder-input) {
    flex: 1;
    min-inline-size: 0;
    padding: var(--cinder-space-1) var(--cinder-space-2);
    border: 0;
    outline: none;
    background: transparent;
    box-shadow: none;
    font-size: 1rem;
  }

  .captures {
    --cinder-data-list-inline-inset: var(--cinder-space-4);

    padding-block: 6px;
    border: 1px solid var(--cinder-border);
    border-radius: var(--cinder-radius-lg);
    background: var(--cinder-surface-raised);
  }

  .capture {
    display: block;
    max-inline-size: 50ch;
    font-size: var(--cinder-text-base);
    font-weight: var(--cinder-font-medium);
    overflow-wrap: anywhere;
    white-space: pre-line;
  }

  /* A capture has no page of its own yet, so its whole text is here. */
  .captures :global(.cinder-stacked-list-item__title) {
    -webkit-line-clamp: none;
    line-clamp: none;
  }

  .inbox :global(.inbox-clear) {
    flex-grow: 0;
    padding: var(--cinder-space-8) var(--cinder-space-5);
    border: 1px solid var(--cinder-border-muted);
    border-radius: var(--cinder-radius-lg);
    background: transparent;
  }

  .inbox :global(.inbox-clear .cinder-empty-state-illustration) {
    margin: 0;
  }

  .next {
    display: flex;
    flex-wrap: wrap;
    gap: var(--cinder-space-2);
    justify-content: center;
  }

  /* The message under the field, as every refused field in the design has it. */
  .inbox :global(.cinder-input-field__error) {
    margin-block-start: calc(var(--page-gap) - var(--cinder-space-1));
    font-size: var(--cinder-text-sm);
    font-weight: var(--cinder-font-medium);
  }

  .inbox :global(.cinder-input-field__error > svg) {
    display: none;
  }
</style>
