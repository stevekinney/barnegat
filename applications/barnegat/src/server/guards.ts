// The two checks every request passes before anything reads it: it was sent to an address this
// Worker answers at, and a write was sent by a page of this application.
import { isLoopbackHostname } from '@barnegat/protocol';

import type { BarnegatEnvironment } from '../environment-configuration.ts';

type GuardSettings = Pick<BarnegatEnvironment, 'environment' | 'publicOrigin'>;

/** The hostnames a development machine uses to talk to itself. */
const LOOPBACK_ADDRESSES = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Whether `url` names an address this Worker answers at: its public origin's host and, on a
 * development machine, the loopback addresses. Anything else is a name someone pointed at this
 * machine, which is how a hostile page reaches a server that listens only on loopback.
 */
export function isRecognizedHost(url: URL, settings: GuardSettings): boolean {
  if (url.host === new URL(settings.publicOrigin).host) return true;
  return settings.environment === 'development' && LOOPBACK_ADDRESSES.has(url.hostname);
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Whether `method` can change something. */
export function isWrite(method: string): boolean {
  return !SAFE_METHODS.has(method.toUpperCase());
}

/**
 * Whether a write names this application as its origin. A browser sends `Origin` with every
 * write, so one without it is not from a page of ours. A proxy in front of a development server
 * rewrites the scheme of both the address and the header, so the address the request arrived at
 * counts as well as the public one.
 */
export function isSameOriginWrite(request: Request, settings: GuardSettings): boolean {
  const origin = request.headers.get('origin');
  if (origin === null) return false;
  return origin === settings.publicOrigin || origin === new URL(request.url).origin;
}

/**
 * The request as the browser made it. A proxy that ends TLS in front of this Worker passes the
 * request on over plain HTTP, so its address and its `Origin` lose the scheme the browser used.
 * A page is told its own address, and one that isn't at the browser's origin can't be followed.
 */
export function asBrowserSentIt(request: Request, settings: GuardSettings): Request {
  const publicOrigin = new URL(settings.publicOrigin);
  const url = new URL(request.url);
  if (url.host !== publicOrigin.host || url.protocol === publicOrigin.protocol) return request;
  const arrivedAt = url.origin;
  url.protocol = publicOrigin.protocol;
  const sent = new Request(url, request);
  if (sent.headers.get('origin') === arrivedAt) sent.headers.set('origin', settings.publicOrigin);
  return sent;
}

/**
 * Whether a request reached a development machine at one of its own names. The development
 * sign-in answers only these.
 */
export function isLocalRequest(url: URL, settings: GuardSettings): boolean {
  return settings.environment === 'development' && isLoopbackHostname(url.hostname);
}
