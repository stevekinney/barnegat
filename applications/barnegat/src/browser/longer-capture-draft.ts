// What the capture sheet is holding: the words, their note, and the ids they were last sent with.
// Ids belong to the words and the note together. Sending the same ones again names the same
// captures, so they are saved once, and anything different always gets ids of its own.
import { isBlankCapture } from '@barnegat/domain';
import { CAPTURE_NOTE_MAXIMUM_LENGTH, CAPTURE_TEXT_MAXIMUM_LENGTH } from '@barnegat/protocol';
import { z } from 'zod';

import { captureProblem, keep, takeKept, type DraftStorage } from './capture-draft.ts';

export interface CaptureWords {
  readonly text: string;
  readonly note: string;
}

/** One try at saving. One id saves the words whole, and more save each line under its own. */
export interface CaptureAttempt extends CaptureWords {
  readonly ids: readonly string[];
}

export interface LongerDraft extends CaptureWords {
  /** The last try at the words in the fields, until it is saved or its ids are refused. */
  readonly sent: CaptureAttempt | undefined;
  /** The try on its way now. */
  readonly saving?: CaptureAttempt | undefined;
  /**
   * What is being saved and is no longer in the fields, because the palette handed over other words
   * since. It goes once it is saved, and comes back before them if it isn't.
   */
  readonly ahead?: CaptureWords | undefined;
}

export const EMPTY_DRAFT: LongerDraft = { text: '', note: '', sent: undefined };

const sameWords = (one: CaptureWords, other: CaptureWords): boolean =>
  one.text === other.text && one.note === other.note;

/** Whether closing or replacing these would lose something somebody wrote. */
export const holdsWords = ({ text, note }: CaptureWords): boolean =>
  !isBlankCapture(text) || !isBlankCapture(note);

/** The try that saves the draft as `count` captures: the last one again when nothing changed. */
export function attemptAt(draft: LongerDraft, count: number, newId: () => string): CaptureAttempt {
  const { text, note, sent } = draft;
  if (sent !== undefined && sameWords(sent, draft) && sent.ids.length === count) return sent;
  return { text, note, ids: Array.from({ length: count }, newId) };
}

export const afterSending = (draft: LongerDraft, attempt: CaptureAttempt): LongerDraft => ({
  text: draft.text,
  note: draft.note,
  sent: attempt,
  saving: attempt,
});

/** One text after another, as paragraphs of their own. */
const following = (first: string, next: string): string =>
  [first, next].filter((text) => !isBlankCapture(text)).join('\n\n');

/**
 * What is left to save of `now` once `saved` is. Lines written under the saved ones are captures of
 * their own, so only they are left. A line that was changed is another version of its capture, and
 * half of it would say nothing, so then everything is left.
 */
function leftAfter(saved: CaptureWords, now: CaptureWords): CaptureWords {
  if (sameWords(saved, now)) return EMPTY_DRAFT;
  // The palette's words are kept as typed, and the editor drops the spaces round them.
  const [before, text] = [saved.text.trim(), now.text.trimStart()];
  if (!text.startsWith(`${before}\n`)) return now;
  return {
    text: text.slice(before.length).replace(/^\n+/, ''),
    note: now.note === saved.note ? '' : now.note,
  };
}

/** The draft once the try on its way is saved. What was written since then is still to be saved. */
export function afterSaving({ text, note, sent, saving, ahead }: LongerDraft): LongerDraft {
  if (ahead !== undefined || saving === undefined) return { text, note, sent };
  const left = leftAfter(saving, { text, note });
  return { text: left.text, note: left.note, sent: undefined };
}

/** The draft once the try on its way failed: everything is in the fields, in the order written. */
export function afterFailing(draft: LongerDraft): LongerDraft {
  // The try may have been saved with only its answer lost, so the same words keep its ids.
  return { ...allWords(draft), sent: draft.saving ?? draft.sent };
}

/** Everything somebody wrote that isn't saved yet. */
export const allWords = ({ text, note, ahead }: LongerDraft): CaptureWords => ({
  text: ahead === undefined ? text : following(ahead.text, text),
  note: ahead === undefined ? note : following(ahead.note, note),
});

/** The draft once an id turned out to belong to other words, so the next try gets new ones. */
export const afterConflict = (draft: LongerDraft): LongerDraft => ({ ...draft, sent: undefined });

/** The words typed in the palette, and how it last tried to save them. */
export interface HandedWords {
  readonly text: string;
  readonly sent?: { readonly id: string; readonly text: string } | undefined;
}

/** The draft with the palette's words in it. Words the sheet was already keeping come first. */
export function withHandedWords(draft: LongerDraft, handed: HandedWords): LongerDraft {
  if (isBlankCapture(handed.text)) return draft;
  const { saving } = draft;
  if (saving !== undefined && draft.ahead === undefined) {
    const left = leftAfter(saving, draft);
    if (left !== draft) {
      // A note that was changed since is with what is left, and the one before it is out of date.
      const ahead = { text: saving.text, note: saving.note === draft.note ? saving.note : '' };
      return { ...joined({ ...left, sent: undefined }, handed), saving, ahead };
    }
  }
  return { ...draft, ...joined(draft, handed) };
}

function joined(kept: LongerDraft, { text, sent }: HandedWords): LongerDraft {
  const { note } = kept;
  if (!isBlankCapture(kept.text)) {
    return { text: following(kept.text, text), note, sent: kept.sent };
  }
  // The palette sends no note, so only words without one can be the same capture.
  const tried = sent?.text === text && note === '' ? { text, note, ids: [sent.id] } : undefined;
  return { text, note, sent: tried };
}

/** What the editor writes for an empty paragraph or list item. It escapes a `<br />` somebody typed. */
const EMPTY_LINE = /^((?:\s|>)*)((?:(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)+)?<br \/>\s*$/;

/**
 * The editor's Markdown as it is saved: a blank line is one, and not markup nobody typed, which
 * would be read as words and as a line to split off. An empty list item says nothing, so it goes.
 */
export function asMarkdown(held: string): string {
  const kept: string[] = [];
  let fence: string | undefined;
  for (const line of held.split('\n')) {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    const empty = fence === undefined ? EMPTY_LINE.exec(line) : null;
    if (empty !== null) {
      if (empty[2] === undefined) kept.push((empty[1] ?? '').trimEnd());
      continue;
    }
    if (fence === undefined) fence = mark;
    else if (mark?.startsWith(fence) === true && line.trim() === mark) fence = undefined;
    kept.push(line);
  }
  return kept.join('\n').replaceAll(/^\n+|\n+$/g, '');
}

/** What is wrong with each field, asked before anything is sent. */
export interface WordProblems {
  readonly text?: string;
  readonly note?: string;
}

export function wordProblems({ text, note }: CaptureWords): WordProblems {
  const wrongText = isBlankCapture(text)
    ? 'Write what has your attention first.'
    : captureProblem(text, CAPTURE_TEXT_MAXIMUM_LENGTH);
  const wrongNote = isBlankCapture(note)
    ? undefined
    : captureProblem(note, CAPTURE_NOTE_MAXIMUM_LENGTH);
  return {
    ...(wrongText === undefined ? {} : { text: wrongText }),
    ...(wrongNote === undefined ? {} : { note: wrongNote }),
  };
}

const longerDraftSchema = z.object({
  text: z.string(),
  note: z.string(),
  sent: z.object({ text: z.string(), note: z.string(), ids: z.array(z.string()) }).optional(),
});

/** Keeps the draft for when this person is back, and says whether it could. */
export const keepLongerDraft = (
  storage: () => DraftStorage,
  key: string,
  draft: LongerDraft,
): boolean => {
  const { text, note } = allWords(draft);
  return keep(storage, key, { text, note, sent: draft.saving ?? draft.sent });
};

/** The draft kept for this person, which is then no longer kept. */
export function takeKeptLongerDraft(
  storage: () => DraftStorage,
  key: string,
): LongerDraft | undefined {
  const kept = takeKept(storage, key, longerDraftSchema);
  return kept && { text: kept.text, note: kept.note, sent: kept.sent };
}
