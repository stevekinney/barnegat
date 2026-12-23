/**
 * The canonical address Barnegat is served from, which every generated link starts with.
 *
 * @module public-origin
 */

import { z } from 'zod';

/** Where the API sits under the public origin. */
export const API_PATH = '/api';

const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Whether `hostname` only ever reaches this machine. */
export function isLoopbackHostname(hostname: string): boolean {
  return LOOPBACK_HOSTNAMES.has(hostname) || hostname.endsWith('.localhost');
}

function isOrigin(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.origin !== value) return false;
  // Plain HTTP is for a development machine talking to itself, and nothing else.
  return (
    url.protocol === 'https:' || (url.protocol === 'http:' && isLoopbackHostname(url.hostname))
  );
}

export const publicOriginSchema = z
  .string()
  .refine(isOrigin, {
    error: 'An origin is a scheme and a host with no path, and HTTPS unless the host is local',
  })
  .meta({
    description:
      'The canonical address the application is served from, such as https://barnegat.lostgradient.com.',
  });

/** The address of the API under `publicOrigin`. */
export function apiAddress(publicOrigin: string): string {
  return `${publicOrigin}${API_PATH}`;
}
