#!/usr/bin/env bun
/**
 * Runs the browser tests in Playwright's own Chromium, headless.
 *
 *   bun run test:browser                    against this checkout's development server
 *   bun run test:browser <address>          against the application at that address
 *   bun run test:browser [<address>] …      anything else is passed to `playwright test`
 *
 * The tests sign in with the development sign-in, so the address must be a development server's.
 */
import { join } from 'node:path';
import { z } from 'zod';

const project = join(import.meta.dir, '..');
const passed = process.argv.slice(2);
const isAddress = (argument: string): boolean => /^https?:\/\//.test(argument);

const statusSchema = z.object({ state: z.string(), namedUrl: z.string().optional() });

/** The address of this checkout's own server, unless it is not running. */
function ownAddress(): string | undefined {
  const script = join(project, '../../scripts/worktree/dev.ts');
  const status = Bun.spawnSync(['bun', script, 'status', '--json'], { stderr: 'inherit' });
  const { state, namedUrl } = statusSchema.parse(JSON.parse(status.stdout.toString()));
  if (state === 'ready') return namedUrl;
  console.error(
    `This checkout's development server is ${state}. Start it with "bun run dev", or name an address: bun run test:browser https://…`,
  );
  return undefined;
}

const address = passed.find(isAddress) ?? ownAddress();
if (address === undefined) process.exit(1);
const run = Bun.spawn(
  ['bunx', 'playwright', 'test', ...passed.filter((argument) => !isAddress(argument))],
  {
    cwd: project,
    stdio: ['inherit', 'inherit', 'inherit'],
    env: { ...process.env, APPLICATION_ADDRESS: address },
  },
);
process.exit(await run.exited);
