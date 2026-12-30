<script lang="ts">
  // The capture sheet, saving what is written in it. Closing it keeps the words, and so does
  // anything that goes wrong: they are back the next time it opens.
  import { catalog } from '@barnegat/protocol';
  import { getCatalogHost } from '@lostgradient/backchannel-svelte';
  import { useToast } from '@lostgradient/cinder/toast-region';
  import { getNavigation } from '@lostgradient/velveteen/navigation';
  import { onMount, untrack } from 'svelte';

  import { INBOX_PATH } from '../captures/addresses.ts';
  import CaptureSheet, {
    type SaveKind,
    type SheetTrouble,
  } from '../components/capture-sheet.svelte';
  import { CAPTURE_CONFLICT, named } from './capture-draft.ts';
  import { captureSourceHere } from './capture-source.ts';
  import { isFault } from './catalog.ts';
  import { readsChangedBy } from './live-updates.ts';
  import {
    EMPTY_DRAFT,
    afterConflict,
    afterFailing,
    afterSaving,
    afterSending,
    attemptAt,
    holdsWords,
    keepLongerDraft,
    takeKeptLongerDraft,
    withHandedWords,
    wordProblems,
    type CaptureWords,
    type HandedWords,
    type LongerDraft,
    type WordProblems,
  } from './longer-capture-draft.ts';
  import { sessionChangeIn } from './session-change.ts';

  let { open = $bindable(false) }: { open?: boolean } = $props();

  const host = getCatalogHost();
  const toast = useToast();
  const { goto } = getNavigation();
  const tabStorage = () => sessionStorage;
  /** The Inbox's own field and the palette keep their words apart from these. */
  const slot = `${host.scope}.sheet`;

  let sheet: CaptureSheet | undefined = $state();
  let draft: LongerDraft = $state.raw(EMPTY_DRAFT);
  let round = $state(0);
  let saving = $state(false);
  let problems: WordProblems = $state.raw({});
  /** Why the last save failed. It is about those words, so other words clear it. */
  let failure: SheetTrouble | undefined = $state.raw();
  /** Nothing can be saved until the session is this person's again, whatever the words are. */
  let ended: ReturnType<typeof sessionChangeIn> = $state();
  let kept = $state(false);
  let added = $state(false);

  const trouble: SheetTrouble | undefined = $derived(
    ended === undefined
      ? failure
      : {
          title: ended === 'signed-out' ? 'Your session ended' : 'Someone else signed in',
          description: kept
            ? 'What you wrote is kept on this device until you’re back.'
            : 'Copy what you wrote before you go.',
          action: {
            label: ended === 'signed-out' ? 'Sign in again' : 'Reload the page',
            // The session is the browser's, so the browser loads the page.
            onSelect: () => {
              location.assign(ended === 'signed-out' ? '/' : location.href);
            },
          },
        },
  );

  onMount(() => {
    draft = takeKeptLongerDraft(tabStorage, slot) ?? draft;
  });

  // Once the session is gone, what is written waits for this person to be back. If the sheet finds
  // them back first it still has the words, so there is nothing to hand back later.
  $effect(() => {
    if (ended !== undefined) kept = keepLongerDraft(tabStorage, slot, draft);
    else if (untrack(() => kept)) {
      takeKeptLongerDraft(tabStorage, slot);
      kept = false;
    }
  });

  /** Opens the sheet, with these words after any it was keeping. */
  export function show(handed?: HandedWords): void {
    const before = draft;
    if (handed !== undefined) draft = withHandedWords(draft, handed);
    // What was wrong was about the words before.
    if (draft !== before) forgetTrouble();
    round += 1;
    added = false;
    open = true;
  }

  function forgetTrouble(): void {
    problems = {};
    failure = undefined;
  }

  function hear({ text, note }: CaptureWords): void {
    if (text === draft.text && note === draft.note) return;
    draft = { ...draft, text, note };
    forgetTrouble();
  }

  /** Saves the words, whole or as the lines they hold now. */
  async function save(kind: SaveKind, lines: readonly string[] | undefined): Promise<void> {
    if (saving) return;
    problems = wordProblems(draft);
    added = false;
    failure = undefined;
    if (problems.text !== undefined || problems.note !== undefined) return;
    const { text, note } = draft;
    const attempt = attemptAt(draft, lines?.length ?? 1, () => crypto.randomUUID());
    draft = afterSending(draft, attempt);
    const rest = { source: captureSourceHere(), ...(note === '' ? {} : { note }) };
    saving = true;
    try {
      if (lines === undefined) {
        await host.call(catalog['inbox.capture'].name, { id: attempt.ids[0], text, ...rest });
      } else {
        const captures = lines.map((line, index) => ({ id: attempt.ids[index], text: line }));
        await host.call(catalog['inbox.split'].name, { captures, ...rest });
      }
    } catch (reason) {
      if (settle(afterFailing)) round += 1;
      refuse(reason, kind, text);
      saving = false;
      return;
    }
    ended = undefined;
    const changed = settle(afterSaving);
    host.invalidate(readsChangedBy('capture'));
    try {
      await finish(
        kind,
        changed,
        lines === undefined
          ? `Captured “${named(text)}”.`
          : `Added ${String(lines.length)} captures to the Inbox.`,
      );
    } finally {
      saving = false;
    }
  }

  /**
   * Moves the draft on now that a save has ended, with whatever has been typed up to now, and says
   * whether the fields have to start again from it.
   */
  function settle(next: (draft: LongerDraft) => LongerDraft): boolean {
    sheet?.read();
    const { text, note } = draft;
    draft = next(draft);
    return draft.text !== text || draft.note !== note;
  }

  async function finish(kind: SaveKind, changed: boolean, said: string): Promise<void> {
    if (open && (kind === 'another' || holdsWords(draft))) {
      added = true;
      if (changed) round += 1;
      return;
    }
    toast.show(said, { variant: 'success' });
    // Somebody who has closed the sheet already has gone back to what they were doing.
    if (!open) return;
    open = false;
    if (location.pathname + location.search !== INBOX_PATH) await goto(INBOX_PATH);
  }

  function refuse(reason: unknown, kind: SaveKind, text: string): void {
    ended = sessionChangeIn(reason);
    if (ended === undefined) {
      const conflict = isFault(reason, 'Conflict');
      if (conflict) draft = afterConflict(draft);
      failure = {
        title: 'Couldn’t save this capture',
        description: conflict ? CAPTURE_CONFLICT : 'Your text is still here. Nothing was added.',
        // It saves what the sheet holds when it is pressed, which can be other words by then.
        action: { label: 'Try again', onSelect: () => sheet?.save(kind) },
      };
    }
    if (open) return;
    toast.show(`Couldn’t capture “${named(text)}”.`, {
      variant: 'danger',
      action: { label: 'Open it', onAction: () => show() },
    });
  }
</script>

<CaptureSheet
  bind:this={sheet}
  bind:open
  words={draft}
  {round}
  {problems}
  {saving}
  {trouble}
  {added}
  onWords={hear}
  onSave={(kind, lines) => void save(kind, lines)}
/>
