// What the capture form is holding. A capture's id belongs to its words: sending the same words
// again names the same capture, so it is saved once, and different words always get their own id.
import { captureLine } from '@barnegat/domain';
import { z } from 'zod';

export interface CaptureDraft {
  /** The words in the field. */
  text: string;
  /** The id the next new words will be sent with. */
  freshId: string;
  /** The words last sent and the id they went with, until they are saved or refused. */
  sent: { readonly id: string; readonly text: string } | undefined;
}

/** What the page's form action answers with, when the browser sent the form itself. */
export type CaptureAnswer =
  | { readonly savedId: string; readonly nextCaptureId: string }
  | {
      readonly message: string;
      /** The words, handed back. */
      readonly text: string;
      /** The id they were sent with, when they may have been saved under it. */
      readonly triedCaptureId?: string;
    };

/** The draft a page starts with. `freshId` is the id the server made for this page's capture. */
export function draftAfterForm(
  answer: CaptureAnswer | null | undefined,
  freshId: string,
): CaptureDraft {
  if (!answer) return { text: '', freshId, sent: undefined };
  if ('savedId' in answer) return { text: '', freshId: answer.nextCaptureId, sent: undefined };
  const { text, triedCaptureId: id } = answer;
  // Sending these words again has to name the capture they may already be.
  return { text, freshId, sent: id === undefined ? undefined : { id, text } };
}

/** The id to send the words in the field with. */
export function captureIdOf(draft: Readonly<CaptureDraft>): string {
  return draft.sent?.text === draft.text ? draft.sent.id : draft.freshId;
}

/** The draft once its words are on their way. `nextId` is for whatever is written after them. */
export function afterSending(draft: Readonly<CaptureDraft>, nextId: string): CaptureDraft {
  const id = captureIdOf(draft);
  return {
    text: draft.text,
    freshId: id === draft.freshId ? nextId : draft.freshId,
    sent: { id, text: draft.text },
  };
}

/** The draft once the words last sent are saved. Words written since then stay in the field. */
export function afterSaving(draft: Readonly<CaptureDraft>): CaptureDraft {
  return {
    text: draft.sent?.text === draft.text ? '' : draft.text,
    freshId: draft.freshId,
    sent: undefined,
  };
}

/** The draft once its id turned out to belong to other words, so the next try gets a new one. */
export function afterConflict(draft: Readonly<CaptureDraft>): CaptureDraft {
  return { text: draft.text, freshId: draft.freshId, sent: undefined };
}

/** The most the Inbox's one-line field takes. Longer words belong in a longer field. */
export const QUICK_CAPTURE_MAXIMUM_LENGTH = 500;

/** Why these words can't be captured, if they can't. The page asks first, and the server again. */
export function captureProblem(
  text: string,
  maximum: number = QUICK_CAPTURE_MAXIMUM_LENGTH,
): string | undefined {
  if (text.trim() === '') return 'Enter something to capture.';
  if (text.length > maximum) return `Keep it under ${maximum.toLocaleString('en-US')} characters.`;
  return undefined;
}

/** From this many characters the one-line field counts them, so the limit is no surprise. */
const COUNTED_FROM = 450;

/** `450 / 500`, once the words are near the most the field takes. */
export function lengthCount(text: string): string | undefined {
  if (text.length < COUNTED_FROM) return undefined;
  return `${String(text.length)} / ${String(QUICK_CAPTURE_MAXIMUM_LENGTH)}`;
}

/** The start of a capture's words, short enough to say which one it was. */
export function named(text: string): string {
  return captureLine(text, 60);
}

export const CAPTURE_CONFLICT =
  'That was already saved with different words. Try again to save these words as a new capture.';

const draftSchema = z.object({
  text: z.string(),
  freshId: z.string(),
  sent: z.object({ id: z.string(), text: z.string() }).optional(),
});

/**
 * Where a tab keeps what was typed when its session ends. It outlives the page, not the tab. A
 * browser may refuse even to hand it over, so it is asked for only when it is needed.
 */
export type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Each person's own, so nobody who signs in next is handed it. */
const storageKey = (key: string): string => `barnegat.capture-draft.${key}`;

/** Keeps `draft` in the tab under `key`, and says whether the browser let it. */
export function keep(storage: () => DraftStorage, key: string, draft: object): boolean {
  try {
    storage().setItem(storageKey(key), JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

/** What was kept under `key`, which is then no longer kept. */
export function takeKept<Draft>(
  storage: () => DraftStorage,
  key: string,
  schema: z.ZodType<Draft>,
): Draft | undefined {
  try {
    const kept = storage().getItem(storageKey(key));
    if (kept === null) return undefined;
    storage().removeItem(storageKey(key));
    return schema.parse(JSON.parse(kept));
  } catch {
    return undefined;
  }
}

/** Keeps the draft for when this person is back, and says whether it could. */
export const keepDraft = (
  storage: () => DraftStorage,
  personId: string,
  draft: Readonly<CaptureDraft>,
): boolean => keep(storage, personId, draft);

/** The draft kept for this person, which is then no longer kept. */
export function takeKeptDraft(
  storage: () => DraftStorage,
  personId: string,
): CaptureDraft | undefined {
  const kept = takeKept(storage, personId, draftSchema);
  return kept && { text: kept.text, freshId: kept.freshId, sent: kept.sent };
}
