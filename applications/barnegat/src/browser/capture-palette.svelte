<script lang="ts">
  // The palette, saving what is typed in it. Nothing typed is lost to a failure: the words stay
  // in the field with a way to try again, and they are back the next time the palette opens.
  import { CAPTURE_TEXT_MAXIMUM_LENGTH, catalog } from '@barnegat/protocol';
  import { getCatalogHost } from '@lostgradient/backchannel-svelte';
  import type { CommandPaletteStatus } from '@lostgradient/cinder';
  import { useToast } from '@lostgradient/cinder/toast-region';
  import { getNavigation } from '@lostgradient/velveteen/navigation';
  import { onMount, tick, untrack } from 'svelte';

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

  interface Unsaved {
    readonly draft: CaptureDraft;
    readonly status: CommandPaletteStatus | undefined;
  }

  const emptyDraft = (): CaptureDraft => ({
    text: '',
    freshId: crypto.randomUUID(),
    sent: undefined,
  });

  let draft: CaptureDraft = $state(emptyDraft());
  /** Words that weren't saved, waiting for the palette to open again. Each has the field in turn. */
  const waiting: Unsaved[] = [];
  let status: CommandPaletteStatus | undefined = $state.raw();
  /** The save of the words in the field. Once other words can be there, a save is on its own. */
  let saving: symbol | undefined;
  /** The words in the field were to be added, and may not have been. */
  let tried = false;
  /** The palette is closing to open the sheet with its words. */
  let handing = false;

  onMount(() => {
    const kept = takeKeptDraft(tabStorage, slot);
    if (kept !== undefined) waiting.push({ draft: kept, status: undefined });
  });

  // The palette opens empty. What an earlier try couldn't save goes back once it has.
  $effect(() => {
    if (open) untrack(start);
    else untrack(leave);
  });

  function start(): void {
    // Opened again before the sheet could take its words, so they stay here.
    if (handing) waiting.unshift({ draft: $state.snapshot(draft), status: undefined });
    handing = false;
    saving = undefined;
    status = undefined;
    tried = false;
    draft = emptyDraft();
    void restore();
  }

  async function restore(): Promise<void> {
    await tick();
    if (draft.text !== '') return;
    const next = waiting.shift();
    if (next === undefined) return;
    ({ draft, status } = next);
    judged = draft.text;
    tried = true;
  }

  /** Keeps words that were tried and not saved. Words nobody asked to add go with the palette. */
  function leave(): void {
    if (handing || saving !== undefined || !tried) return;
    if (draft.text.trim() !== '') waiting.push({ draft: $state.snapshot(draft), status });
    draft = emptyDraft();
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
    if (saving !== undefined) return;
    handing = true;
    open = false;
  }

  // The sheet opens once the palette is gone, so the keyboard goes back past both when it closes.
  function handOver(): void {
    if (!handing) return;
    handing = false;
    const { text, sent } = $state.snapshot(draft);
    draft = emptyDraft();
    longerCapture.open({ text, sent });
  }

  async function add(): Promise<void> {
    if (saving !== undefined || draft.text.trim() === '') return;
    const problem = captureProblem(draft.text, CAPTURE_TEXT_MAXIMUM_LENGTH);
    if (problem !== undefined) {
      say({ kind: 'error', title: problem });
      return;
    }
    const input = { id: captureIdOf(draft), text: draft.text, source: captureSourceHere() };
    draft = afterSending(draft, crypto.randomUUID());
    const sent = $state.snapshot(draft);
    const mine = Symbol('save');
    saving = mine;
    tried = true;
    const isInField = (): boolean => saving === mine;
    say(undefined);
    // Most saves are over before anybody could read this.
    const slow = setTimeout(() => {
      if (isInField()) say({ kind: 'loading', title: 'Adding to the Inbox…' });
    }, 400);
    try {
      await host.call(catalog['inbox.capture'].name, input);
    } catch (reason) {
      clearTimeout(slow);
      const inField = isInField();
      const unsaved = refused(reason, inField ? $state.snapshot(draft) : sent);
      if (inField) {
        saving = undefined;
        if (open) {
          draft = unsaved.draft;
          say(unsaved.status);
          return;
        }
      }
      waiting.push(unsaved);
      toast.show(`Couldn’t capture “${named(input.text)}”.`, {
        variant: 'danger',
        action: { label: 'Open it', onAction: openWaiting },
      });
      return;
    }
    clearTimeout(slow);
    host.invalidate(readsChangedBy('capture'));
    toast.show(`Captured “${named(input.text)}”.`, { variant: 'success' });
    if (!isInField()) return;
    saving = undefined;
    status = undefined;
    tried = false;
    draft = afterSaving(draft);
    // Somebody who has closed the palette already has gone back to what they were doing, and
    // somebody who has typed more isn't done.
    if (!open || draft.text.trim() !== '') return;
    open = false;
    if (location.pathname + location.search !== INBOX_PATH) await goto(INBOX_PATH);
  }

  function openWaiting(): void {
    if (open) void restore();
    else open = true;
  }

  /** The words a save was refused for, with what to say about it. */
  function refused(reason: unknown, words: CaptureDraft): Unsaved {
    if (isFault(reason, 'Conflict')) {
      return { draft: afterConflict(words), status: { kind: 'error', title: CAPTURE_CONFLICT } };
    }
    const change = sessionChangeIn(reason);
    if (change === undefined) {
      return {
        draft: words,
        status: {
          kind: 'error',
          title: 'Couldn’t capture that',
          description: 'Your text is still in the box. Nothing was added.',
          action: { label: 'Try again', onSelect: () => void add() },
        },
      };
    }
    return {
      draft: words,
      status: {
        kind: 'error',
        title: change === 'signed-out' ? 'Your session ended' : 'Someone else signed in',
        description: keepAll(words)
          ? 'What you typed is kept on this device until you’re back.'
          : 'Copy what you typed before you go.',
        action: {
          label: change === 'signed-out' ? 'Sign in again' : 'Reload the page',
          // The session is the browser's, so the browser loads the page.
          onSelect: () => {
            location.assign(change === 'signed-out' ? '/' : location.href);
          },
        },
      },
    };
  }

  /** Keeps these words on the device, after any others that are waiting. */
  function keepAll(words: CaptureDraft): boolean {
    const text = [...waiting.map((unsaved) => unsaved.draft.text), words.text].join(' ');
    return keepDraft(tabStorage, slot, waiting.length === 0 ? words : { ...words, text });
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
