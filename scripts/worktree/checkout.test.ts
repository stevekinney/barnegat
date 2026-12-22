import { describe, expect, it } from 'bun:test';
import {
  branchSlug,
  identityFor,
  PORT_BASE,
  PORT_SPAN,
  portForPath,
  taskLabelFor,
} from './checkout.ts';
import { DataDirectoryError, dataDirectory, launchCommand, migrateCommand } from './supervisor.ts';

describe('branchSlug', () => {
  it('keeps a branch that is already a DNS label', () => {
    expect(branchSlug('main')).toBe('main');
    expect(branchSlug('fix-the-thing')).toBe('fix-the-thing');
  });

  it('adds a hash to a branch whose slashes or capitals it changed', () => {
    expect(branchSlug('steve/development-stack')).toMatch(/^steve-development-stack-[0-9a-f]{6}$/);
    expect(branchSlug('Main')).toMatch(/^main-[0-9a-f]{6}$/);
  });

  it('never gives two branches one address, whatever they normalize to', () => {
    const pairs = [
      ['feature/foo', 'feature-foo'],
      ['Feature', 'feature'],
      ['a--b', 'a-b'],
    ] as const;
    for (const [first, second] of pairs) expect(branchSlug(first)).not.toBe(branchSlug(second));
  });

  it('adds a hash when it had to drop characters, so two branches never share an address', () => {
    const first = branchSlug('fix_the_thing');
    const second = branchSlug('fix.the.thing');
    expect(first).toMatch(/^fix-the-thing-[0-9a-f]{6}$/);
    expect(second).toMatch(/^fix-the-thing-[0-9a-f]{6}$/);
    expect(first).not.toBe(second);
  });

  it('stays within one DNS label', () => {
    const slug = branchSlug(`feature/${'a'.repeat(80)}`);
    expect(slug.length).toBeLessThanOrEqual(63);
    expect(slug).toMatch(/^[a-z0-9-]+$/);
    expect(branchSlug('///')).toMatch(/^checkout-[0-9a-f]{6}$/);
  });
});

describe('identityFor', () => {
  it('names the address from the branch and the port and label from the path', () => {
    const identity = identityFor('/work/barnegat', 'steve/development-stack');
    const slug = branchSlug('steve/development-stack');
    expect(identity.hostname).toBe(`${slug}.barnegat.localhost`);
    expect(identity.portlessName).toBe(`${slug}.barnegat`);
    expect(identity.port).toBe(portForPath('/work/barnegat'));
    expect(identity.taskLabel).toBe(taskLabelFor('/work/barnegat'));
    expect(identity.taskLabel).toMatch(/^barnegat-dev-[0-9a-f]{8}$/);
    expect(identity.recordPath).toBe('/work/barnegat/tmp/worktree-dev/instance.json');
  });

  it('gives two checkouts of one branch different ports and labels', () => {
    const first = identityFor('/work/one', 'main');
    const second = identityFor('/work/two', 'main');
    expect(first.port).not.toBe(second.port);
    expect(first.taskLabel).not.toBe(second.taskLabel);
  });

  it('keeps every port inside the documented range', () => {
    for (let index = 0; index < 500; index += 1) {
      const port = portForPath(`/Users/someone/.agent-worktrees/claude/barnegat-${index}`);
      expect(port).toBeGreaterThanOrEqual(PORT_BASE);
      expect(port).toBeLessThan(PORT_BASE + PORT_SPAN);
    }
  });
});

describe('launchCommand', () => {
  it('runs the development script behind Portless on the derived port, bound to loopback', () => {
    const identity = identityFor('/work/barnegat', 'main');
    const port = String(identity.port);
    expect(launchCommand(identity, '/bin/bun')).toEqual([
      '/work/barnegat/node_modules/.bin/portless',
      'main.barnegat',
      '--app-port',
      port,
      '/bin/bun',
      '/work/barnegat/applications/barnegat/node_modules/.bin/velveteen',
      'dev',
      '--port',
      port,
      '--ip',
      '127.0.0.1',
      '--',
      '--var',
      'PUBLIC_ORIGIN:https://main.barnegat.localhost',
    ]);
  });

  it("tells the Worker each checkout's own named address", () => {
    const identity = identityFor('/work/barnegat', 'steve/development-stack');
    expect(launchCommand(identity, '/bin/bun').at(-1)).toBe(
      `PUBLIC_ORIGIN:https://${identity.hostname}`,
    );
  });
});

describe('migrateCommand', () => {
  it("applies the DIRECTORY migrations to this checkout's local database, never a remote one", () => {
    const command = migrateCommand('/bin/bun');
    expect(command).toEqual([
      '/bin/bun',
      'x',
      'wrangler',
      'd1',
      'migrations',
      'apply',
      'DIRECTORY',
      '--local',
    ]);
    expect(command).not.toContain('--remote');
    expect(command).not.toContain('--env');
  });
});

describe('dataDirectory', () => {
  const identity = identityFor('/work/barnegat', 'main');

  it("leaves the records in the checkout's own state when nothing is configured", () => {
    expect(dataDirectory(identity, undefined)).toBeUndefined();
    expect(dataDirectory(identity, '')).toBeUndefined();
    expect(migrateCommand('/bin/bun')).not.toContain('--persist-to');
    expect(launchCommand(identity, '/bin/bun')).not.toContain('--persist-to');
  });

  it('keeps each branch in a folder of its own inside the configured directory', () => {
    expect(dataDirectory(identity, '/data/barnegat')).toBe('/data/barnegat/main');
    const worktree = identityFor('/work/barnegat-worktree', 'steve/development-stack');
    expect(dataDirectory(worktree, '/data/barnegat')).toBe(`/data/barnegat/${worktree.slug}`);
  });

  it('gives the migration and the server the same directory', () => {
    const directory = dataDirectory(identity, '/data/barnegat');
    expect(migrateCommand('/bin/bun', directory).slice(-2)).toEqual([
      '--persist-to',
      '/data/barnegat/main',
    ]);
    expect(launchCommand(identity, '/bin/bun', directory).slice(-2)).toEqual([
      '--persist-to',
      '/data/barnegat/main',
    ]);
  });

  it.each([
    ['a relative path', 'data'],
    ['the checkout itself', '/work/barnegat'],
    ['a folder in the checkout', '/work/barnegat/tmp/data'],
    ['a path that leaves the checkout and comes back', '/work/other/../barnegat/tmp'],
    ['a folder in the checkout whose name starts with two dots', '/work/barnegat/..data'],
  ])('refuses %s', (_label, configured) => {
    expect(() => dataDirectory(identity, configured)).toThrow(DataDirectoryError);
  });

  it('takes a sibling of the checkout whose name starts the same way', () => {
    expect(dataDirectory(identity, '/work/barnegat-data')).toBe('/work/barnegat-data/main');
  });
});
