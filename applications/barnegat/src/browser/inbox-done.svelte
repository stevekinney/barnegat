<script lang="ts">
  // What was checked off or clarified, a page at a time. The Inbox draws this again for each address.
  import { catalog, type OperationOutput } from '@barnegat/protocol';
  import { activateResource, getCatalogHost } from '@lostgradient/backchannel-svelte';
  import { Button, EmptyState } from '@lostgradient/cinder';
  import { onMount, untrack } from 'svelte';

  import { doneListInput, inboxAddress } from '../captures/addresses.ts';
  import ApplicationIcon from '../components/application-icon.svelte';
  import CompletedTasks from '../components/completed-tasks.svelte';
  import LoadingRows from '../components/loading-rows.svelte';
  import PageSteps from '../components/page-steps.svelte';
  import { catalogRead, seedPageRead } from './catalog.ts';
  import { getChanges } from './changes-context.ts';
  import { getClock } from './clock-context.ts';
  import { standingOf } from './list-read.ts';
  import ListTrouble from './list-trouble.svelte';

  const PAGE = 50;

  let {
    after,
    answer,
    ended,
    onRead,
    keepKeyboard,
  }: {
    after: string | undefined;
    /** What the server read, unless it couldn't. */
    answer: OperationOutput<'done.list'> | undefined;
    /** Whether the session is no longer this person's, which the page says itself. */
    ended: boolean;
    /** Tells the page each time the list is read, or fails to be. */
    onRead: (failure: unknown) => void;
    keepKeyboard: () => void;
  } = $props();

  const host = getCatalogHost();
  const clock = getClock();
  const input = untrack(() => doneListInput(after));

  untrack(() => {
    if (answer) seedPageRead(host, catalog['done.list'], input, answer, getChanges().version);
  });
  const read = catalogRead(host, catalog['done.list'], () => input);
  const list = $derived(read.data ?? answer);
  const standing = $derived(
    standingOf({ data: list, initialError: read.initialError, refreshError: read.refreshError }),
  );
  const next = $derived(list?.nextCursor ?? undefined);

  $effect(() => {
    const failure = read.initialError ?? read.refreshError ?? undefined;
    void read.data;
    untrack(() => {
      onRead(failure);
    });
  });
  onMount(() => () => {
    onRead(undefined);
  });
</script>

<div class="done" {@attach activateResource(read)}>
  {#if (standing === 'failed' || standing === 'stale') && !ended}
    <ListTrouble name="Done" {standing} refresh={() => read.refresh()} onRead={keepKeyboard} />
  {/if}
  {#if standing === 'loading'}
    <LoadingRows label="Loading what’s done" framed />
  {:else if list && list.total === 0}
    <EmptyState
      class="inbox-empty"
      title="Nothing done yet"
      description="Nothing checked off yet."
      headingLevel={2}
    >
      {#snippet illustration()}<ApplicationIcon name="done" size={28} />{/snippet}
      {#snippet action()}
        <Button variant="primary" href={inboxAddress()} label="Go to your Inbox" />
      {/snippet}
    </EmptyState>
  {:else if list}
    {#if list.items.length > 0}
      <CompletedTasks items={list.items} {clock} />
      <p>Completed tasks stay here.</p>
    {:else}
      <p>No older tasks here.</p>
    {/if}
    {#if after !== undefined || next !== undefined}
      <PageSteps
        words={after === undefined
          ? `Newest ${PAGE} of ${list.total}`
          : `Older tasks, ${list.total} in all`}
        first={after === undefined
          ? undefined
          : { href: inboxAddress({ show: 'done' }), label: 'Newest' }}
        next={next === undefined
          ? undefined
          : { href: inboxAddress({ show: 'done', after: next }), label: 'Older' }}
      />
    {/if}
  {/if}
</div>

<style>
  .done {
    display: flex;
    flex-direction: column;
    gap: var(--page-gap);
  }

  p {
    margin: 0;
    color: var(--cinder-text-muted);
    font-size: var(--cinder-text-base);
  }
</style>
