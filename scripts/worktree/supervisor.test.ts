import { describe, expect, it } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { claimRecord } from './supervisor.ts';

function scratch() {
  const directory = mkdtempSync(join(tmpdir(), 'barnegat-claim-'));
  return { directory, path: join(directory, 'worktree-dev', 'instance.json') };
}

const mine = {
  pid: 101,
  url: 'http://127.0.0.1:6210',
  namedUrl: 'https://main.barnegat.localhost',
};
const theirs = { pid: 202, url: 'http://127.0.0.1:8787', namedUrl: 'http://127.0.0.1:8787' };

describe('claimRecord', () => {
  it('writes the record when nobody holds it', () => {
    const { directory, path } = scratch();
    try {
      expect(claimRecord(path, mine, () => true)).toBeUndefined();
      expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(mine);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('refuses, and leaves the record, while a live process holds it', () => {
    const { directory, path } = scratch();
    try {
      expect(claimRecord(path, theirs, () => true)).toBeUndefined();
      expect(claimRecord(path, mine, (pid) => pid === theirs.pid)).toEqual(theirs);
      expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(theirs);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('takes over a record whose process has exited, or that cannot be read', () => {
    const { directory, path } = scratch();
    try {
      expect(claimRecord(path, theirs, () => true)).toBeUndefined();
      expect(claimRecord(path, mine, () => false)).toBeUndefined();
      expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(mine);
      writeFileSync(path, 'not json');
      expect(claimRecord(path, theirs, () => true)).toBeUndefined();
      expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(theirs);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
