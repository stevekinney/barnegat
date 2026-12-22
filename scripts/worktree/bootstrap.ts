#!/usr/bin/env bun
/**
 * Makes a new checkout usable: confirms it is Barnegat and installs its locked dependencies.
 * Worktrunk's `pre-start` hook (`.config/wt.toml`) runs it, so `wt switch --create` returns an
 * installed checkout. It starts no server and copies nothing from another checkout, and a second
 * run only re-checks the install.
 *
 *   bun scripts/worktree/bootstrap.ts [<checkout>]
 *
 * Exit codes: 0 ready, 1 not this repository or the install failed, 2 invalid usage.
 *
 * @module bootstrap
 */

import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const MANIFEST_NAME = 'barnegat';

/** One field of a parsed manifest, or `undefined` when the manifest is not an object. */
function field(manifest: unknown, key: string): unknown {
  return typeof manifest === 'object' && manifest !== null
    ? (Reflect.get(manifest, key) as unknown)
    : undefined;
}

/** Why `checkout` is not a Barnegat checkout, or `undefined`. */
export function manifestProblem(checkout: string): string | undefined {
  const path = join(checkout, 'package.json');
  let manifest: unknown;
  try {
    manifest = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    return `could not read ${path}: ${error instanceof Error ? error.message : String(error)}`;
  }
  const name = field(manifest, 'name');
  return name === MANIFEST_NAME
    ? undefined
    : `${path} names ${JSON.stringify(name)}, not "${MANIFEST_NAME}"`;
}

/** The Bun version `packageManager` pins, such as `1.5.0`, or `undefined`. */
export function pinnedBunVersion(checkout: string): string | undefined {
  try {
    const manifest: unknown = JSON.parse(readFileSync(join(checkout, 'package.json'), 'utf8'));
    const packageManager = field(manifest, 'packageManager');
    return typeof packageManager === 'string' && packageManager.startsWith('bun@')
      ? packageManager.slice('bun@'.length)
      : undefined;
  } catch {
    return undefined;
  }
}

if (import.meta.main) {
  const [target, ...rest] = process.argv.slice(2);
  if (rest.length > 0 || target?.startsWith('--') === true) {
    process.stderr.write('Usage: bun scripts/worktree/bootstrap.ts [<checkout>]\n');
    process.exitCode = 2;
  } else {
    const checkout = resolve(target ?? process.cwd());
    const problem = manifestProblem(checkout);
    if (problem === undefined) {
      const pinned = pinnedBunVersion(checkout);
      // A frozen install can pass on the wrong Bun, so say so rather than fail.
      if (pinned !== undefined && pinned !== Bun.version) {
        process.stderr.write(
          `Warning: Bun ${Bun.version} is running; package.json pins ${pinned}.\n`,
        );
      }
      const install = Bun.spawnSync([process.execPath, 'install', '--frozen-lockfile'], {
        cwd: checkout,
        stdin: 'ignore',
        stdout: 'inherit',
        stderr: 'inherit',
      });
      process.exitCode = install.exitCode;
    } else {
      process.stderr.write(`Not bootstrapping: ${problem}.\n`);
      process.exitCode = 1;
    }
  }
}
