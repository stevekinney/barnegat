// What a page finds out about its session. A browser has one session for all of its tabs, so another
// tab can end it, or sign in as someone else, while this page is open. Every call names the person
// the page was drawn for, and the server refuses one that isn't theirs any more.
import { PAGE_PERSON_HEADER } from '@barnegat/protocol';
import type { CatalogFetch } from '@lostgradient/backchannel/client';

/** The session ended, or it is someone else's now. */
export type SessionChange = 'signed-out' | 'someone-else';

/** The notice of it, which describes every control it stops. A page has one. */
export const SESSION_ALERT_ID = 'session-alert';

class SessionChangedError extends Error {
  constructor(readonly change: SessionChange) {
    super(`The page's session changed: ${change}`);
    this.name = 'SessionChangedError';
  }
}

const CHANGE_BY_STATUS: ReadonlyMap<number, SessionChange> = new Map([
  [401, 'signed-out'],
  // The person the call names is a precondition, and it failed.
  [412, 'someone-else'],
]);

/** The change in the session that a call failed for, when that is why it failed. */
export function sessionChangeIn(failure: unknown): SessionChange | undefined {
  return failure instanceof SessionChangedError ? failure.change : undefined;
}

/** A `fetch` for a page drawn for `personId`. A call their session no longer allows fails as such. */
export function fetchAsPagePerson(
  personId: string,
  send: CatalogFetch = (input, init) => fetch(input, init),
): CatalogFetch {
  return async (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set(PAGE_PERSON_HEADER, personId);
    const response = await send(input, { ...init, headers });
    const change = CHANGE_BY_STATUS.get(response.status);
    if (change === undefined) return response;
    // Nobody reads this answer's body. Left alone, the browser counts the request as still open.
    void response.body?.cancel().catch(() => {});
    throw new SessionChangedError(change);
  };
}
