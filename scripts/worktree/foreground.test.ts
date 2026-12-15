import { describe, expect, it } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { identityFor } from './checkout.ts';
import { parseRecord, stateOf } from './dev.ts';
import { runForeground } from './foreground.ts';

function scratchIdentity() {
  const root = mkdtempSync(join(tmpdir(), 'barnegat-foreground-'));
  return { root, identity: identityFor(root, 'main') };
}

describe('runForeground', () => {
  it('records the server while it runs, so status calls it external, and removes the record after', async () => {
    const { root, identity } = scratchIdentity();
    try {
      // The child reads the record while it runs and prints it, so the test sees it mid-run.
      const script = `console.log(require('node:fs').readFileSync(${JSON.stringify(identity.recordPath)}, 'utf8'))`;
      const output = join(root, 'seen.txt');
      const status = await runForeground({
        identity,
        port: 8787,
        cwd: root,
        command: ['/bin/sh', '-c', `${process.execPath} -e ${JSON.stringify(script)} > ${output}`],
      });
      expect(status).toBe(0);
      const seen = parseRecord(readFileSync(output, 'utf8'));
      expect(seen).toEqual({
        pid: process.pid,
        url: 'http://127.0.0.1:8787',
        namedUrl: 'http://127.0.0.1:8787',
      });
      if (seen === undefined) throw new Error('no record');
      expect(stateOf({ owned: [], live: [], server: seen }).state).toBe('external');
      expect(existsSync(identity.recordPath)).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('refuses while another recorded server of this checkout runs, and leaves its record', async () => {
    const { root, identity } = scratchIdentity();
    try {
      mkdirSync(dirname(identity.recordPath), { recursive: true });
      const theirs = `${JSON.stringify({ pid: process.pid, url: 'http://127.0.0.1:6210', namedUrl: 'https://main.barnegat.localhost' })}\n`;
      writeFileSync(identity.recordPath, theirs);
      const status = await runForeground({
        identity,
        port: 8787,
        cwd: root,
        command: ['/usr/bin/true'],
      });
      expect(status).toBe(1);
      expect(readFileSync(identity.recordPath, 'utf8')).toBe(theirs);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
