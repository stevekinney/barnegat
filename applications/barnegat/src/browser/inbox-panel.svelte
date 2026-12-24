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
    VisuallyHidden,
  } from '@lostgradient/cinder';
  import { onMount, untrack } from 'svelte';

  import {
    CAPTURE_CONFLICT,
    afterConflict,
    afterSaving,
    afterSending,
    captureIdOf,
    captureProblem,
    draftAfterForm,
    keepDraft,
    takeKeptDraft,
    type CaptureAnswer,
  } from './capture-draft.ts';
  import { CAPTURE_ID_AND_PERSON_FIELD, writeCaptureIdAndPerson } from './capture-form.ts';
  import ApplicationIcon from '../components/application-icon.svelte';
  import { catalogRead, isFault, seedPageRead } from './catalog.ts';
  import { getChanges } from './changes-context.ts';
  import SessionAlert from './session-alert.svelte';
  import { SESSION_ALERT_ID, sessionChangeIn } from './session-change.ts';

  type Inbox = OperationOutput<'inbox.list'>;

  let {
    inbox,
    captureId,
    form,
  }: {
    /** What the server read, unless it couldn't. */
    inbox: Inbox | undefined;
    captureId: string;
    /** What the form's action answered, when the page's script didn't send it. */
    form: CaptureAnswer | null | undefined;
  } = $props();

  const FIELD_ID = 'capture-text';

  const host = getCatalogHost();

  // What the server rendered with. The cache and the feed take over from here, so a later
  // render's props are not read again.
  const rendered = untrack(() => ({ inbox, form, captureId }));

  // The page starts with what the server read, and the frame's feed keeps it current.
  if (rendered.inbox) {
    seedPageRead(host, catalog['inbox.list'], {}, rendered.inbox, getChanges().version);
  }
  const list = catalogRead(host, catalog['inbox.list'], () => ({}));
  const items = $derived((list.data ?? inbox)?.items);

  // A capture's id is made before it is sent, so sending it again saves it once.
  let draft = $state(draftAfterForm(rendered.form, rendered.captureId));
  /** What is wrong with the words themselves. */
  let problem = $state(
    rendered.form && 'message' in rendered.form ? rendered.form.message : undefined,
  );
  /** Why the last save failed, when the words were fine. */
  let failure: unknown = $state.raw();
  let saving = $state(false);
  /** The person has followed a link away, so nothing here can be seen any more. */
  let gone = false;
  let captured = $state('');

  let page: HTMLElement | undefined = $state();
  let refreshing = $state(false);

  const sessionChange = $derived(
    sessionChangeIn(failure) ?? sessionChangeIn(list.initialError ?? list.refreshError),
  );
  let kept = $state(false);
  // Nothing can be captured until the session is this person's again, so the form stops.
  const blocked = $derived(sessionChange !== undefined);
  /** What each stopped control says of itself: the notice to a screen reader, and why to a pointer. */
  const stopped = $derived(
    blocked
      ? {
          disabled: true,
          'aria-describedby': SESSION_ALERT_ID,
          title:
            sessionChange === 'signed-out'
              ? 'Your session ended. Sign in again to save.'
              : 'Someone else signed in. Nothing more can be saved here.',
        }
      : {},
  );

  function focusField(): void {
    document.getElementById(FIELD_ID)?.focus();
  }

  /** Moves the keyboard to the field from a control that is going away, and from nowhere else. */
  function keepKeyboard(): void {
    const held = document.activeElement;
    if (held === null || held === document.body || page?.contains(held) === true) focusField();
  }

  const tabStorage = () => sessionStorage;

  onMount(() => {
    const back = takeKeptDraft(tabStorage, host.scope);
    if (back !== undefined && draft.text === '') draft = back;
    return () => {
      gone = true;
    };
  });

  // A list read after a save was refused shows the session is this person's again.
  $effect(() => {
    void list.data;
    if (untrack(() => sessionChangeIn(failure)) !== undefined) failure = undefined;
  });

  // Once the session is gone, what was typed waits for this person to be back. If this page finds
  // them back first, it still has the words, so there is nothing to hand back later.
  $effect(() => {
    if (blocked && draft.text !== '') {
      kept = keepDraft(tabStorage, host.scope, $state.snapshot(draft));
    } else if (untrack(() => kept)) {
      takeKeptDraft(tabStorage, host.scope);
      kept = false;
    }
  });

  async function save(): Promise<void> {
    if (saving || blocked) return;
    problem = captureProblem(draft.text);
    captured = '';
    if (problem !== undefined) {
      focusField();
      return;
    }
    const input = { id: captureIdOf(draft), text: draft.text };
    draft = afterSending(draft, crypto.randomUUID());
    saving = true;
    try {
      await host.call(catalog['inbox.capture'].name, input);
      failure = undefined;
      draft = afterSaving(draft);
      captured = input.text.length > 60 ? `${input.text.slice(0, 59)}…` : input.text;
      // This tab shows its own capture without waiting for the feed to say so.
      host.invalidate([catalog['inbox.list'].name, catalog['inbox.count'].name]);
    } catch (reason) {
      if (isFault(reason, 'Conflict')) {
        failure = undefined;
        draft = afterConflict(draft);
        problem = CAPTURE_CONFLICT;
      } else {
        failure = reason;
      }
      // Nobody is here to be told, so the words wait in the field for the next visit.
      if (gone) keepDraft(tabStorage, host.scope, $state.snapshot(draft));
    } finally {
      saving = false;
    }
    if (!blocked && !gone) keepKeyboard();
  }

  async function refresh(): Promise<void> {
    refreshing = true;
    try {
      await list.refresh();
      keepKeyboard();
    } catch {
      // The alert that offered this says so for as long as it is true.
    } finally {
      refreshing = false;
    }
  }
</script>

<div class="inbox" bind:this={page} {@attach activateResource(list)}>
  <PageHeader title="Inbox" />

  {#if sessionChange}
    <SessionAlert change={sessionChange} address="/inbox" {kept} />
  {/if}

  <!-- Without the page's script the form goes to the page's action, which saves it the same way. -->
  <form
    method="post"
    novalidate
    aria-label="Capture"
    onsubmit={(event) => {
      event.preventDefault();
      void save();
    }}
  >
    <Input
      id={FIELD_ID}
      name="text"
      label="Capture a task"
      labelVisible={false}
      placeholder="What’s on your mind?"
      bind:value={draft.text}
      error={problem}
      autocomplete="off"
      {...stopped}
      groupClassName="capture-field"
      trailingInteractive
    >
      {#snippet trailing()}
        <!-- The button says which capture this is and whom the page was drawn for, so the form
             sends both without the script too. -->
        <Button
          type="submit"
          variant="primary"
          label="Capture"
          name={CAPTURE_ID_AND_PERSON_FIELD}
          value={writeCaptureIdAndPerson({ captureId: captureIdOf(draft), personId: host.scope })}
          loading={saving}
          loadingStatus="Saving…"
          {...stopped}
        />
      {/snippet}
    </Input>
    {#snippet said()}{#if captured}Captured “{captured}”.{/if}{/snippet}
    <!-- A current list shows what was captured. Without one, these words are all that says so. -->
    <div role="status">
      {#if items && !list.refreshError}<VisuallyHidden>{@render said()}</VisuallyHidden>
      {:else if captured}<p class="captured">{@render said()}</p>{/if}
    </div>
  </form>

  {#if failure && sessionChange === undefined}
    <Alert variant="danger" heading="Couldn’t capture that">
      Your text is still in the box. Nothing was added.
      {#snippet actions()}
        <Button size="sm" variant="secondary" label="Try again" onclick={() => void save()} />
      {/snippet}
    </Alert>
  {/if}

  {#snippet readAgain()}
    <Button
      size="sm"
      variant="secondary"
      label="Try again"
      loading={refreshing}
      onclick={() => void refresh()}
    />
  {/snippet}
  {#if sessionChange}
    <!-- The alert above says what to do, and reading again can't help until then. -->
  {:else if items === undefined}
    <Alert variant="danger" heading="The Inbox didn’t load" actions={readAgain}>
      Check your connection, then try again.
    </Alert>
  {:else if list.refreshError}
    <Alert variant="warning" actions={readAgain}>
      The Inbox couldn’t be refreshed. It shows what was last read.
    </Alert>
  {/if}

  {#if items?.length === 0}
    <EmptyState class="inbox-clear" title="Your Inbox is clear" headingLevel={2}>
      {#snippet illustration()}<ApplicationIcon name="inbox" size={28} />{/snippet}
    </EmptyState>
    <div class="next">
      <Button variant="secondary" label="Capture something" {...stopped} onclick={focusField} />
      <Button variant="secondary" href="/" label="Go to Home" />
    </div>
  {:else if items}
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

  /* The field's own inset is round the button too, so it sits as far from every edge. */
  .inbox :global(.capture-field > .cinder-input-group__trailing) {
    padding-inline: 0;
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

  /* The design's stopped controls: their own colors at half strength. */
  .inbox :global(:is(.cinder-input, .cinder-button):disabled) {
    opacity: 0.5;
  }

  .inbox :global(.cinder-input:disabled) {
    color: var(--cinder-text-default);
  }

  .inbox :global(.cinder-button:disabled) {
    border-color: var(--cinder-button-border);
    background: var(--cinder-button-background);
    color: var(--cinder-button-foreground);
  }

  .inbox :global(.cinder-button.button-variant-primary:disabled) {
    border-color: transparent;
    background: var(--cinder-accent-solid);
    color: var(--cinder-accent-contrast);
  }

  .captured {
    margin: var(--cinder-space-2) 0 0;
    overflow-wrap: anywhere;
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
