<script lang="ts">
  // The captures one address of Capture history shows. The page draws this again for each address.
  import { catalog, type Capture, type OperationOutput } from '@barnegat/protocol';
  import { activateResource, getCatalogHost } from '@lostgradient/backchannel-svelte';
  import { Button } from '@lostgradient/cinder';
  import { onMount, untrack } from 'svelte';

  import {
    INBOX_PATH,
    historyAddress,
    historyListInput,
    type HistoryAddress,
  } from '../captures/addresses.ts';
  import CaptureRecords from '../components/capture-records.svelte';
  import LoadingRows from '../components/loading-rows.svelte';
  import PageSteps from '../components/page-steps.svelte';
  import { catalogRead, seedPageRead } from './catalog.ts';
  import { getChanges } from './changes-context.ts';
  import { getClock } from './clock-context.ts';
  import { standingOf } from './list-read.ts';
  import ListTrouble from './list-trouble.svelte';

  let {
    address,
    answer,
    ended,
    stopped,
    isRestoring,
    onRestore,
    onRead,
    onShowAll,
    keepKeyboard,
  }: {
    address: HistoryAddress;
    /** What the server read, unless it couldn't. */
    answer: OperationOutput<'history.list'> | undefined;
    /** Whether the session is no longer this person's, which the page says itself. */
    ended: boolean;
    stopped: { disabled?: boolean; 'aria-describedby'?: string; title?: string };
    isRestoring: (item: Capture) => boolean;
    onRestore: (item: Capture) => void;
    /**
     * Tells the page each time the list is read, or fails to be, and whether nothing at all has left
     * the Inbox. Only an address that asks for everything can say so.
     */
    onRead: (failure: unknown, nothingYet: boolean | undefined) => void;
    /** Clears the search and the filter. */
    onShowAll: () => void;
    keepKeyboard: () => void;
  } = $props();

  const host = getCatalogHost();
  const clock = getClock();
  // This is one address's list for as long as it is drawn.
  const { show, search, after } = untrack(() => address);
  const input = historyListInput({ show, search, after });

  untrack(() => {
    if (answer) seedPageRead(host, catalog['history.list'], input, answer, getChanges().version);
  });
  const read = catalogRead(host, catalog['history.list'], () => input);
  const list = $derived(read.data ?? answer);
  const standing = $derived(
    standingOf({ data: list, initialError: read.initialError, refreshError: read.refreshError }),
  );
  const next = $derived(list?.nextCursor ?? undefined);
  const narrowed = show !== 'all' || search.trim() !== '';
  const everything = !narrowed && after === undefined;

  $effect(() => {
    const failure = read.initialError ?? read.refreshError ?? undefined;
    const current = read.data;
    untrack(() => {
      onRead(failure, current && everything && current.items.length === 0);
    });
  });
  onMount(() => () => {
    onRead(undefined, undefined);
  });
</script>

<div class="history" {@attach activateResource(read)}>
  {#if (standing === 'failed' || standing === 'stale') && !ended}
    <ListTrouble
      name="Capture history"
      {standing}
      refresh={() => read.refresh()}
      onRead={keepKeyboard}
    />
  {/if}
  {#if standing === 'loading'}
    <LoadingRows label="Loading capture history" />
  {:else if list && list.items.length > 0}
    <CaptureRecords items={list.items} {search} {clock} {isRestoring} {onRestore} {stopped} />
  {:else if list}
    <div class="nothing" role="status">
      {#if after !== undefined}
        <p>No older captures here.</p>
      {:else if narrowed}
        <p>No captures match this view.</p>
        <Button size="sm" variant="secondary" label="Show all captures" onclick={onShowAll} />
      {:else}
        <p>Nothing has been checked off, clarified or discarded yet.</p>
        <Button size="sm" variant="secondary" href={INBOX_PATH} label="Go to your Inbox" />
      {/if}
    </div>
  {/if}
  {#if list && (after !== undefined || next !== undefined)}
    <PageSteps
      before={list.before}
      shown={list.items.length}
      total={list.matching}
      previous={list.previousCursor}
      next={list.nextCursor}
      hrefOf={(place) => historyAddress({ show, search, after: place })}
      previousLabel="Newer"
      nextLabel="Older"
    />
  {/if}
</div>

<style>
  .history {
    display: flex;
    flex-direction: column;
    gap: var(--page-gap);
  }

  .nothing {
    display: flex;
    flex-wrap: wrap;
    gap: var(--cinder-space-3);
    align-items: center;
    padding-block: 14px;
    border-block-start: 1px solid var(--cinder-border-muted);
  }

  p {
    margin: 0;
    color: var(--cinder-text-muted);
    font-size: var(--cinder-text-base);
  }
</style>
