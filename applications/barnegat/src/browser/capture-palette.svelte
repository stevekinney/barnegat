<script lang="ts">
  // The palette, saving what is typed in it. Nothing typed is lost to a failure: the words stay
  // in the field with a way to try again, and they are back the next time the palette opens.
  import { CAPTURE_TEXT_MAXIMUM_LENGTH, catalog } from '@barnegat/protocol';
  import { getCatalogHost } from '@lostgradient/backchannel-svelte';
  import type { CommandPaletteStatus } from '@lostgradient/cinder';
  import { useToast } from '@lostgradient/cinder/toast-region';
  import { getNavigation } from '@lostgradient/velveteen/navigation';
  import { onMount, tick } from 'svelte';

  import { INBOX_PATH } from '../captures/addresses.ts';
  import CommandPalette from '../components/command-palette.svelte';
  import {
    CAPTURE_CONFLICT,
    afterConflict,
    afterSaving,
    afterSending,
    captureIdOf,
    captureProblem,
    keepDraft,
    named,
    takeKeptDraft,
    type CaptureDraft,
  } from './capture-draft.ts';
  import { captureSourceHere } from './capture-source.ts';
  import { isFault } from './catalog.ts';
  import { readsChangedBy } from './live-updates.ts';
  import { getLongerCapture } from './longer-capture-context.ts';
  import { sessionChangeIn } from './session-change.ts';

  let { open = $bindable(false) }: { open?: boolean } = $props();

  const host = getCatalogHost();
  const toast = useToast();
  const { goto } = getNavigation();
  const longerCapture = getLongerCapture();
  const tabStorage = () => sessionStorage;
  /** The Inbox's own field keeps its words apart from these. */
  const slot = `${host.scope}.palette`;

  let draft: CaptureDraft = $state({ text: '', freshId: crypto.randomUUID(), sent: undefined });
  /** Words that failed to save, waiting for the palette to open again. */
  let waiting: { draft: CaptureDraft; status: CommandPaletteStatus | undefined } | undefined;
  let status: CommandPaletteStatus | undefined = $state.raw();
  let saving = false;
  /** The palette is closing to open the sheet with its words. */
  let handing = false;

  onMount(() => {
    const kept = takeKeptDraft(tabStorage, slot);
    if (kept !== undefined) waiting = { draft: kept, status: undefined };
  });

  // The palette opens empty. What an earlier try couldn't save goes back once it has.
  $effect(() => {
    if (!open) return;
    handing = false;
    status = undefined;
    void restore();
  });

  async function restore(): Promise<void> {
    await tick();
    if (waiting === undefined) return;
    ({ draft, status } = waiting);
    judged = draft.text;
    waiting = undefined;
  }

  // A message is about the words that were in the field.
  let judged = '';
  $effect(() => {
    if (draft.text !== judged && status?.kind === 'error') status = undefined;
  });

  function say(next: CommandPaletteStatus | undefined): void {
    judged = draft.text;
    status = next;
  }

  /** Carries on in the capture sheet. A save that is under way still belongs to the palette. */
  function writeLonger(): void {
    if (saving) return;
    handing = true;
    open = false;
  }

  // The sheet opens once the palette is gone, so the keyboard goes back past both when it closes.
  function handOver(): void {
    if (!handing) return;
    handing = false;
    const { text, sent } = $state.snapshot(draft);
    draft = { text: '', freshId: crypto.randomUUID(), sent: undefined };
    longerCapture.open({ text, sent });
  }

  async function add(): Promise<void> {
    if (saving || draft.text.trim() === '') return;
    const problem = captureProblem(draft.text, CAPTURE_TEXT_MAXIMUM_LENGTH);
    if (problem !== undefined) {
      say({ kind: 'error', title: problem });
      return;
    }
    const input = { id: captureIdOf(draft), text: draft.text, source: captureSourceHere() };
    draft = afterSending(draft, crypto.randomUUID());
    saving = true;
    say(undefined);
    // Most saves are over before anybody could read this.
    const slow = setTimeout(() => {
      say({ kind: 'loading', title: 'Adding to the Inbox…' });
    }, 400);
    try {
      await host.call(catalog['inbox.capture'].name, input);
      clearTimeout(slow);
      draft = afterSaving(draft);
      status = undefined;
      host.invalidate(readsChangedBy('capture'));
      toast.show(`Captured “${named(input.text)}”.`, { variant: 'success' });
      // Somebody who has closed the palette already has gone back to what they were doing.
      if (!open) return;
      open = false;
      if (location.pathname + location.search !== INBOX_PATH) await goto(INBOX_PATH);
    } catch (reason) {
      clearTimeout(slow);
      refuse(reason);
    } finally {
      saving = false;
    }
  }

  function refuse(reason: unknown): void {
    if (isFault(reason, 'Conflict')) {
      draft = afterConflict(draft);
      say({ kind: 'error', title: CAPTURE_CONFLICT });
    } else {
      const change = sessionChangeIn(reason);
      if (change === undefined) {
        say({
          kind: 'error',
          title: 'Couldn’t capture that',
          description: 'Your text is still in the box. Nothing was added.',
          action: { label: 'Try again', onSelect: () => void add() },
        });
      } else {
        const kept = keepDraft(tabStorage, slot, $state.snapshot(draft));
        say({
          kind: 'error',
          title: change === 'signed-out' ? 'Your session ended' : 'Someone else signed in',
          description: kept
            ? 'What you typed is kept on this device until you’re back.'
            : 'Copy what you typed before you go.',
          action: {
            label: change === 'signed-out' ? 'Sign in again' : 'Reload the page',
            // The session is the browser's, so the browser loads the page.
            onSelect: () => {
              location.assign(change === 'signed-out' ? '/' : location.href);
            },
          },
        });
      }
    }
    if (open) return;
    waiting = { draft: $state.snapshot(draft), status };
    toast.show(`Couldn’t capture “${named(draft.text)}”.`, {
      variant: 'danger',
      action: {
        label: 'Open it',
        onAction: () => {
          open = true;
        },
      },
    });
  }
</script>

<CommandPalette
  bind:open
  bind:query={draft.text}
  {status}
  onAdd={() => void add()}
  onWriteLonger={writeLonger}
  onExitComplete={handOver}
/>
