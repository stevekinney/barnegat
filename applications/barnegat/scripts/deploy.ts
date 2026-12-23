// Deploys one environment of the Worker, and proves that what answers is what was deployed.
//
//   bun run deploy            production, from the commit at `origin/main`
//   bun run deploy preview    the preview environment, from any pushed commit
//
// In order: the working tree is clean, the commit is pushed, the packages in its `bun.lock` are
// installed, the Worker is built with that commit, the environment's `DIRECTORY` migrations are
// applied, the Worker is deployed, and its health check reports that commit. Any step that fails
// stops the deploy, and nothing after it runs. Migrations only add, so the Worker already deployed
// keeps working against the new schema while the new one goes out.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';

import { project } from './build-worker.ts';

export const ENVIRONMENTS = ['production', 'preview'] as const;
export type DeployEnvironment = (typeof ENVIRONMENTS)[number];

/** How many times the health check is asked before the deploy is called failed. */
export const HEALTH_ATTEMPTS = 60;
/**
 * How long to wait between asks. Together with the attempts this allows five minutes, which is
 * what a first deploy needs: its custom domain answers only once its certificate is issued.
 */
export const HEALTH_INTERVAL_MILLISECONDS = 5000;

export interface CommandResult {
  exitCode: number;
  /** What the command wrote to standard output. */
  output: string;
}

/** Everything the deploy touches outside itself, so a test can stand in for each part. */
export interface DeployTools {
  /** Runs a command in the application's directory, showing what it prints. */
  run(command: readonly string[]): Promise<CommandResult>;
  /** The public origin the built configuration gives an environment. */
  publicOrigin(environment: DeployEnvironment): Promise<string>;
  fetch(address: string): Promise<Response>;
  wait(milliseconds: number): Promise<void>;
  report(line: string): void;
}

export interface Deployed {
  environment: DeployEnvironment;
  commit: string;
  /** The health check that reported the commit. */
  address: string;
}

/** A deploy that stopped, and why. */
export class DeployError extends Error {
  override name = 'DeployError';
}

export function isDeployEnvironment(value: string): value is DeployEnvironment {
  return ENVIRONMENTS.some((environment) => environment === value);
}

const commitSchema = z.string().regex(/^[0-9a-f]{40}$/);
const healthSchema = z.object({ commit: z.string(), environment: z.string() });

const wrangler = (...parts: string[]): string[] => ['bun', 'x', 'wrangler', ...parts];

/** The commands a deploy of `commit` to `environment` runs after its checks, in order. */
export function deployCommands(environment: DeployEnvironment, commit: string): string[][] {
  const configuration = ['--config', 'wrangler.jsonc'];
  const target = ['--env', environment];
  return [
    // Git doesn't see `node_modules`, so a clean tree can still hold another commit's packages.
    ['bun', 'install', '--frozen-lockfile'],
    ['bun', 'scripts/build.ts', '--commit', commit],
    // The source configuration names where the migrations are. The built one carries none.
    wrangler('d1', 'migrations', 'apply', 'DIRECTORY', '--remote', ...configuration, ...target),
    wrangler('deploy', '--config', 'dist/wrangler.json', ...target),
  ];
}

async function read(tools: DeployTools, command: readonly string[], what: string): Promise<string> {
  const result = await tools.run(command);
  if (result.exitCode !== 0) {
    throw new DeployError(`Could not ${what}: \`${command.join(' ')}\` exited ${result.exitCode}.`);
  }
  return result.output.trim();
}

/** The commit to deploy, once the tree is clean and the commit is where the environment needs it. */
async function pushedCommit(environment: DeployEnvironment, tools: DeployTools): Promise<string> {
  const changes = await read(tools, ['git', 'status', '--porcelain'], 'read the working tree');
  if (changes !== '') {
    throw new DeployError(
      'The working tree has changes that are not committed. Commit or remove them, then deploy.',
    );
  }
  const head = commitSchema.safeParse(
    await read(tools, ['git', 'rev-parse', 'HEAD'], 'read the commit'),
  );
  if (!head.success) throw new DeployError('Could not read the commit to deploy.');
  const commit = head.data;

  await read(tools, ['git', 'fetch', 'origin'], 'fetch from origin');
  if (environment === 'production') {
    const main = await read(tools, ['git', 'rev-parse', 'origin/main'], 'read origin/main');
    if (main !== commit) {
      throw new DeployError(
        `Production deploys the commit at origin/main, which is ${main}. This checkout is at ${commit}. Push it to main first.`,
      );
    }
    return commit;
  }
  const branches = await read(
    tools,
    ['git', 'branch', '--remotes', '--contains', commit],
    'find the commit on origin',
  );
  if (branches === '') {
    throw new DeployError(`Commit ${commit} is not pushed. Push its branch, then deploy.`);
  }
  return commit;
}

/** Asks the health check until it reports `commit`, and fails with what it said last if it never does. */
async function confirmHealth(deployed: Deployed, tools: DeployTools): Promise<void> {
  let last = 'no answer';
  for (let attempt = 1; attempt <= HEALTH_ATTEMPTS; attempt += 1) {
    try {
      const response = await tools.fetch(deployed.address);
      const health = healthSchema.safeParse(await response.json().catch(() => undefined));
      if (!response.ok || !health.success) {
        last = `status ${response.status}`;
      } else if (health.data.environment !== deployed.environment) {
        // Another environment answering here will never become this one.
        throw new DeployError(
          `${deployed.address} is the ${health.data.environment} environment, not ${deployed.environment}.`,
        );
      } else if (health.data.commit === deployed.commit) {
        return;
      } else {
        last = `commit ${health.data.commit}`;
      }
    } catch (error) {
      if (error instanceof DeployError) throw error;
      last = error instanceof Error ? error.message : 'no answer';
    }
    if (attempt < HEALTH_ATTEMPTS) await tools.wait(HEALTH_INTERVAL_MILLISECONDS);
  }
  throw new DeployError(
    `${deployed.address} did not report commit ${deployed.commit} after ${HEALTH_ATTEMPTS} tries. The last answer was ${last}.`,
  );
}

export async function deploy(
  environment: DeployEnvironment,
  tools: DeployTools,
): Promise<Deployed> {
  const commit = await pushedCommit(environment, tools);
  tools.report(`Deploying ${commit} to ${environment}.`);
  const [install, build, migrate, upload] = deployCommands(environment, commit);
  if (
    install === undefined ||
    build === undefined ||
    migrate === undefined ||
    upload === undefined
  ) {
    throw new DeployError('The deploy has no commands to run.');
  }
  await read(tools, install, 'install the packages in bun.lock');
  await read(tools, build, 'build the Worker');
  await read(tools, migrate, 'apply the DIRECTORY migrations');
  await read(tools, upload, 'deploy the Worker');
  const origin = await tools.publicOrigin(environment);
  const deployed = { environment, commit, address: `${origin}/health` };
  await confirmHealth(deployed, tools);
  tools.report(`${deployed.address} reports ${commit}.`);
  return deployed;
}

const builtConfiguration = z.object({
  env: z.record(z.string(), z.object({ vars: z.object({ PUBLIC_ORIGIN: z.url() }) })),
});

/** The real tools: commands run in the application's directory, and the network is the network. */
export const machineTools: DeployTools = {
  async run(command) {
    const child = Bun.spawn([...command], {
      cwd: project,
      stdout: 'pipe',
      stderr: 'inherit',
      // Wrangler asks before it applies a migration unless it is told nobody is there to answer.
      env: { ...process.env, CI: 'true' },
    });
    let output = '';
    const decoder = new TextDecoder();
    for await (const chunk of child.stdout) {
      const text = decoder.decode(chunk, { stream: true });
      output += text;
      // Git's answers are read; a build's or Wrangler's are for the person deploying.
      if (command[0] !== 'git') process.stdout.write(text);
    }
    return { exitCode: await child.exited, output };
  },
  async publicOrigin(environment) {
    const configuration = builtConfiguration.parse(
      JSON.parse(await readFile(join(project, 'dist', 'wrangler.json'), 'utf8')),
    );
    const origin = configuration.env[environment]?.vars.PUBLIC_ORIGIN;
    if (origin === undefined) throw new DeployError(`No ${environment} environment was built.`);
    return origin;
  },
  fetch: (address) =>
    fetch(address, { cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(10_000) }),
  wait: (milliseconds) => Bun.sleep(milliseconds),
  report: (line) => {
    console.info(line);
  },
};

if (import.meta.main) {
  const [name = 'production', ...extra] = process.argv.slice(2);
  if (extra.length > 0 || !isDeployEnvironment(name)) {
    console.error(`Usage: bun run deploy [${ENVIRONMENTS.join(' | ')}]`);
    process.exit(2);
  }
  try {
    await deploy(name, machineTools);
  } catch (error) {
    if (!(error instanceof DeployError)) throw error;
    console.error(error.message);
    process.exit(1);
  }
}
