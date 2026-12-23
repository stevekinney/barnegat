// What the capture form is holding. A capture's id belongs to its words: sending the same words
// again names the same capture, so it is saved once, and different words always get their own id.

export interface CaptureDraft {
  /** The words in the field. */
  text: string;
  /** The id the next new words will be sent with. */
  freshId: string;
  /** The words last sent and the id they went with, until they are saved or refused. */
  sent: { readonly id: string; readonly text: string } | undefined;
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
