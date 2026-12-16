/**
 * The one process a checkout's Pueue task runs (`exec bun scripts/worktree/supervisor.ts`). It
 * starts the development server behind Portless at this checkout's name and derived port, records
 * the server in `tmp/worktree-dev/instance.json`, and forwards SIGTERM or SIGINT to the server's
 * whole process group. A package manager or `sh -c` would not pass the signal on, which is why the
 * task is this process and not `bun run dev`.
 *
 *   bun scripts/worktree/supervisor.ts
 *
 * It exits with the server's exit code, after removing its record.
 *
 * @module supervisor
 */

import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { resolveCheckout, type CheckoutIdentity } from './checkout.ts';

/** How long the server gets to shut down after SIGTERM before its group is killed. */
const SHUTDOWN_GRACE_MILLISECONDS = 10_000;

/** What the supervisor records about the server it runs. */
export interface InstanceRecord {
  /**
   * The supervisor's process id. The record is stale once it has exited, and a server answers for
   * this checkout only when the process listening on its port descends from it, so a stranger on
   * the derived port never reads as this server.
   */
  pid: number;
  /** The loopback address the development server binds. */
  url: string;
  /** The named HTTPS address Portless serves it at. */
  namedUrl: string;
}

/** What the supervisor runs: Portless, naming the route, around the development server. */
export function launchCommand(identity: CheckoutIdentity, bun: string): string[] {
  const port = String(identity.port);
  return [
    join(identity.root, 'node_modules', '.bin', 'portless'),
    identity.portlessName,
    '--app-port',
    port,
    bun,
    join(identity.root, 'applications', 'barnegat', 'node_modules', '.bin', 'velveteen'),
    'dev',
    '--port',
    port,
    '--ip',
    '127.0.0.1',
  ];
}

export function recordFor(identity: CheckoutIdentity, pid: number): InstanceRecord {
  return {
    pid,
    url: `http://127.0.0.1:${identity.port}`,
    namedUrl: `https://${identity.hostname}`,
  };
}

function removeOwnRecord(path: string, pid: number): void {
  try {
    const record: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (typeof record === 'object' && record !== null && 'pid' in record && record.pid === pid) {
      rmSync(path, { force: true });
    }
  } catch {
    // No record, or not one this process can read: leave it.
  }
}

if (import.meta.main) {
  const identity = resolveCheckout(process.cwd());
  if (identity === undefined) {
    process.stderr.write(`${process.cwd()} is not inside a git checkout.\n`);
    process.exit(1);
  }
  const [program, ...rest] = launchCommand(identity, process.execPath);
  if (program === undefined) process.exit(1);
  // Its own process group, so one signal reaches Portless, which passes it to the server it runs.
  const server = spawn(program, rest, {
    cwd: join(identity.root, 'applications', 'barnegat'),
    detached: true,
    stdio: 'inherit',
  });
  mkdirSync(dirname(identity.recordPath), { recursive: true });
  writeFileSync(identity.recordPath, `${JSON.stringify(recordFor(identity, process.pid))}\n`);
  let stopping = false;
  const signalGroup = (signal: NodeJS.Signals) => {
    if (server.pid === undefined) return;
    try {
      process.kill(-server.pid, signal);
    } catch {
      // The group has already gone.
    }
  };
  const stop = () => {
    if (stopping) return;
    stopping = true;
    signalGroup('SIGTERM');
    setTimeout(() => signalGroup('SIGKILL'), SHUTDOWN_GRACE_MILLISECONDS).unref();
  };
  server.once('error', (error) => {
    process.stderr.write(`Could not start ${program}: ${error.message}\n`);
    removeOwnRecord(identity.recordPath, process.pid);
    process.exit(1);
  });
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  server.once('exit', (code) => {
    // Anything the server left in its group goes with it.
    signalGroup('SIGKILL');
    removeOwnRecord(identity.recordPath, process.pid);
    // A server that ended on a signal this supervisor sent stopped as asked.
    process.exit(code ?? (stopping ? 0 : 1));
  });
}
