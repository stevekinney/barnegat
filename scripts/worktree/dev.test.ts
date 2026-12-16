import { describe, expect, it } from 'bun:test';
import { identityFor, resolveCheckout } from './checkout.ts';
import {
  descendsFrom,
  listenerPids,
  parseRecord,
  Refusal,
  runDevelopment,
  stateOf,
  taskCommand,
  type DevelopmentWorld,
} from './dev.ts';
import { Pueue, type PueueTask } from './pueue.ts';

const record = {
  pid: 40,
  url: 'http://127.0.0.1:6123',
  namedUrl: 'https://main.barnegat.localhost',
};

function task(id: number, state: PueueTask['state'], result?: PueueTask['result']): PueueTask {
  return {
    id,
    label: 'barnegat-dev-aaaaaaaa',
    path: '/work/one',
    group: 'barnegat-dev',
    state,
    ...(result === undefined ? {} : { result }),
  };
}

describe('parseRecord', () => {
  it('reads a record the supervisor wrote', () => {
    expect(parseRecord(JSON.stringify(record))).toEqual(record);
  });

  it('refuses anything that is not a loopback record', () => {
    expect(parseRecord('not json')).toBeUndefined();
    expect(
      parseRecord(JSON.stringify({ ...record, url: 'http://example.com:6123' })),
    ).toBeUndefined();
    expect(
      parseRecord(JSON.stringify({ url: record.url, namedUrl: record.namedUrl })),
    ).toBeUndefined();
  });
});

describe('descendsFrom', () => {
  // 40 supervisor -> 41 portless -> 42 velveteen dev; 50 is a stranger under launchd.
  const parents = new Map([
    [41, 40],
    [42, 41],
    [50, 1],
  ]);

  it('finds the supervisor among a listener’s ancestors', () => {
    expect(descendsFrom(42, 40, parents)).toBe(true);
    expect(descendsFrom(40, 40, parents)).toBe(true);
  });

  it('rejects a stranger on the port and survives a cycle', () => {
    expect(descendsFrom(50, 40, parents)).toBe(false);
    expect(
      descendsFrom(
        7,
        40,
        new Map([
          [7, 8],
          [8, 7],
        ]),
      ),
    ).toBe(false);
  });
});

describe('stateOf', () => {
  it('is starting until the recorded server answers, then ready', () => {
    expect(
      stateOf({
        owned: [task(1, 'running')],
        live: [task(1, 'running')],
        server: undefined,
      }),
    ).toEqual({
      taskId: 1,
      state: 'starting',
    });
    expect(
      stateOf({
        owned: [task(1, 'running')],
        live: [task(1, 'running')],
        server: record,
      }),
    ).toEqual({
      taskId: 1,
      state: 'ready',
      url: record.url,
      namedUrl: record.namedUrl,
    });
  });

  it('calls a server no task of this checkout runs external', () => {
    expect(stateOf({ owned: [], live: [], server: record }).state).toBe('external');
  });

  it('calls a recorded server that has not answered yet external, never stopped', () => {
    expect(stateOf({ owned: [], live: [], server: undefined, recorded: record }).state).toBe(
      'external',
    );
  });

  it('reports the last task’s failure, and stopped after a success', () => {
    const failed = task(3, 'done', { kind: 'failed', code: 1 });
    expect(stateOf({ owned: [failed], live: [], server: undefined }).state).toBe('failed');
    const succeeded = task(4, 'done', { kind: 'success' });
    expect(stateOf({ owned: [succeeded], live: [], server: undefined }).state).toBe('stopped');
  });

  it('is unavailable when several live tasks claim the checkout', () => {
    const live = [task(1, 'running'), task(2, 'queued')];
    expect(stateOf({ owned: live, live, server: undefined }).state).toBe('unavailable');
  });
});

describe('taskCommand', () => {
  it('execs the supervisor with an absolute Bun, so the task is one process that gets the signal', () => {
    expect(taskCommand(identityFor("/work/it's here", 'main'), '/opt/bun')).toBe(
      "exec '/opt/bun' '/work/it'\\''s here/scripts/worktree/supervisor.ts'",
    );
  });
});

describe('listenerPids', () => {
  it('reads the listening process ids', () => {
    expect(listenerPids({ stdout: '41\n42\n' })).toEqual([41, 42]);
  });

  it('refuses with the prerequisite when lsof cannot run', () => {
    const missing = Object.assign(new Error('spawnSync lsof ENOENT'), { code: 'ENOENT' });
    expect(() => listenerPids({ error: missing, stdout: null })).toThrow(Refusal);
    expect(() => listenerPids({ error: missing, stdout: null })).toThrow(/install it/);
  });
});

/** A world whose Pueue holds `tasks`, whose record names a live process, and which has no lsof. */
function worldWithoutLsof(initial: PueueTask[]) {
  const killed: number[] = [];
  class FakePueue extends Pueue {
    current = initial;
    override tasks(): PueueTask[] {
      return this.current;
    }
    override kill(id: number): void {
      killed.push(id);
      this.current = this.current.map((item): PueueTask =>
        item.id === id ? { ...item, state: 'done', result: { kind: 'killed' } } : item,
      );
    }
    override remove(id: number): void {
      this.current = this.current.filter((item) => item.id !== id);
    }
  }
  const pueue = new FakePueue();
  let recordWritten = true;
  const world: DevelopmentWorld = {
    pueue,
    environment: {},
    readRecord: () => (recordWritten ? record : undefined),
    answers: async () => true,
    listensUnder: () => {
      throw new Refusal('Could not run lsof');
    },
    isAlive: (pid) => pid === record.pid && recordWritten,
    sleep: async () => {},
    now: () => 0,
    pid: 1,
    bun: '/usr/local/bin/bun',
  };
  return { world, killed, clearRecord: () => (recordWritten = false) };
}

describe('stop', () => {
  it('refuses a recorded server no task runs, even before it answers and without lsof', async () => {
    const { world, killed } = worldWithoutLsof([]);
    const result = await runDevelopment(['stop'], world);
    expect(result.code).toBe(1);
    expect(result.output).toContain(`process ${record.pid}`);
    expect(killed).toEqual([]);
  });

  it('stops the checkout’s own task without lsof', async () => {
    const identity = resolveCheckout(process.cwd());
    if (identity === undefined) throw new Error('tests run inside the checkout');
    const own = { ...task(7, 'running'), label: identity.taskLabel, path: identity.root };
    const { world, killed, clearRecord } = worldWithoutLsof([own]);
    const kill = world.pueue.kill.bind(world.pueue);
    world.pueue.kill = (id: number) => {
      kill(id);
      clearRecord();
    };
    const result = await runDevelopment(['stop'], world);
    expect(result).toMatchObject({ code: 0 });
    expect(result.output).toContain('stopped');
    expect(killed).toEqual([7]);
  });
});
