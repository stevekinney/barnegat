// What the Inbox page reads, and what its form does when the page's script doesn't send it. Both go
// through the operation catalog, as the session's person, exactly as every other client does. A
// failure here costs a part of the page, never the page or what was typed into it.
import { catalog, type OperationOutput } from '@barnegat/protocol';
import { fail } from '@lostgradient/velveteen/server';

import {
  doneListInput,
  inboxListInput,
  readInboxAddress,
  type InboxAddress,
} from '../captures/addresses.ts';
import { CAPTURE_CONFLICT, captureProblem } from '../browser/capture-draft.ts';
import { CAPTURE_ID_AND_PERSON_FIELD, readCaptureIdAndPerson } from '../browser/capture-form.ts';
import type { ServerOperations } from './operations.ts';
import { isDrawnFor, type Session } from './session.ts';

export interface SignedIn {
  readonly session: Session;
  readonly operations: ServerOperations;
}

/** What the open view of the Inbox shows, read for the address it is at. */
export async function readInboxPage(
  { operations }: Pick<SignedIn, 'operations'>,
  url: URL,
): Promise<{
  address: InboxAddress;
  /** What waits, unless it couldn't be read or isn't what is open. The page reads it itself then. */
  waiting: OperationOutput<'inbox.list'> | undefined;
  /** What is done, likewise. */
  done: OperationOutput<'done.list'> | undefined;
  /** The id of the capture this page will make. A form sent twice names it twice and saves it once. */
  captureId: string;
}> {
  const address = readInboxAddress(url);
  const { show, after } = address;
  const [waiting, done] =
    show === 'done'
      ? [undefined, await operations.callIfPossible(catalog['done.list'], doneListInput(after))]
      : [await operations.callIfPossible(catalog['inbox.list'], inboxListInput(show, after))];
  return { address, waiting, done, captureId: crypto.randomUUID() };
}

/** Saves what the form holds. Whatever stops it, the answer hands the words back. */
export async function captureFromForm(form: FormData, { session, operations }: SignedIn) {
  const entered = form.get('text');
  const text = typeof entered === 'string' ? entered : '';
  const refuse = (status: number, message: string, triedCaptureId?: string) =>
    fail(status, {
      message,
      text,
      ...(triedCaptureId === undefined ? {} : { triedCaptureId }),
    });
  const refuseUnsavable = () =>
    refuse(422, captureProblem(text) ?? 'That could not be saved. Reload the page and try again.');
  const sent = readCaptureIdAndPerson(form.get(CAPTURE_ID_AND_PERSON_FIELD));
  if (sent === undefined) return refuseUnsavable();
  if (!isDrawnFor(session, sent.personId)) {
    return refuse(
      409,
      `You’re signed in as ${session.displayName} now, so that wasn’t saved. Press Capture to save it to this Inbox.`,
    );
  }
  const input = catalog['inbox.capture'].input.safeParse({ id: sent.captureId, text });
  if (!input.success || captureProblem(text) !== undefined) return refuseUnsavable();
  try {
    const saved = await operations.call(catalog['inbox.capture'], input.data);
    // The next capture gets its own id.
    return { savedId: saved.item.id, nextCaptureId: crypto.randomUUID() };
  } catch (failure) {
    if (operations.faultOf(failure) === 'Conflict') return refuse(409, CAPTURE_CONFLICT);
    operations.reportFailure(catalog['inbox.capture'], failure);
    // It may be saved all the same, with only the answer lost, so another try keeps its id.
    return refuse(503, 'That couldn’t be saved. Try again in a moment.', input.data.id);
  }
}
