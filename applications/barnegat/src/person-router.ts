// The person router: the one place a person's object is picked. It takes the person from a
// verified session and from nowhere else, so a request can only ever reach its own person's
// records. A repository test fails if any other module resolves a `PEOPLE` stub.
import type { Person, PersonCaller } from '@barnegat/person-object';
import { CLIENT_SCOPES, SESSION_SCOPE } from '@barnegat/protocol';

import type { Session } from './server/session.ts';

/** A signed-in browser is the person, so it holds every scope a client can be granted. */
const BROWSER_SESSION_SCOPES: readonly string[] = [...CLIENT_SCOPES, SESSION_SCOPE];

/** Sends a request to the object of the person in `session`, by RPC. */
export type PersonRouter = (
  session: Session,
  request: Request,
  requestId: string,
) => Promise<Response>;

/** What the router says about the caller: the session's person, restated for the object. */
export function callerOf(session: Session, requestId: string): PersonCaller {
  return {
    personId: session.personId,
    scopes: [...BROWSER_SESSION_SCOPES],
    method: session.method,
    requestId,
  };
}

/**
 * The part of the `PEOPLE` binding the router uses: an object is found by its name, and asked to
 * serve a request by RPC.
 */
export interface People<Id = unknown> {
  idFromName(name: string): Id;
  get(id: Id): Pick<Person, 'serve'>;
}

export function createPersonRouter<Id>(people: People<Id>): PersonRouter {
  return async (session, request, requestId) => {
    const stub = people.get(people.idFromName(session.personId));
    return stub.serve(request, callerOf(session, requestId));
  };
}
