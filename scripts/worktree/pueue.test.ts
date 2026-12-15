import { describe, expect, it } from 'bun:test';
import {
  ownedTasks,
  parseStatus,
  Pueue,
  PueueUnavailable,
  secretNames,
  type Runner,
} from './pueue.ts';

const status = JSON.stringify({
  tasks: {
    '3': {
      id: 3,
      label: 'barnegat-dev-aaaaaaaa',
      path: '/work/one',
      group: 'barnegat-dev',
      status: { Done: { result: { Failed: 2 } } },
      envs: { SECRET_TOKEN: 'never-read' },
    },
    '1': {
      id: 1,
      label: 'barnegat-dev-aaaaaaaa',
      path: '/work/one',
      group: 'barnegat-dev',
      status: { Running: {} },
    },
    '2': {
      id: 2,
      label: 'barnegat-dev-aaaaaaaa',
      path: '/work/two',
      group: 'barnegat-dev',
      status: 'Locked',
    },
    '4': { id: 4, path: '/work/one', status: { Done: { result: 'Success' } } },
  },
  groups: { 'barnegat-dev': {} },
});

const missingPueue: Runner = () => ({ code: 127, stdout: '', stderr: 'not found' });

describe('parseStatus', () => {
  it('reduces each status variant and result, sorted by id, and keeps no environment', () => {
    const tasks = parseStatus(status);
    expect(tasks.map((task) => [task.id, task.state])).toEqual([
      [1, 'running'],
      [2, 'locked'],
      [3, 'done'],
      [4, 'done'],
    ]);
    expect(tasks[2]?.result).toEqual({ kind: 'failed', code: 2 });
    expect(tasks[3]?.result).toEqual({ kind: 'success' });
    expect(JSON.stringify(tasks)).not.toContain('never-read');
  });

  it('treats anything that is not a status document as an unavailable daemon', () => {
    expect(() => parseStatus('not json')).toThrow(PueueUnavailable);
    expect(() => parseStatus('{}')).toThrow(PueueUnavailable);
  });
});

describe('ownedTasks', () => {
  it('needs the label and the working directory to match', () => {
    const owned = ownedTasks(parseStatus(status), 'barnegat-dev-aaaaaaaa', '/work/one');
    expect(owned.map((task) => task.id)).toEqual([1, 3]);
  });
});

describe('Pueue.addTask', () => {
  it('unsets credential-named variables before pueue records the environment', () => {
    const calls: (readonly string[])[] = [];
    const runner: Runner = (command) => {
      calls.push(command);
      return { code: 0, stdout: '7\n', stderr: '' };
    };
    const id = new Pueue(runner).addTask({
      group: 'barnegat-dev',
      label: 'barnegat-dev-aaaaaaaa',
      workingDirectory: '/work/one',
      command: 'exec bun supervisor.ts',
      environment: {
        PATH: '/bin',
        ANTHROPIC_API_KEY: 'x',
        GITHUB_TOKEN: 'y',
        HOME: '/home',
      },
    });
    expect(id).toBe(7);
    expect(calls[0]?.slice(0, 6)).toEqual([
      'env',
      '-u',
      'ANTHROPIC_API_KEY',
      '-u',
      'GITHUB_TOKEN',
      'pueue',
    ]);
  });

  it('reports a missing pueue as unavailable', () => {
    expect(() => new Pueue(missingPueue).tasks()).toThrow(PueueUnavailable);
  });
});

describe('secretNames', () => {
  it('matches keys, tokens, secrets and passwords, and nothing else', () => {
    expect(
      secretNames({
        R2_ACCESS_KEY_ID: 'a',
        VAPID_PRIVATE_KEY: 'b',
        NPM_TOKEN: 'c',
        DATABASE_PASSWORD: 'd',
        PATH: 'e',
        SSH_AUTH_SOCK: 'f',
        UNSET_KEY: undefined,
      }),
    ).toEqual(['DATABASE_PASSWORD', 'NPM_TOKEN', 'R2_ACCESS_KEY_ID', 'VAPID_PRIVATE_KEY']);
  });
});
