<script lang="ts">
  // The Inbox: a field that captures, what waits under its filters, and what is done. The page
  // stays while its address changes, so what is typed and what can be undone outlive a filter.
  import { INBOX_FILTERS, catalog, type Capture, type OperationOutput } from '@barnegat/protocol';
  import { captureLine } from '@barnegat/domain';
  import { activateResource, getCatalogHost } from '@lostgradient/backchannel-svelte';
  import { Alert, Button, Input, Tab, TabList, Tabs, VisuallyHidden } from '@lostgradient/cinder';
  import { useToast } from '@lostgradient/cinder/toast-region';
  import { getNavigation } from '@lostgradient/velveteen/navigation';
  import { onMount, tick as rendered, untrack } from 'svelte';
  import { SvelteMap, SvelteSet } from 'svelte/reactivity';

  import { inboxAddress, type InboxAddress, type InboxFilter } from '../captures/addresses.ts';
  import { waitingLabel } from '../captures/capture-words.ts';
  import InboxHeader from '../components/inbox-header.svelte';
  import { changeCapture } from './capture-change.ts';
  import {
    CAPTURE_CONFLICT,
    afterConflict,
    afterSaving,
    afterSending,
    captureIdOf,
    captureProblem,
    draftAfterForm,
    keepDraft,
    lengthCount,
    named,
    takeKeptDraft,
    type CaptureAnswer,
  } from './capture-draft.ts';
  import { CAPTURE_ID_AND_PERSON_FIELD, writeCaptureIdAndPerson } from './capture-form.ts';
  import { captureSourceHere } from './capture-source.ts';
  import { catalogRead, isFault } from './catalog.ts';
  import { getClock } from './clock-context.ts';
  import InboxDone from './inbox-done.svelte';
  import InboxWaiting from './inbox-waiting.svelte';
  import { intoView } from './into-view.ts';
  import { readsChangedBy } from './live-updates.ts';
  import SessionAlert from './session-alert.svelte';
  import { SESSION_ALERT_ID, sessionChangeIn } from './session-change.ts';

  let {
    address,
    waiting,
    done,
    captureId,
    form,
  }: {
    address: InboxAddress;
    /** What the server read for the address, unless it couldn't. */
    waiting: OperationOutput<'inbox.list'> | undefined;
    done: OperationOutput<'done.list'> | undefined;
    captureId: string;
    /** What the form's action answered, when the page's script didn't send it. */
    form: CaptureAnswer | null | undefined;
  } = $props();

  const FIELD_ID = 'capture-text';

  const PROBLEM_ID = 'capture-problem';
  const LIST_ID = 'inbox-list';

  const host = getCatalogHost();
  const clock = getClock();
  const toast = useToast();
  const { goto } = getNavigation();

  // What the server drew the form with. What is typed takes over from here, so a later render's
  // props are not read again.
  const drawn = untrack(() => ({ form, captureId }));

  const countRead = catalogRead(host, catalog['inbox.count'], () => ({}));
  /** Counts that couldn't be refreshed may be wrong, so they are left out. */
  const count = $derived(countRead.refreshError == null ? countRead.data : undefined);
  /** What the open list last failed with, and what it last held. */
  let listFailure: unknown = $state.raw();
  let list: OperationOutput<'inbox.list'> | undefined = $state.raw();

  // A capture's id is made before it is sent, so sending it again saves it once.
  let draft = $state(draftAfterForm(drawn.form, drawn.captureId));
  /** What is wrong with the words themselves. */
  let problem = $state(drawn.form && 'message' in drawn.form ? drawn.form.message : undefined);
  /** Why the last save failed, when the words were fine. */
  let failure: unknown = $state.raw();
  let saving = $state(false);
  /** The person has followed a link away, so nothing here can be seen any more. */
  let gone = false;
  let captured: { readonly id: string; readonly text: string } | undefined = $state.raw();

  let page: HTMLElement | undefined = $state();

  const sessionChange = $derived(sessionChangeIn(failure) ?? sessionChangeIn(listFailure));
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

  function hearList(why: unknown, read?: OperationOutput<'inbox.list'>): void {
    listFailure = why;
    list = read;
    // A list read after a save was refused shows the session is this person's again.
    if (why === undefined && sessionChangeIn(failure) !== undefined) failure = undefined;
  }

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
    captured = undefined;
    if (problem !== undefined) {
      focusField();
      return;
    }
    const input = { id: captureIdOf(draft), text: draft.text, source: captureSourceHere() };
    draft = afterSending(draft, crypto.randomUUID());
    saving = true;
    try {
      await host.call(catalog['inbox.capture'].name, input);
      failure = undefined;
      draft = afterSaving(draft);
      captured = { id: input.id, text: named(input.text) };
      // This tab shows its own capture without waiting for the feed to say so.
      host.invalidate(readsChangedBy('capture'));
      if (!gone && address.show !== 'all') await show('all');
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

  function show(filter: InboxFilter): Promise<void> {
    return goto(inboxAddress({ show: filter }), { noScroll: true, keepFocus: true });
  }

  function pick(value: string): string {
    const filter = INBOX_FILTERS.find((candidate) => candidate === value);
    if (filter !== undefined && filter !== address.show) void show(filter);
    // The tab changes when the page does.
    return address.show;
  }

  // A page of the list that a link in the list opened takes the keyboard, since the link is gone.
  let opened = untrack(() => address.after);
  $effect(() => {
    if (address.after === opened) return;
    opened = address.after;
    if (document.activeElement === document.body) document.getElementById(LIST_ID)?.focus();
  });

  /** The captures being checked off now. */
  const ticking = new SvelteSet<string>();
  /** The version each one left at. The list still holds them until it is read again. */
  const left = new SvelteMap<string, number>();
  /** What couldn't be checked off, for another try at exactly the same thing. */
  let unticked: { item: Capture; beside: Capture | undefined } | undefined = $state.raw();

  const lineOf = (item: Capture): string => captureLine(item.text, 60);

  async function checkOff(item: Capture, beside: Capture | undefined): Promise<void> {
    if (blocked || ticking.has(item.id)) return;
    ticking.add(item.id);
    unticked = undefined;
    const outcome = await changeCapture(host, 'inbox.complete', item);
    if (outcome.kind === 'changed') {
      const { version } = outcome.item;
      moveOn(item, beside);
      left.set(item.id, version);
      toast.show(`Checked off “${lineOf(item)}”.`, {
        variant: 'success',
        undo: () => void putBack(outcome.item),
      });
    } else if (outcome.kind === 'refused') {
      failure = outcome.reason;
    } else if (outcome.kind === 'overtaken') {
      sayOvertaken(item);
    } else {
      unticked = { item, beside };
    }
    ticking.delete(item.id);
  }

  /** The row is going away, so the keyboard goes to the one beside it. */
  function moveOn(item: Capture, beside: Capture | undefined): void {
    const row = document.getElementById(`inbox-box-${item.id}`)?.closest('li');
    if (!row?.contains(document.activeElement)) return;
    // The one beside it may have been checked off too, and be gone already.
    const next = beside && document.getElementById(`inbox-box-${beside.id}`);
    if (next) next.focus();
    else focusField();
  }

  function sayOvertaken(item: Capture): void {
    toast.show(`“${lineOf(item)}” was changed somewhere else, so it was left as it is.`, {
      variant: 'warning',
    });
  }

  async function putBack(item: Capture): Promise<void> {
    const outcome = await changeCapture(host, 'inbox.reopen', item);
    if (outcome.kind === 'changed') {
      left.delete(item.id);
      await rendered();
      if (!gone && document.activeElement === document.body) focusField();
    } else if (outcome.kind === 'refused') {
      failure = outcome.reason;
    } else if (outcome.kind === 'overtaken') {
      sayOvertaken(item);
    } else {
      toast.show(`Couldn’t put “${lineOf(item)}” back.`, {
        variant: 'danger',
        action: { label: 'Try again', onAction: () => void putBack(item) },
      });
    }
  }

  // An Undo is for the page it was offered on.
  onMount(() => () => {
    toast.dismissUndo();
  });

  const saidInSight = $derived(
    // A long list, or another filter, may not show what was just captured. These words do.
    captured !== undefined &&
      (list === undefined || listFailure !== undefined || list.nextCursor !== null),
  );
  const counted = $derived(lengthCount(draft.text));
</script>

<div class="inbox" bind:this={page} {@attach activateResource(countRead)}>
  <InboxHeader
    done={address.show === 'done'}
    waiting={count
      ? count.unprocessed > 0
        ? waitingLabel(count, clock)
        : undefined
      : countRead.initialError == null && countRead.refreshError == null
        ? 'Loading'
        : undefined}
    clear={count?.unprocessed === 0}
  />

  {#if address.show === 'done'}
    {@render session()}
    {#key address.after}
      <InboxDone
        after={address.after}
        answer={done}
        ended={blocked}
        onRead={hearList}
        {keepKeyboard}
      />
    {/key}
  {:else}
    {@render toDo(address.show)}
  {/if}
</div>

{#snippet session()}
  {#if sessionChange}
    <SessionAlert change={sessionChange} address={inboxAddress(address)} {kept} />
  {/if}
{/snippet}

{#snippet toDo(filter: InboxFilter)}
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
      oninput={() => {
        problem = undefined;
      }}
      aria-invalid={problem === undefined ? undefined : true}
      aria-describedby={problem === undefined ? undefined : PROBLEM_ID}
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
    <div class="notes">
      {#if problem}<p class="problem" id={PROBLEM_ID} role="alert">{problem}</p>{/if}
      <div role="status">
        {#if captured && saidInSight}
          <p>Captured “{captureLine(captured.text, 30)}”.</p>
        {:else}
          <VisuallyHidden>
            {#if captured}Captured “{captured.text}”.{/if}
          </VisuallyHidden>
        {/if}
      </div>
      {#if counted}<p class="counted">{counted}</p>{/if}
    </div>
  </form>

  <Tabs value={filter} onValueChangeRequest={pick} collapseOnOverflow={false} class="filters">
    <TabList label="Inbox filter">
      {@render tab('all', 'All', count?.unprocessed)}
      {@render tab('drafts', 'Drafts', count?.drafts)}
      {@render tab('skipped', 'Skipped', count?.skipped)}
    </TabList>
  </Tabs>

  <!-- What went wrong is said below the filters, so they stay where they were. -->
  {@render session()}
  {#if failure && sessionChange === undefined}
    <Alert variant="danger" heading="Couldn’t capture that">
      Your text is still in the box. Nothing was added.
      {#snippet actions()}
        <Button size="sm" variant="secondary" label="Try again" onclick={() => void save()} />
      {/snippet}
    </Alert>
  {/if}

  {#if unticked && !blocked}
    {const { item, beside } = $derived(unticked)}
    <div {@attach intoView}>
      <Alert variant="danger" heading={`Couldn’t check off “${lineOf(item)}”`}>
        Check your connection, then try again.
        {#snippet actions()}
          <Button
            size="sm"
            variant="secondary"
            label="Try again"
            onclick={() => {
              // The button is going away with the message, and the box is what it was for.
              document.getElementById(`inbox-box-${item.id}`)?.focus();
              void checkOff(item, beside);
            }}
          />
        {/snippet}
      </Alert>
    </div>
  {/if}

  <div id={LIST_ID} role="tabpanel" aria-labelledby={`inbox-tab-${filter}`} tabindex="-1">
    {#key `${filter} ${address.after}`}
      <InboxWaiting
        {filter}
        after={address.after}
        answer={waiting}
        {count}
        ended={blocked}
        {stopped}
        isTicked={(item) => ticking.has(item.id)}
        isGone={(item) => (left.get(item.id) ?? 0) >= item.version}
        onTick={(item, beside) => void checkOff(item, beside)}
        onRead={hearList}
        {keepKeyboard}
      />
    {/key}
  </div>
{/snippet}

{#snippet tab(value: InboxFilter, label: string, waits: number | undefined)}
  <Tab {value} id={`inbox-tab-${value}`} controls={LIST_ID}>
    {waits === undefined ? label : `${label} ${waits}`}
  </Tab>
{/snippet}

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

  /* What the field has to say has a line of its own below it. The line is there from the start, so
     the filters stay where they are when it is used. */
  .notes {
    display: flex;
    flex-wrap: wrap;
    gap: 0 var(--cinder-space-3);
    justify-content: space-between;
    min-block-size: calc(1.25em + 2 * var(--cinder-space-2));
    margin-block-end: calc(-1 * var(--page-gap));
    padding-block: var(--cinder-space-2);
    font-size: var(--cinder-text-sm);
    line-height: 1.25;
  }

  .notes p {
    margin: 0;
    overflow-wrap: anywhere;
  }

  .notes .counted {
    margin-inline-start: auto;
    color: var(--cinder-text-subtle);
    font-variant-numeric: tabular-nums;
  }

  [role='tabpanel']:focus {
    outline: none;
  }

  /* The line under the open filter carries the accent, and its words stay as dark as any. */
  .inbox :global(.filters [role='tab']) {
    font-variant-numeric: tabular-nums;
  }

  .inbox :global(.filters [role='tab'][aria-selected='true']) {
    color: var(--cinder-text-default);
  }

  .inbox :global(.inbox-empty) {
    flex-grow: 0;
    padding: var(--cinder-space-8) var(--cinder-space-5);
    border: 1px solid var(--cinder-border-muted);
    border-radius: 1rem;
    background: transparent;
  }

  .inbox :global(.inbox-empty .cinder-empty-state-illustration) {
    margin: 0;
  }

  .problem {
    color: var(--cinder-status-danger-text);
    font-weight: var(--cinder-font-medium);
  }
</style>
