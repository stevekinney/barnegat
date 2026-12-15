#!/usr/bin/env bun
/**
 * Runs this checkout's development server as a Pueue task, so it starts on request, outlives the
 * session that started it, and stops by its task id rather than by a command-name pattern. Modeled
 * on Corvidae's `scripts/worktree/dev.ts`, with Narrowleaf's Portless naming.
 *
 *   bun scripts/worktree/dev.ts start [--wait] [--json]
 *   bun scripts/worktree/dev.ts status [--json]
 *   bun scripts/worktree/dev.ts logs [--lines <n>]
 *   bun scripts/worktree/dev.ts stop [--json]
 *
 * `start` adds the supervisor (`supervisor.ts`) to the `barnegat-dev` group, labelled from the
 * checkout's canonical path. It reuses a live task, refuses while a server it did not start is
 * recorded for this checkout, and with `--wait` returns once the server answers or the task ends.
 *
 * `status` prints one state: `stopped`, `queued`, `paused`, `stashed`, `starting` (the task runs
 * and the server does not answer yet), `ready`, `failed` (the last task ended without success),
 * `external` (a recorded server answers and no task of this checkout runs it) or `unavailable`
 * (Pueue cannot be read, or several live tasks claim this checkout). With `--json` it prints
 * `{ checkoutPath, state, observedAt, taskId?, url?, namedUrl?, reason? }`.
 *
 * `stop` ends only what this checkout's own task started: SIGTERM to the supervisor, which forwards
 * it to the server's process group, then Pueue's kill if the task outlives the grace period. With
 * no live task it signals nothing and needs no daemon: it succeeds when no recorded server answers,
 * and otherwise names the server and refuses, so a worktree removal never ends a server someone
 * started by hand.
 *
 * Exit codes: 0 done, 1 refused or failed, 2 invalid usage.
 *
 * @module dev
 */

import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { resolveCheckout, type CheckoutIdentity } from './checkout.ts';
import {
  describeTask,
  isLive,
  ownedTasks,
  Pueue,
  PueueUnavailable,
  type PueueTask,
} from './pueue.ts';
import type { InstanceRecord } from './supervisor.ts';

/** The Pueue group development servers run in, with no limit on parallel tasks. */
export const DEVELOPMENT_GROUP = 'barnegat-dev';
const STOP_GRACE_MILLISECONDS = 15_000;
/** The first start builds every route and starts Wrangler. */
const START_WAIT_MILLISECONDS = 3 * 60_000;
const POLL_MILLISECONDS = 500;

export type DevelopmentState =
  | 'stopped'
  | 'queued'
  | 'paused'
  | 'stashed'
  | 'starting'
  | 'ready'
  | 'failed'
  | 'external'
  | 'unavailable';

export interface DevelopmentStatus {
  checkoutPath: string;
  state: DevelopmentState;
  observedAt: string;
  taskId?: number;
  url?: string;
  namedUrl?: string;
  reason?: string;
}

/** Everything this script touches outside itself; tests substitute a fake world. */
export interface DevelopmentWorld {
  pueue: Pueue;
  environment: Readonly<Record<string, string | undefined>>;
  readRecord: (path: string) => InstanceRecord | undefined;
  answers: (url: string) => Promise<boolean>;
  /** Whether a process listening on `port` descends from `ancestor`. */
  listensUnder: (port: number, ancestor: number) => boolean;
  isAlive: (pid: number) => boolean;
  sleep: (milliseconds: number) => Promise<void>;
  now: () => number;
  pid: number;
  /** The absolute path of the Bun that runs the supervisor; the task inherits the adding PATH. */
  bun: string;
}

export class Refusal extends Error {}

/** A record the supervisor wrote, or `undefined` for anything else. */
export function parseRecord(text: string): InstanceRecord | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (
    typeof value !== 'object' ||
    value === null ||
    !('pid' in value && 'url' in value && 'namedUrl' in value)
  ) {
    return undefined;
  }
  const { pid, url, namedUrl } = value;
  if (typeof pid !== 'number' || typeof url !== 'string' || typeof namedUrl !== 'string') {
    return undefined;
  }
  try {
    // The server binds loopback only; anything else is not a record the supervisor wrote.
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' || parsed.hostname !== '127.0.0.1') return undefined;
  } catch {
    return undefined;
  }
  return { pid, url, namedUrl };
}

function readRecordFile(path: string): InstanceRecord | undefined {
  try {
    return parseRecord(readFileSync(path, 'utf8'));
  } catch {
    return undefined;
  }
}

async function serverAnswers(url: string): Promise<boolean> {
  try {
    await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(2_000),
    });
    return true;
  } catch {
    return false;
  }
}

/** Whether `pid` is `ancestor` or descends from it, given each process's parent. */
export function descendsFrom(
  pid: number,
  ancestor: number,
  parents: ReadonlyMap<number, number>,
): boolean {
  const seen = new Set<number>();
  for (let current: number | undefined = pid; current !== undefined && current > 1;) {
    if (current === ancestor) return true;
    if (seen.has(current)) return false;
    seen.add(current);
    current = parents.get(current);
  }
  return false;
}

/** `lsof` answers which process listens on a port; without it no server can be confirmed. */
export function listenerPids(result: { error?: Error; stdout: string | null }): number[] {
  if (result.error !== undefined || result.stdout === null) {
    throw new Refusal(
      `Could not run lsof (${result.error?.message ?? 'no output'}), which status and start need to confirm a server; install it, such as with apt-get install lsof. Stop works without it.`,
    );
  }
  return result.stdout
    .split('\n')
    .filter((line) => /^\d+$/.test(line))
    .map(Number);
}

function listensUnder(port: number, ancestor: number): boolean {
  const pids = listenerPids(
    spawnSync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'], { encoding: 'utf8' }),
  );
  if (pids.length === 0) return false;
  const table = spawnSync('ps', ['-ax', '-o', 'pid=,ppid='], {
    encoding: 'utf8',
  });
  const parents = new Map<number, number>();
  for (const line of (table.stdout ?? '').split('\n')) {
    const [child, parent] = line.trim().split(/\s+/).map(Number);
    if (child !== undefined && parent !== undefined) parents.set(child, parent);
  }
  return pids.some((pid) => descendsFrom(pid, ancestor, parents));
}

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'EPERM';
  }
}

function defaultWorld(): DevelopmentWorld {
  return {
    pueue: new Pueue(),
    environment: process.env,
    readRecord: readRecordFile,
    answers: serverAnswers,
    listensUnder,
    isAlive: processAlive,
    sleep: (milliseconds) => Bun.sleep(milliseconds),
    now: Date.now,
    pid: process.pid,
    bun: process.execPath,
  };
}

/** Quote one word for `sh -c`. */
function shellWord(word: string): string {
  return `'${word.replaceAll("'", "'\\''")}'`;
}

/** What the Pueue task runs: the supervisor, as the task's own process. */
export function taskCommand(identity: CheckoutIdentity, bun: string): string {
  return `exec ${shellWord(bun)} ${shellWord(join(identity.root, 'scripts', 'worktree', 'supervisor.ts'))}`;
}

interface Observation {
  owned: PueueTask[];
  live: PueueTask[];
  /** The recorded server once it answers; see `liveServer`. */
  server: InstanceRecord | undefined;
  /**
   * The record whenever the process that wrote it lives, answering or not, so a server that is
   * still starting, or one started outside a task, is never read as stopped.
   */
  recorded?: InstanceRecord | undefined;
}

function recordedServer(world: DevelopmentWorld, identity: CheckoutIdentity) {
  const record = world.readRecord(identity.recordPath);
  return record !== undefined && world.isAlive(record.pid) ? record : undefined;
}

/** The recorded server when its supervisor lives, its own child listens, and it answers. */
async function liveServer(record: InstanceRecord | undefined, world: DevelopmentWorld) {
  if (record === undefined) return undefined;
  if (!world.listensUnder(Number(new URL(record.url).port), record.pid)) return undefined;
  return (await world.answers(record.url)) ? record : undefined;
}

/**
 * Read this checkout's tasks and server. With `pueueOptional`, used by `stop`, an unreadable Pueue
 * counts as no task, so `stop` never needs the daemon when there is nothing to stop, and the server
 * is known by its record alone, so `stop` needs neither the server nor `lsof`.
 */
async function observe(
  world: DevelopmentWorld,
  identity: CheckoutIdentity,
  pueueOptional = false,
): Promise<Observation> {
  let tasks: PueueTask[];
  try {
    tasks = world.pueue.tasks();
  } catch (error) {
    if (!(pueueOptional && error instanceof PueueUnavailable)) throw error;
    tasks = [];
  }
  const owned = ownedTasks(tasks, identity.taskLabel, identity.root);
  const recorded = recordedServer(world, identity);
  return {
    owned,
    live: owned.filter((task) => isLive(task.state)),
    server: pueueOptional ? undefined : await liveServer(recorded, world),
    recorded,
  };
}

export function stateOf(
  observation: Observation,
): Omit<DevelopmentStatus, 'checkoutPath' | 'observedAt'> {
  const { live, owned, server, recorded } = observation;
  if (live.length > 1) {
    return {
      state: 'unavailable',
      reason: `tasks ${live.map((task) => task.id).join(', ')} all claim this checkout; stop them with pueue kill`,
    };
  }
  const task = live[0];
  if (task !== undefined) {
    const base = { taskId: task.id };
    if (task.state === 'running') {
      return server === undefined
        ? { ...base, state: 'starting' }
        : {
            ...base,
            state: 'ready',
            url: server.url,
            namedUrl: server.namedUrl,
          };
    }
    if (task.state === 'queued' || task.state === 'paused' || task.state === 'stashed') {
      return { ...base, state: task.state };
    }
    return {
      ...base,
      state: 'unavailable',
      reason: `task ${task.id} is ${task.state}`,
    };
  }
  if (server !== undefined) {
    return {
      state: 'external',
      url: server.url,
      namedUrl: server.namedUrl,
      reason: `process ${server.pid} serves this checkout and no task of this checkout runs it`,
    };
  }
  if (recorded !== undefined) {
    return {
      state: 'external',
      url: recorded.url,
      namedUrl: recorded.namedUrl,
      reason: `process ${recorded.pid} is recorded as this checkout's server, has not answered yet, and no task of this checkout runs it`,
    };
  }
  const last = owned.at(-1);
  if (last?.result !== undefined && last.result.kind !== 'success') {
    return { state: 'failed', taskId: last.id, reason: describeTask(last) };
  }
  return { state: 'stopped' };
}

export async function developmentStatus(
  world: DevelopmentWorld,
  identity: CheckoutIdentity,
): Promise<DevelopmentStatus> {
  const observedAt = new Date(world.now()).toISOString();
  try {
    const observation = await observe(world, identity);
    return { checkoutPath: identity.root, observedAt, ...stateOf(observation) };
  } catch (error) {
    if (!(error instanceof PueueUnavailable)) throw error;
    return {
      checkoutPath: identity.root,
      state: 'unavailable',
      observedAt,
      reason: error.message,
    };
  }
}

/** Hold the checkout's lock while `work` runs; a lock whose holder has exited is taken over. */
async function withCheckoutLock<T>(
  world: DevelopmentWorld,
  identity: CheckoutIdentity,
  work: () => Promise<T>,
): Promise<T> {
  const lock = join(identity.root, 'tmp', 'worktree-dev.lock');
  mkdirSync(join(identity.root, 'tmp'), { recursive: true });
  for (let attempt = 0; ; attempt += 1) {
    try {
      mkdirSync(lock);
      break;
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
      let holder: number | undefined;
      try {
        holder = Number.parseInt(readFileSync(join(lock, 'pid'), 'utf8'), 10);
      } catch {
        holder = undefined;
      }
      // A lock without a pid may be one being taken right now: only a dead holder is recovered.
      if (attempt > 0 || holder === undefined || Number.isNaN(holder) || world.isAlive(holder)) {
        throw new Refusal(`another start or stop holds ${lock}; try again when it finishes`);
      }
      rmSync(lock, { recursive: true, force: true });
    }
  }
  try {
    writeFileSync(join(lock, 'pid'), String(world.pid));
    return await work();
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

/** Remove this checkout's finished tasks, so the list holds at most its current one. */
function removeFinished(world: DevelopmentWorld, owned: readonly PueueTask[]): void {
  for (const task of owned) if (!isLive(task.state)) world.pueue.remove(task.id);
}

export async function developmentStart(
  world: DevelopmentWorld,
  identity: CheckoutIdentity,
  wait: boolean,
): Promise<DevelopmentStatus> {
  return withCheckoutLock(world, identity, async () => {
    const observation = await observe(world, identity);
    const current = stateOf(observation);
    if (current.state === 'unavailable' || current.state === 'external') {
      throw new Refusal(`Not starting: ${current.reason ?? current.state}.`);
    }
    let taskId = observation.live[0]?.id;
    if (taskId === undefined) {
      removeFinished(world, observation.owned);
      world.pueue.ensureGroup(DEVELOPMENT_GROUP);
      taskId = world.pueue.addTask({
        group: DEVELOPMENT_GROUP,
        label: identity.taskLabel,
        workingDirectory: identity.root,
        command: taskCommand(identity, world.bun),
        environment: world.environment,
      });
    }
    if (!wait) return developmentStatus(world, identity);
    const deadline = world.now() + START_WAIT_MILLISECONDS;
    for (;;) {
      const status = await developmentStatus(world, identity);
      if (status.state !== 'starting' && status.state !== 'queued') return status;
      if (world.now() >= deadline) {
        return {
          ...status,
          reason: `task ${taskId} has not answered after ${START_WAIT_MILLISECONDS / 1000} s`,
        };
      }
      await world.sleep(POLL_MILLISECONDS);
    }
  });
}

async function waitForEnd(world: DevelopmentWorld, identity: CheckoutIdentity, id: number) {
  const until = world.now() + STOP_GRACE_MILLISECONDS;
  for (;;) {
    const task = ownedTasks(world.pueue.tasks(), identity.taskLabel, identity.root).find(
      (item) => item.id === id,
    );
    if (task === undefined || !isLive(task.state)) return true;
    if (world.now() >= until) return false;
    await world.sleep(POLL_MILLISECONDS);
  }
}

export async function developmentStop(
  world: DevelopmentWorld,
  identity: CheckoutIdentity,
): Promise<DevelopmentStatus> {
  return withCheckoutLock(world, identity, async () => {
    const observation = await observe(world, identity, true);
    if (observation.live.length > 1) {
      throw new Refusal(
        `Not stopping: ${stateOf(observation).reason ?? 'several tasks claim this checkout'}.`,
      );
    }
    const task = observation.live[0];
    if (task === undefined) {
      if (observation.recorded !== undefined) {
        throw new Refusal(
          `A server this checkout's task did not start is recorded at ${observation.recorded.url} (process ${observation.recorded.pid}); stop it where it was started.`,
        );
      }
      if (observation.owned.length > 0) removeFinished(world, observation.owned);
      return {
        checkoutPath: identity.root,
        state: 'stopped',
        observedAt: new Date(world.now()).toISOString(),
      };
    }
    if (task.state === 'running') {
      world.pueue.kill(task.id, 'SIGTERM');
      if (!(await waitForEnd(world, identity, task.id))) {
        world.pueue.kill(task.id);
        await waitForEnd(world, identity, task.id);
      }
    } else {
      world.pueue.kill(task.id);
      await waitForEnd(world, identity, task.id);
    }
    const after = await observe(world, identity, true);
    removeFinished(world, after.owned);
    if (after.live.length > 0) throw new Refusal(`Task ${task.id} is still live after kill.`);
    if (after.recorded !== undefined) {
      throw new Refusal(
        `Task ${task.id} ended but process ${after.recorded.pid} is still recorded as this checkout's server at ${after.recorded.url}.`,
      );
    }
    return {
      checkoutPath: identity.root,
      state: 'stopped',
      observedAt: new Date(world.now()).toISOString(),
    };
  });
}

function describeStatus(status: DevelopmentStatus): string {
  const parts = [`${status.checkoutPath}: ${status.state}`];
  if (status.taskId !== undefined) parts.push(`task ${status.taskId}`);
  if (status.namedUrl !== undefined) parts.push(status.namedUrl);
  if (status.url !== undefined) parts.push(status.url);
  if (status.reason !== undefined) parts.push(status.reason);
  return parts.join(', ');
}

const USAGE =
  'Usage: bun scripts/worktree/dev.ts <start [--wait]|status|logs [--lines <n>]|stop> [--json]';

/** Run one command; resolves with the exit code and the output to print. */
export async function runDevelopment(
  argv: string[],
  world: DevelopmentWorld = defaultWorld(),
  cwd: string = process.cwd(),
): Promise<{ code: number; output: string }> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        json: { type: 'boolean' },
        wait: { type: 'boolean' },
        lines: { type: 'string' },
      },
    });
  } catch (error) {
    return {
      code: 2,
      output: `${error instanceof Error ? error.message : String(error)}\n${USAGE}`,
    };
  }
  const [command, ...rest] = parsed.positionals;
  if (command === undefined || rest.length > 0) return { code: 2, output: USAGE };
  const json = parsed.values.json === true;
  const identity = resolveCheckout(cwd);
  if (identity === undefined) return { code: 1, output: `${cwd} is not inside a git checkout.` };
  const report = (status: DevelopmentStatus, ok: boolean) => ({
    code: ok ? 0 : 1,
    output: json ? JSON.stringify(status) : describeStatus(status),
  });
  try {
    switch (command) {
      case 'status': {
        const status = await developmentStatus(world, identity);
        return report(status, status.state !== 'unavailable');
      }
      case 'start': {
        const wait = parsed.values.wait === true;
        const status = await developmentStart(world, identity, wait);
        // With --wait, anything short of ready is a failure: a timeout, a failed or stopped task.
        return report(
          status,
          wait
            ? status.state === 'ready'
            : status.state !== 'failed' && status.state !== 'unavailable',
        );
      }
      case 'stop': {
        return report(await developmentStop(world, identity), true);
      }
      case 'logs': {
        const lines = Number.parseInt(parsed.values.lines ?? '100', 10);
        if (!Number.isInteger(lines) || lines <= 0) {
          return { code: 2, output: '--lines must be a positive integer.' };
        }
        const status = await developmentStatus(world, identity);
        if (status.taskId === undefined) {
          return {
            code: 1,
            output: `${status.checkoutPath} has no task to read (${status.state}).`,
          };
        }
        return {
          code: 0,
          output: world.pueue.log(status.taskId, lines).trimEnd(),
        };
      }
      default: {
        return { code: 2, output: `Unknown command ${command}.\n${USAGE}` };
      }
    }
  } catch (error) {
    if (error instanceof Refusal || error instanceof PueueUnavailable) {
      return {
        code: 1,
        output: json ? JSON.stringify({ ok: false, error: error.message }) : error.message,
      };
    }
    throw error;
  }
}

if (import.meta.main) {
  const result = await runDevelopment(process.argv.slice(2));
  const stream = result.code === 0 ? process.stdout : process.stderr;
  stream.write(`${result.output}\n`);
  process.exitCode = result.code;
}
