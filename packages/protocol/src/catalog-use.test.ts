// Checks how the rest of the repository uses the catalog: every operation is named in a test, and
// the pages and the tests take their operations from this package and nowhere else.
import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { OPERATION_NAMES, catalog } from './index.ts';

const root = join(import.meta.dir, '../../..');
const listed = Bun.spawnSync(['git', 'ls-files', '--cached', '--others', '--exclude-standard'], {
  cwd: root,
});
const files = listed.stdout
  .toString()
  .split('\n')
  .filter((path) => /\.(ts|svelte)$/.test(path) && existsSync(join(root, path)));
const read = (path: string): string => readFileSync(join(root, path), 'utf8');

const isTest = (path: string): boolean => /\.test\.ts$|\.workerd-suite\.ts$/.test(path);
const importsCatalog = (path: string): boolean => read(path).includes("from '@barnegat/protocol'");

describe('the catalog', () => {
  test('holds the operations this package names', () => {
    expect(Object.keys(catalog).toSorted()).toEqual([...OPERATION_NAMES].toSorted());
    expect(OPERATION_NAMES).toEqual(
      expect.arrayContaining([
        'inbox.capture',
        'inbox.get',
        'inbox.list',
        'settings.get',
        'settings.update',
        'changes.list',
      ]),
    );
  });

  test.each([...OPERATION_NAMES])('%s is named in a test outside this package', (name) => {
    const naming = files.filter(
      (path) =>
        isTest(path) && !path.startsWith('packages/protocol/') && read(path).includes(`'${name}'`),
    );
    expect(naming.length).toBeGreaterThan(0);
  });

  test('is what the pages take their operations from', () => {
    const pages = files.filter(
      (path) =>
        /^applications\/barnegat\/src\/(routes|browser|server)\//.test(path) && !isTest(path),
    );
    expect(pages.filter(importsCatalog).toSorted()).toEqual(
      expect.arrayContaining([
        'applications/barnegat/src/browser/catalog.ts',
        'applications/barnegat/src/browser/inbox-panel.svelte',
        'applications/barnegat/src/server/inbox-page.ts',
      ]),
    );
  });

  test('is what the tests take their operations from', () => {
    const tests = files.filter((path) => isTest(path) && !path.startsWith('packages/protocol/'));
    expect(tests.filter(importsCatalog).toSorted()).toEqual(
      expect.arrayContaining([
        'applications/barnegat/src/worker.integration.test.ts',
        'packages/person-object/src/catalog.integration.test.ts',
      ]),
    );
  });

  test('is the only place an operation is defined', () => {
    // Backchannel's `defineOperation` is called from the catalog's entries, in the person object.
    const defining = files.filter(
      (path) => !isTest(path) && /\bdefine(Operation|Subscription)\s*\(/.test(read(path)),
    );
    for (const path of defining) expect(path).toStartWith('packages/person-object/src/');
  });
});
