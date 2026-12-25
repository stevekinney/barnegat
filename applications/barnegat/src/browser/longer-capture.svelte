<script lang="ts">
  // The capture sheet, saving what is written in it. Closing it keeps the words, and so does
  // anything that goes wrong: they are back the next time it opens.
  import { catalog } from '@barnegat/protocol';
  import { getCatalogHost } from '@lostgradient/backchannel-svelte';
  import { useToast } from '@lostgradient/cinder/toast-region';
  import { getNavigation } from '@lostgradient/velveteen/navigation';
  import { onMount, untrack } from 'svelte';

  import { INBOX_PATH } from '../captures/addresses.ts';
  import CaptureSheet, { type SheetTrouble } from '../components/capture-sheet.svelte';
  import { CAPTURE_CONFLICT, named } from './capture-draft.ts';
  import { captureSourceHere } from './capture-source.ts';
  import { isFault } from './catalog.ts';
  import { readsChangedBy } from './live-updates.ts';
  import {
    EMPTY_DRAFT,
    afterConflict,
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
    if (handed !== undefined) draft = withHandedWords(draft, handed);
    round += 1;
    added = false;
    open = true;
  }

  function hear({ text, note }: CaptureWords): void {
    if (text === draft.text && note === draft.note) return;
    draft = { ...draft, text, note };
    // What was wrong was about the words before.
    problems = {};
    failure = undefined;
  }

  /** What happens after a save: go and see it in the Inbox, or write the next one. */
  type Next = 'inbox' | 'another';

  async function save(next: Next, lines?: readonly string[]): Promise<void> {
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
      ended = undefined;
      draft = afterSaving(draft);
      host.invalidate(readsChangedBy('capture'));
      await finish(
        next,
        lines === undefined
          ? `Captured “${named(text)}”.`
          : `Added ${String(lines.length)} captures to the Inbox.`,
      );
    } catch (reason) {
      refuse(reason, () => void save(next, lines));
    } finally {
      saving = false;
    }
  }

  async function finish(next: Next, said: string): Promise<void> {
    const left = holdsWords(draft);
    if (open && (next === 'another' || left)) {
      added = true;
      if (!left) round += 1;
      return;
    }
    toast.show(said, { variant: 'success' });
    // Somebody who has closed the sheet already has gone back to what they were doing.
    if (!open) return;
    open = false;
    if (location.pathname + location.search !== INBOX_PATH) await goto(INBOX_PATH);
  }

  function refuse(reason: unknown, again: () => void): void {
    ended = sessionChangeIn(reason);
    if (ended === undefined) {
      const conflict = isFault(reason, 'Conflict');
      if (conflict) draft = afterConflict(draft);
      failure = {
        title: 'Couldn’t save this capture',
        description: conflict ? CAPTURE_CONFLICT : 'Your text is still here. Nothing was added.',
        action: { label: 'Try again', onSelect: again },
      };
    }
    if (open) return;
    toast.show(`Couldn’t capture “${named(draft.text)}”.`, {
      variant: 'danger',
      action: { label: 'Open it', onAction: () => show() },
    });
  }
</script>

<CaptureSheet
  bind:open
  words={draft}
  {round}
  {problems}
  {saving}
  {trouble}
  {added}
  onWords={hear}
  onAdd={() => void save('inbox')}
  onAddAnother={() => void save('another')}
  onSplit={(lines) => void save('inbox', lines)}
/>
