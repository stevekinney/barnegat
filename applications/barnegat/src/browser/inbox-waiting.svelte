<script lang="ts">
  // One filter's captures, or one page of them. The Inbox draws this again for each address.
  import { catalog, type Capture, type OperationOutput } from '@barnegat/protocol';
  import { activateResource, getCatalogHost } from '@lostgradient/backchannel-svelte';
  import { onMount, untrack } from 'svelte';

  import { inboxAddress, inboxListInput, type InboxFilter } from '../captures/addresses.ts';
  import InboxTasks from '../components/inbox-tasks.svelte';
  import LoadingRows from '../components/loading-rows.svelte';
  import PageSteps from '../components/page-steps.svelte';
  import { catalogRead, seedPageRead } from './catalog.ts';
  import { getChanges } from './changes-context.ts';
  import { getClock } from './clock-context.ts';
  import InboxClear from './inbox-clear.svelte';
  import { standingOf } from './list-read.ts';
  import ListTrouble from './list-trouble.svelte';

  const PAGE = 50;

  let {
    filter,
    after,
    answer,
    count,
    ended,
    stopped,
    isTicked,
    isGone,
    onTick,
    onRead,
    focusField,
    keepKeyboard,
  }: {
    filter: InboxFilter;
    after: string | undefined;
    /** What the server read, unless it couldn't. */
    answer: OperationOutput<'inbox.list'> | undefined;
    count: OperationOutput<'inbox.count'> | undefined;
    /** Whether the session is no longer this person's, which the page says itself. */
    ended: boolean;
    stopped: { disabled?: boolean; 'aria-describedby'?: string; title?: string };
    isTicked: (item: Capture) => boolean;
    /** Whether this one was just checked off, though the list hasn't been read again yet. */
    isGone: (item: Capture) => boolean;
    onTick: (item: Capture, beside: Capture | undefined) => void;
    /** Tells the page each time the list is read, or fails to be. */
    onRead: (failure: unknown, list: OperationOutput<'inbox.list'> | undefined) => void;
    focusField: () => void;
    keepKeyboard: () => void;
  } = $props();

  const host = getCatalogHost();
  const clock = getClock();
  const input = untrack(() => inboxListInput(filter, after));

  // The page starts with what the server read, and the frame's feed keeps it current.
  untrack(() => {
    if (answer) seedPageRead(host, catalog['inbox.list'], input, answer, getChanges().version);
  });
  const read = catalogRead(host, catalog['inbox.list'], () => input);
  const list = $derived(read.data ?? answer);
  const standing = $derived(
    standingOf({ data: list, initialError: read.initialError, refreshError: read.refreshError }),
  );
  const items = $derived(list?.items.filter((item) => !isGone(item)) ?? []);
  const more = $derived(list?.nextCursor ?? undefined);

  $effect(() => {
    const failure = read.initialError ?? read.refreshError ?? undefined;
    const current = read.data;
    untrack(() => {
      onRead(failure, current);
    });
  });
  onMount(() => () => {
    onRead(undefined, undefined);
  });

  const total = $derived(
    count && { all: count.unprocessed, drafts: count.drafts, skipped: count.skipped }[filter],
  );
  const words = $derived.by(() => {
    if (after !== undefined)
      return total === undefined ? 'Newer tasks' : `Newer tasks, ${total} in all`;
    return total === undefined ? `Oldest ${PAGE}` : `Oldest ${PAGE} of ${total}`;
  });
  const clear = $derived(
    items.length === 0 &&
      more === undefined &&
      after === undefined &&
      (filter === 'all' || count?.unprocessed === 0),
  );

  function tick(item: Capture): void {
    const at = items.findIndex(({ id }) => id === item.id);
    onTick(item, items[at + 1] ?? items[at - 1]);
  }
</script>

<div class="waiting" {@attach activateResource(read)}>
  {#if (standing === 'failed' || standing === 'stale') && !ended}
    <ListTrouble name="The Inbox" {standing} refresh={() => read.refresh()} onRead={keepKeyboard} />
  {/if}
  {#if standing === 'loading'}
    <LoadingRows label="Loading the Inbox" framed />
  {:else if list === undefined}
    <!-- The alert above says why there is nothing here. -->
  {:else if clear}
    <InboxClear lastClarifiedAt={count?.lastClarifiedAt ?? null} {clock} {stopped} {focusField} />
  {:else if items.length > 0}
    <InboxTasks {items} {clock} {isTicked} {stopped} onTick={tick} />
    <p class="hint">
      <span class="wide">Check a task to mark it done.</span>
      <span class="narrow">Tap a task’s box to mark it done.</span>
    </p>
  {:else if after !== undefined}
    <p>No more tasks here.</p>
  {:else if more === undefined}
    <p>{filter === 'drafts' ? 'No drafts in progress.' : 'Nothing has been skipped.'}</p>
  {/if}
  {#if list && (after !== undefined || more !== undefined)}
    <PageSteps
      {words}
      first={after === undefined
        ? undefined
        : { href: inboxAddress({ show: filter }), label: 'Oldest' }}
      next={more === undefined
        ? undefined
        : { href: inboxAddress({ show: filter, after: more }), label: 'Newer tasks' }}
    />
  {/if}
</div>

<style>
  .waiting {
    display: flex;
    flex-direction: column;
    gap: var(--page-gap);
  }

  p {
    margin: 0;
    color: var(--cinder-text-muted);
    font-size: var(--cinder-text-base);
  }

  .narrow {
    display: none;
  }

  @media (max-width: 760px) {
    .wide {
      display: none;
    }

    .narrow {
      display: inline;
    }
  }
</style>
