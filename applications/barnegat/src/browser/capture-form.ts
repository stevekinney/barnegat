// What the Inbox's Capture button sends when the browser submits the form itself: which capture it
// makes and whom the page was drawn for, as one value. The page writes it and the server reads it.
import { recordIdSchema } from '@barnegat/protocol';

export const CAPTURE_ID_AND_PERSON_FIELD = 'captureIdAndPerson';

export interface CaptureIdAndPerson {
  /** The id the capture is saved under, so a form sent twice saves it once. */
  readonly captureId: string;
  /** Whom the page was drawn for. It can only stop a save, never choose whose Inbox it is for. */
  readonly personId: string;
}

/** No capture id has one of these, so the first ends the id whatever the person's id holds. */
const SEPARATOR = ':';

export function writeCaptureIdAndPerson({ captureId, personId }: CaptureIdAndPerson): string {
  return `${captureId}${SEPARATOR}${personId}`;
}

/** Both parts of a value the page wrote, or nothing when it isn't one. */
export function readCaptureIdAndPerson(value: unknown): CaptureIdAndPerson | undefined {
  if (typeof value !== 'string') return undefined;
  const end = value.indexOf(SEPARATOR);
  if (end === -1) return undefined;
  const captureId = value.slice(0, end);
  const personId = value.slice(end + SEPARATOR.length);
  if (personId === '' || !recordIdSchema.safeParse(captureId).success) return undefined;
  return { captureId, personId };
}
