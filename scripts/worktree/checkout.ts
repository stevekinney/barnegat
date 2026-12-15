/**
 * Names a checkout: the branch slug its address is built from, the port its development server
 * binds, and the Pueue label its task carries. Ports and labels come from the checkout's canonical
 * path, so two worktrees never share one; the address comes from the branch, so a person can read
 * it.
 *
 * @module checkout
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';

/** Every checkout's address ends in this, under `.localhost`. */
export const APPLICATION_NAME = 'barnegat';

/**
 * Development ports start here and span `PORT_SPAN` values. The range sits clear of Wrangler's 8787,
 * Velveteen's own picks (it takes free ports for Wrangler and its inspector) and Narrowleaf's
 * 5200–5899.
 */
export const PORT_BASE = 6100;
export const PORT_SPAN = 700;

const MAXIMUM_LABEL_LENGTH = 63;
const SLUG_HASH_LENGTH = 6;
const TASK_LABEL_HASH_LENGTH = 8;

export interface CheckoutIdentity {
  /** The checkout's canonical root. */
  root: string;
  /** The checked-out branch, or `undefined` on a detached HEAD. */
  branch: string | undefined;
  slug: string;
  /** The hostname Portless serves, such as `main.barnegat.localhost`. */
  hostname: string;
  /** The name Portless is given; it appends `.localhost` itself. */
  portlessName: string;
  /** The loopback port the development server binds. */
  port: number;
  /** Pueue's label for this checkout's development task. */
  taskLabel: string;
  /** Where the supervisor records the server it runs, under the git-ignored `tmp/`. */
  recordPath: string;
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** The canonical form of `path`: the kernel and Pueue both report resolved paths. */
export function canonicalPath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

/** A 32-bit FNV-1a hash, which spreads nearby paths across the port range. */
export function fnv1a(value: string): number {
  let hash = 2_166_136_261;
  for (const byte of new TextEncoder().encode(value)) {
    hash = Math.imul(hash ^ byte, 16_777_619) >>> 0;
  }
  return hash;
}

export function portForPath(path: string): number {
  return PORT_BASE + (fnv1a(path) % PORT_SPAN);
}

/**
 * The branch as one DNS label: lowercase, each run of characters outside `a-z` and `0-9` becomes a
 * single `-`, and the ends are trimmed. A slug that had to drop anything besides `/` and `-`, that
 * is empty, or that is longer than a label allows ends in `-` and a short hash of the branch name,
 * so two branches never share an address.
 */
export function branchSlug(branch: string): string {
  const lowered = branch.toLowerCase();
  const slug = lowered.replaceAll(/[^a-z0-9]+/g, '-').replaceAll(/^-+|-+$/g, '');
  const hash = sha256(branch).slice(0, SLUG_HASH_LENGTH);
  if (slug === '') return `checkout-${hash}`;
  const lossy = /[^a-z0-9/-]/.test(lowered);
  if (!lossy && slug.length <= MAXIMUM_LABEL_LENGTH) return slug;
  const suffix = `-${hash}`;
  return `${slug.slice(0, MAXIMUM_LABEL_LENGTH - suffix.length).replace(/-+$/, '')}${suffix}`;
}

export function taskLabelFor(root: string): string {
  return `${APPLICATION_NAME}-dev-${sha256(root).slice(0, TASK_LABEL_HASH_LENGTH)}`;
}

/** The checked-out branch, or `undefined` when HEAD is detached or Git can't say. */
function readBranch(root: string): string | undefined {
  const result = spawnSync('git', ['symbolic-ref', '--short', '-q', 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
  });
  const branch = result.stdout.trim();
  return result.status === 0 && branch !== '' ? branch : undefined;
}

/** The identity of a checkout from its root and branch; pure, so tests build it directly. */
export function identityFor(root: string, branch: string | undefined): CheckoutIdentity {
  const slug = branchSlug(branch ?? `detached-${basenameOf(root)}`);
  const hostname = `${slug}.${APPLICATION_NAME}.localhost`;
  return {
    root,
    branch,
    slug,
    hostname,
    portlessName: hostname.replace(/\.localhost$/, ''),
    port: portForPath(root),
    taskLabel: taskLabelFor(root),
    recordPath: join(root, 'tmp', 'worktree-dev', 'instance.json'),
  };
}

function basenameOf(path: string): string {
  return path.split('/').findLast((part) => part !== '') ?? 'checkout';
}

/** The checkout `cwd` is in, or `undefined` outside a git checkout. */
export function resolveCheckout(cwd: string): CheckoutIdentity | undefined {
  const result = spawnSync('git', ['rev-parse', '--show-toplevel'], {
    cwd,
    encoding: 'utf8',
  });
  const root = result.stdout.trim();
  if (result.status !== 0 || root === '') return undefined;
  const canonical = canonicalPath(root);
  return identityFor(canonical, readBranch(canonical));
}
