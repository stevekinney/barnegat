import { describe, expect, test } from 'bun:test';

import {
  DeployError,
  HEALTH_ATTEMPTS,
  HEALTH_INTERVAL_MILLISECONDS,
  deploy,
  deployCommands,
  isDeployEnvironment,
  type CommandResult,
  type DeployEnvironment,
  type DeployTools,
} from './deploy.ts';

const COMMIT = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const ORIGINS = {
  production: 'https://tasks.example.test',
  preview: 'https://preview.example.test',
} as const;

interface World {
  /** What `git status --porcelain` prints. */
  changes?: string;
  head?: string;
  /** The commit at `origin/main`. */
  main?: string;
  /** What `git branch --remotes --contains` prints. */
  branches?: string;
  /** The first command starting with this fails. */
  failing?: string;
  /** What the health check answers, one answer for each ask. The last one repeats. */
  health?: Array<Response | Error>;
}

const healthy = (commit: string, environment: DeployEnvironment): Response =>
  Response.json({ status: 'ok', commit, environment });

/** A machine that does nothing but answer, and remembers what it was asked. */
function machine(world: World = {}) {
  const commands: string[] = [];
  const reports: string[] = [];
  const waits: number[] = [];
  const asked: string[] = [];
  const answers = new Map<string, string>([
    ['git status --porcelain', world.changes ?? ''],
    ['git rev-parse HEAD', `${world.head ?? COMMIT}\n`],
    ['git fetch origin', ''],
    ['git rev-parse origin/main', `${world.main ?? COMMIT}\n`],
    [
      `git branch --remotes --contains ${world.head ?? COMMIT}`,
      world.branches ?? '  origin/steve/a-branch\n',
    ],
  ]);
  const tools: DeployTools = {
    run(command): Promise<CommandResult> {
      const line = command.join(' ');
      commands.push(line);
      if (world.failing !== undefined && line.startsWith(world.failing)) {
        return Promise.resolve({ exitCode: 1, output: '' });
      }
      return Promise.resolve({ exitCode: 0, output: answers.get(line) ?? '' });
    },
    publicOrigin: (environment) => Promise.resolve(ORIGINS[environment]),
    fetch(address) {
      asked.push(address);
      const answer = world.health?.[Math.min(asked.length, world.health.length) - 1];
      if (answer instanceof Error) return Promise.reject(answer);
      // A response's body is read once, so each ask gets its own copy.
      return Promise.resolve(
        answer?.clone() ?? healthy(world.head ?? COMMIT, environmentOf(address)),
      );
    },
    wait(milliseconds) {
      waits.push(milliseconds);
      return Promise.resolve();
    },
    report(line) {
      reports.push(line);
    },
  };
  return { tools, commands, reports, waits, asked };
}

const environmentOf = (address: string): DeployEnvironment =>
  address.startsWith(ORIGINS.preview) ? 'preview' : 'production';

const CHECKS = ['git status --porcelain', 'git rev-parse HEAD', 'git fetch origin'];
const afterChecks = (commands: string[]) => commands.filter((line) => !line.startsWith('git '));

describe('a deploy', () => {
  test.each([
    ['production', 'git rev-parse origin/main'],
    ['preview', `git branch --remotes --contains ${COMMIT}`],
  ] as const)(
    'to %s checks, installs, builds, migrates, deploys and confirms, in that order',
    async (environment, pushed) => {
      const { tools, commands, asked, reports, waits } = machine();
      const result = await deploy(environment, tools);
      expect(commands).toEqual([
        ...CHECKS,
        pushed,
        'bun install --frozen-lockfile',
        `bun scripts/build.ts --commit ${COMMIT}`,
        `bun x wrangler d1 migrations apply DIRECTORY --remote --config wrangler.jsonc --env ${environment}`,
        `bun x wrangler deploy --config dist/wrangler.json --env ${environment}`,
      ]);
      expect(asked).toEqual([`${ORIGINS[environment]}/health`]);
      expect(waits).toEqual([]);
      expect(result).toEqual({
        environment,
        commit: COMMIT,
        address: `${ORIGINS[environment]}/health`,
      });
      expect(reports.at(-1)).toBe(`${ORIGINS[environment]}/health reports ${COMMIT}.`);
    },
  );

  test('run again for the same commit does the same again', async () => {
    const { tools, commands } = machine();
    await deploy('preview', tools);
    const once = [...commands];
    await deploy('preview', tools);
    expect(commands).toEqual([...once, ...once]);
  });

  test('deploys each environment only with its own name', () => {
    for (const environment of ['production', 'preview'] as const) {
      const other = environment === 'production' ? 'preview' : 'production';
      const commands = deployCommands(environment, COMMIT).map((command) => command.join(' '));
      expect(commands.filter((line) => line.includes(`--env ${environment}`))).toHaveLength(2);
      expect(commands.some((line) => line.includes(other))).toBe(false);
    }
  });
});

describe('a deploy is refused, and runs nothing more,', () => {
  const refusals: Array<[string, DeployEnvironment, World, RegExp, string[]]> = [
    [
      'from a tree with a changed file',
      'production',
      { changes: ' M worker.ts\n' },
      /changes that are not committed/,
      ['git status --porcelain'],
    ],
    [
      'from a tree with a file Git does not know',
      'preview',
      { changes: '?? notes.txt\n' },
      /changes that are not committed/,
      ['git status --porcelain'],
    ],
    [
      'to production from a commit that is not at origin/main',
      'production',
      { main: OTHER },
      new RegExp(`origin/main, which is ${OTHER}`),
      [...CHECKS, 'git rev-parse origin/main'],
    ],
    [
      'to preview from a commit on no pushed branch',
      'preview',
      { branches: '' },
      /is not pushed/,
      [...CHECKS, `git branch --remotes --contains ${COMMIT}`],
    ],
    [
      'when the commit cannot be read',
      'preview',
      { head: 'HEAD' },
      /Could not read the commit/,
      ['git status --porcelain', 'git rev-parse HEAD'],
    ],
    [
      'when origin cannot be reached',
      'production',
      { failing: 'git fetch' },
      /Could not fetch from origin/,
      CHECKS,
    ],
  ];

  test.each(refusals)('%s', async (_label, environment, world, message, ran) => {
    const { tools, commands, asked } = machine(world);
    const failure = await deploy(environment, tools).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(DeployError);
    expect(String(failure)).toMatch(message);
    expect(commands).toEqual(ran);
    expect(asked).toEqual([]);
  });
});

describe('a deploy stops at the step that fails:', () => {
  test.each([
    ['the install', 'bun install', /Could not install the packages/, 0],
    ['the build', 'bun scripts/build.ts', /Could not build the Worker/, 1],
    [
      'the migrations',
      'bun x wrangler d1 migrations',
      /Could not apply the DIRECTORY migrations/,
      2,
    ],
    ['the upload', 'bun x wrangler deploy', /Could not deploy the Worker/, 3],
  ])('%s', async (_label, failing, message, completed) => {
    const { tools, commands, asked } = machine({ failing });
    const failure = await deploy('production', tools).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(DeployError);
    expect(String(failure)).toMatch(message);
    // The failing step ran, the ones before it finished, and nothing after it started.
    expect(afterChecks(commands)).toHaveLength(completed + 1);
    expect(asked).toEqual([]);
  });
});

describe('the health check', () => {
  test('is asked again until it reports the commit', async () => {
    const { tools, asked, waits } = machine({
      health: [
        new Error('The name does not resolve yet'),
        new Response('Not here', { status: 404 }),
        healthy(OTHER, 'production'),
        healthy(COMMIT, 'production'),
      ],
    });
    await deploy('production', tools);
    expect(asked).toHaveLength(4);
    expect(waits).toEqual([
      HEALTH_INTERVAL_MILLISECONDS,
      HEALTH_INTERVAL_MILLISECONDS,
      HEALTH_INTERVAL_MILLISECONDS,
    ]);
  });

  test.each([
    [
      'another commit',
      [healthy(OTHER, 'production')],
      new RegExp(`last answer was commit ${OTHER}`),
    ],
    ['an error page', [new Response('Refused', { status: 503 })], /last answer was status 503/],
    ['a page that is not the health check', [new Response('<html>')], /last answer was status 200/],
    [
      'nothing',
      [new Error('The connection was refused')],
      /last answer was The connection was refused/,
    ],
  ])('that only ever answers %s fails the deploy', async (_label, health, message) => {
    const { tools, asked, waits, reports } = machine({ health });
    const failure = await deploy('production', tools).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(DeployError);
    expect(String(failure)).toMatch(message);
    expect(String(failure)).toContain(`did not report commit ${COMMIT}`);
    expect(asked).toHaveLength(HEALTH_ATTEMPTS);
    expect(waits).toHaveLength(HEALTH_ATTEMPTS - 1);
    expect(reports.some((line) => line.includes('reports'))).toBe(false);
  });

  test('answered by another environment fails the deploy at once', async () => {
    const { tools, asked } = machine({ health: [healthy(COMMIT, 'production')] });
    const failure = await deploy('preview', tools).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(DeployError);
    expect(String(failure)).toContain('is the production environment, not preview');
    expect(asked).toHaveLength(1);
  });
});

test('only production and preview are environments to deploy', () => {
  expect(isDeployEnvironment('production')).toBe(true);
  expect(isDeployEnvironment('preview')).toBe(true);
  for (const name of ['development', 'Production', '', '--env']) {
    expect(isDeployEnvironment(name)).toBe(false);
  }
});
