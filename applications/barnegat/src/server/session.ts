// Who a request is from. The person is always the one its verified credentials prove; no URL,
// form field or header is ever read for it. A page also says whom it was drawn for, and that can only
// refuse a request: see `isDrawnFor`.
import type { BarnegatEnvironment, WorkerBindings } from '../environment-configuration.ts';

/** A verified person, for the length of one request. */
export interface Session {
  readonly personId: string;
  readonly displayName: string;
  readonly method: 'browser-session';
}

/**
 * Whether the page that sent a request still belongs to the session. Another tab of the browser may
 * have signed in as someone else since the page was drawn. A client that is not a page says nothing.
 */
export function isDrawnFor(session: Session, statedPerson: unknown): boolean {
  return typeof statedPerson !== 'string' || statedPerson === session.personId;
}

/** A link to a way of signing in. The provider words it, so no page names a provider. */
export interface SignInLink {
  readonly path: string;
  readonly label: string;
}

/** What every part of a session provider is handed. */
export interface SessionContext {
  readonly bindings: WorkerBindings;
  readonly settings: BarnegatEnvironment;
}

/**
 * A way of signing in. Production has none until sign-in ships, so there every request is signed
 * out; the development Worker entry adds the development sign-in.
 */
export interface SessionProvider {
  /** Where a signed-out person can sign in from this request, if anywhere, and what to call it. */
  signIn(request: Request, context: SessionContext): SignInLink | undefined;
  /** Where a signed-in person signs out. */
  signOutPath(request: Request, context: SessionContext): string | undefined;
  /** Answers the provider's own routes, and leaves every other request alone. */
  handle(request: Request, context: SessionContext): Promise<Response | undefined>;
  /** The person this request's credentials prove, if they prove one. */
  verify(request: Request, context: SessionContext): Promise<Session | undefined>;
}
