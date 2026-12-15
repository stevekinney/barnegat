// Runs this checkout's development server in the foreground, without Pueue or Portless, and
// records it the way the supervisor does. `dev.ts` then reports it as `external`, so `stop`, and the
// pre-remove hook that calls it, refuse to remove a checkout while it runs. Ctrl-C stops it.
//
// Usage: bun scripts/worktree/foreground.ts [--port <number>]   (default 8787)
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { resolveCheckout, type CheckoutIdentity } from './checkout.ts';
import { parseRecord } from './dev.ts';
import { removeOwnRecord, type InstanceRecord } from './supervisor.ts';

export const FOREGROUND_PORT = 8787;

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'EPERM';
  }
}

/** The record of a server that still runs for this checkout, whoever started it. */
function runningRecord(path: string): InstanceRecord | undefined {
  try {
    const record = parseRecord(readFileSync(path, 'utf8'));
    return record !== undefined && processAlive(record.pid) ? record : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Run `command` as this checkout's server, recorded under this process's id, and resolve with its
 * exit status. Refuses, with status 1, while another recorded server of this checkout runs.
 */
export async function runForeground(options: {
  identity: CheckoutIdentity;
  command: readonly string[];
  port: number;
  cwd: string;
}): Promise<number> {
  const { identity, command, port, cwd } = options;
  const running = runningRecord(identity.recordPath);
  if (running !== undefined) {
    process.stderr.write(
      `Process ${running.pid} already serves this checkout at ${running.url}. Stop it first.\n`,
    );
    return 1;
  }
  const [program, ...rest] = command;
  if (program === undefined) return 1;
  const url = `http://127.0.0.1:${port}`;
  const record: InstanceRecord = { pid: process.pid, url, namedUrl: url };
  mkdirSync(dirname(identity.recordPath), { recursive: true });
  writeFileSync(identity.recordPath, `${JSON.stringify(record)}\n`);
  const server = spawn(program, rest, { cwd, stdio: 'inherit' });
  const forward = (signal: NodeJS.Signals) => () => server.kill(signal);
  const onInterrupt = forward('SIGINT');
  const onTerminate = forward('SIGTERM');
  process.on('SIGINT', onInterrupt);
  process.on('SIGTERM', onTerminate);
  try {
    return await new Promise<number>((resolve) => {
      server.once('error', (error) => {
        process.stderr.write(`Could not start ${program}: ${error.message}\n`);
        resolve(1);
      });
      server.once('exit', (code, signal) => resolve(code ?? (signal === null ? 1 : 0)));
    });
  } finally {
    process.off('SIGINT', onInterrupt);
    process.off('SIGTERM', onTerminate);
    removeOwnRecord(identity.recordPath, process.pid);
  }
}

if (import.meta.main) {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: { port: { type: 'string' } },
  });
  const port = values.port === undefined ? FOREGROUND_PORT : Number(values.port);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    process.stderr.write('--port must be an integer from 1 to 65535\n');
    process.exit(1);
  }
  const identity = resolveCheckout(process.cwd());
  if (identity === undefined) {
    process.stderr.write(`${process.cwd()} is not inside a git checkout.\n`);
    process.exit(1);
  }
  const application = join(identity.root, 'applications', 'barnegat');
  process.exitCode = await runForeground({
    identity,
    port,
    cwd: application,
    command: [
      process.execPath,
      join(application, 'scripts', 'develop.ts'),
      '--port',
      String(port),
      '--ip',
      '127.0.0.1',
    ],
  });
}
