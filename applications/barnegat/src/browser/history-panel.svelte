<script lang="ts">
  // Capture history: everything that has left the Inbox, by how it left and by its words. The
  // filter, the search and the place are in the address, so Back and a shared link both work.
  import { captureLine } from '@barnegat/domain';
  import {
    HISTORY_FILTERS,
    SEARCH_MAXIMUM_LENGTH,
    type Capture,
    type OperationOutput,
  } from '@barnegat/protocol';
  import { getCatalogHost } from '@lostgradient/backchannel-svelte';
  import {
    Alert,
    Button,
    Link,
    PageHeader,
    SearchField,
    Segment,
    SegmentedControl,
  } from '@lostgradient/cinder';
  import { useToast } from '@lostgradient/cinder/toast-region';
  import { getNavigation } from '@lostgradient/velveteen/navigation';
  import { onDestroy, tick, untrack } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';

  import {
    HISTORY_PATH,
    INBOX_PATH,
    historyAddress,
    type HistoryAddress,
    type HistoryFilter,
  } from '../captures/addresses.ts';
  import { changeCapture } from './capture-change.ts';
  import HistoryList from './history-list.svelte';
  import { intoView } from './into-view.ts';
  import SessionAlert from './session-alert.svelte';
  import { SESSION_ALERT_ID, sessionChangeIn } from './session-change.ts';

  let {
    address,
    history,
  }: {
    address: HistoryAddress;
    /** What the server read for the address, unless it couldn't. */
    history: OperationOutput<'history.list'> | undefined;
  } = $props();

  const LIST_ID = 'history-list';
  const SEARCH_ID = 'history-search';

  const LABELS: Readonly<Record<HistoryFilter, string>> = {
    all: 'All',
    clarified: 'Clarified',
    done: 'Checked off',
    discarded: 'Discarded',
  };

  const host = getCatalogHost();
  const toast = useToast();
  const { goto } = getNavigation();

  // What is typed runs ahead of the address, which follows once the typing pauses. An address that
  // changed any other way, such as with Back, is what the field shows next.
  let typed = $state(untrack(() => address.search));
  let asked = untrack(() => address.search);
  $effect(() => {
    if (address.search === asked) return;
    asked = address.search;
    typed = address.search;
  });

  /** Long enough to type the next letter, and short enough not to feel like waiting. */
  const PAUSE = 250;
  let pause: ReturnType<typeof setTimeout> | undefined;
  onDestroy(() => {
    clearTimeout(pause);
  });

  async function show(
    next: Pick<HistoryAddress, 'show' | 'search'>,
    replace: boolean,
  ): Promise<void> {
    clearTimeout(pause);
    asked = next.search;
    if (next.show === address.show && next.search === address.search && !address.after) return;
    await goto(historyAddress(next), { replace, noScroll: true, keepFocus: true });
  }

  function searchSoon(): void {
    clearTimeout(pause);
    pause = setTimeout(searchNow, PAUSE);
  }

  /** A search is one step of the browser's Back, however many letters it took. */
  function searchNow(): void {
    void show({ show: address.show, search: typed }, address.search !== '');
  }

  async function showAll(): Promise<void> {
    typed = '';
    document.getElementById(SEARCH_ID)?.focus();
    await show({ show: 'all', search: '' }, false);
    // The search goes when there turns out to be nothing at all, and the keyboard was in it.
    await tick();
    keepKeyboard();
  }

  // A page of the list that a link in the list opened takes the keyboard, since the link is gone.
  let opened = untrack(() => address.after);
  $effect(() => {
    if (address.after === opened) return;
    opened = address.after;
    if (document.activeElement === document.body) document.getElementById(LIST_ID)?.focus();
  });

  // With nothing out of the Inbox yet there is nothing to filter or search. The list says so of its
  // own address, because one address's empty answer is no answer for the next.
  let listSaysNothing: boolean | undefined = $state();
  const serverSaysNothing = $derived(
    address.show === 'all' &&
      address.search.trim() === '' &&
      address.after === undefined &&
      history?.items.length === 0,
  );
  const nothingYet = $derived(typed === '' && (listSaysNothing ?? serverSaysNothing));

  let listFailure: unknown = $state.raw();
  let failure: unknown = $state.raw();
  const sessionChange = $derived(sessionChangeIn(failure) ?? sessionChangeIn(listFailure));
  const blocked = $derived(sessionChange !== undefined);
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

  function hearList(why: unknown, nothing: boolean | undefined): void {
    listFailure = why;
    listSaysNothing = nothing;
    // A list read after a change was refused shows the session is this person's again.
    if (why === undefined && sessionChangeIn(failure) !== undefined) failure = undefined;
  }

  const restoring = new SvelteSet<string>();
  /** What couldn't be restored, for another try at exactly the same thing. */
  let unrestored: Capture | undefined = $state.raw();
  const lineOf = (item: Capture): string => captureLine(item.text, 60);

  async function restore(item: Capture): Promise<void> {
    if (blocked || restoring.has(item.id)) return;
    restoring.add(item.id);
    unrestored = undefined;
    const outcome = await changeCapture(host, 'inbox.restore', item);
    restoring.delete(item.id);
    if (outcome.kind === 'changed') {
      toast.show(`“${lineOf(item)}” is back in the Inbox.`, { variant: 'success' });
      await goto(INBOX_PATH);
    } else if (outcome.kind === 'refused') {
      failure = outcome.reason;
    } else if (outcome.kind === 'overtaken') {
      toast.show(`“${lineOf(item)}” was changed somewhere else, so it was left as it is.`, {
        variant: 'warning',
      });
    } else {
      unrestored = item;
    }
  }

  function keepKeyboard(): void {
    if (document.activeElement === document.body) document.getElementById(LIST_ID)?.focus();
  }
</script>

<div class="page-top">
  <Link href={INBOX_PATH} touchTarget>Inbox</Link>
  <PageHeader title="Capture history" />
  <p>
    Every capture you clarified or discarded, with what it became. Discarded captures can be
    restored.
  </p>
</div>

{#if sessionChange}
  <SessionAlert change={sessionChange} address={historyAddress(address)} />
{/if}

<div class="records">
  {#if !nothingYet}
    <!-- Without the page's script the form asks for the same address. -->
    <form
      method="get"
      action={HISTORY_PATH}
      role="search"
      aria-label="Capture history"
      onsubmit={(event) => {
        event.preventDefault();
        searchNow();
      }}
    >
      <SegmentedControl
        id="history-filter"
        name="show"
        label="Show"
        labelVisible={false}
        value={address.show}
        onValueChange={(value) => {
          const filter = HISTORY_FILTERS.find((candidate) => candidate === value);
          if (filter !== undefined) void show({ show: filter, search: typed }, false);
        }}
        class="history-filter"
      >
        {#each HISTORY_FILTERS as filter (filter)}
          <Segment value={filter}>{LABELS[filter]}</Segment>
        {/each}
      </SegmentedControl>
      <SearchField
        id={SEARCH_ID}
        name="search"
        aria-label="Search captures"
        placeholder="Search captures"
        autocomplete="off"
        size="lg"
        maxlength={SEARCH_MAXIMUM_LENGTH}
        bind:value={typed}
        onValueChange={searchSoon}
        onClear={searchNow}
        class="history-search"
      />
    </form>
  {/if}

  {#if unrestored && !blocked}
    {const item = $derived(unrestored)}
    <div {@attach intoView}>
      <Alert variant="danger" heading={`Couldn’t restore “${lineOf(item)}”`}>
        Check your connection, then try again.
        {#snippet actions()}
          <Button
            size="sm"
            variant="secondary"
            label="Try again"
            onclick={() => void restore(item)}
          />
        {/snippet}
      </Alert>
    </div>
  {/if}

  <div id={LIST_ID} tabindex="-1">
    {#key historyAddress(address)}
      <HistoryList
        {address}
        answer={history}
        ended={blocked}
        {stopped}
        isRestoring={(item) => restoring.has(item.id)}
        onRestore={(item) => void restore(item)}
        onRead={hearList}
        onShowAll={() => void showAll()}
        {keepKeyboard}
      />
    {/key}
  </div>
</div>

<style>
  .page-top {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .page-top > :global(.cinder-link) {
    align-self: flex-start;
  }

  p {
    margin: 0;
    color: var(--cinder-text-subtle);
    font-size: var(--cinder-text-sm);
    text-wrap: pretty;
  }

  .records {
    display: flex;
    flex-direction: column;
    gap: var(--cinder-space-4);
    max-inline-size: 960px;
  }

  form {
    display: flex;
    flex-wrap: wrap;
    gap: var(--cinder-space-3);
    align-items: center;
  }

  form > :global(.history-search) {
    /* The page's own size, a step larger than Cinder's field. A phone's stays larger still. */
    --cinder-input-font-size: var(--cinder-text-base);

    /* The 260px the design gives the words, and its field's own padding and edges. */
    flex: 1 1 286px;
  }

  #history-list:focus {
    outline: none;
  }
</style>
