// Builds a Worker into one directory: the bundled Worker, the public files at the paths the
// manifest serves them from, and a Wrangler configuration with relative paths. This follows the
// "Package a Worker for Wrangler" recipe in Velveteen's README.
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { buildProduction } from '@lostgradient/velveteen/build';
import { parse } from 'jsonc-parser';
import { z } from 'zod';

import { DEVELOPMENT_SEED_PATH } from '@barnegat/person-object/seed-captures';
import { DEVELOPMENT_SIGN_IN_MARKERS } from '../src/development-sign-in.ts';
import { UNRELEASED } from '../src/environment-configuration.ts';

export const project = join(import.meta.dir, '..');

/** The entry that is deployed. It has no way to sign in, and none to seed captures. */
export const PRODUCTION_ENTRY = 'worker.ts';
/** The entry `velveteen dev` serves, with the development sign-in and seeding. Tests build it too. */
export const DEVELOPMENT_ENTRY = 'worker.development.ts';

export interface BuildOptions {
  /** Which Worker entry to bundle. */
  entry?: typeof PRODUCTION_ENTRY | typeof DEVELOPMENT_ENTRY;
  /** Where the finished Worker goes. */
  artifact?: string;
  /** Where Velveteen writes its generation. */
  outputDirectory?: string;
  /** The commit the Worker reports from its health check. */
  commit?: string;
}

export interface BuiltWorker {
  artifact: string;
  /** The bundled Worker. */
  worker: string;
  /** The directory of public files. */
  assets: string;
  /** The Wrangler configuration to deploy with. */
  configuration: string;
}

const configurationSchema = z.record(z.string(), z.unknown());
const environmentsSchema = z.record(z.string(), configurationSchema);
const databasesSchema = z.array(configurationSchema);

/** One environment's part of the configuration, with the commit set and source-only keys gone. */
function prepared(section: Record<string, unknown>, commit: string): Record<string, unknown> {
  const result: Record<string, unknown> = { ...section };
  result['vars'] = { ...configurationSchema.parse(section['vars'] ?? {}), COMMIT: commit };
  if (section['d1_databases'] !== undefined) {
    // Migrations are applied from the source configuration; the artifact carries none.
    result['d1_databases'] = databasesSchema
      .parse(section['d1_databases'])
      .map(({ migrations_dir: _migrations, ...database }) => database);
  }
  return result;
}

/** The strings that `bundle` holds from code only development may have: its sign-in and seeding. */
export function developmentMarkersIn(bundle: string): string[] {
  return [...DEVELOPMENT_SIGN_IN_MARKERS, DEVELOPMENT_SEED_PATH].filter((marker) =>
    bundle.includes(marker),
  );
}

export async function buildWorker(options: BuildOptions = {}): Promise<BuiltWorker> {
  const entry = options.entry ?? PRODUCTION_ENTRY;
  const artifact = options.artifact ?? join(project, 'dist');
  const commit = options.commit ?? UNRELEASED;

  const generation = await buildProduction({
    projectDirectory: project,
    routesDirectory: join(project, 'src/routes'),
    outputDirectory: options.outputDirectory ?? join(project, '.velveteen/production'),
    mode: 'production',
    // Server code runs in workerd, so build it for Workers: packages resolve to their Workers build
    // through the `workerd` and `worker` export conditions.
    runtime: 'workers',
    // The editor's styles are for the capture sheet, so they load with it and not with every page.
    deferStylesheets: true,
  });

  await rm(artifact, { recursive: true, force: true });
  const bundle = await Bun.build({
    entrypoints: [join(project, entry)],
    outdir: join(artifact, 'worker'),
    naming: 'worker.js',
    target: 'node',
    format: 'esm',
    // The conditions `velveteen dev` gives its Worker bundle, so packages resolve to their Workers
    // build in production as they do in development.
    conditions: ['workerd', 'worker'],
    external: ['node:*', 'cloudflare:*'],
    plugins: [
      {
        // The entry imports the two generated modules as if they sat beside it, which is where
        // `velveteen dev` supplies them. Here they are in the generation.
        name: 'velveteen-generation',
        setup(build) {
          build.onResolve({ filter: /^\.\/velveteen-(?:manifest|registry)\.js$/ }, (resolving) => ({
            path: join(generation.directory, basename(resolving.path)),
          }));
        },
      },
    ],
  });
  if (!bundle.success) throw new AggregateError(bundle.logs, 'The Worker bundle failed.');
  const worker = join(artifact, 'worker', 'worker.js');

  if (entry === PRODUCTION_ENTRY) {
    const found = developmentMarkersIn(await readFile(worker, 'utf8'));
    if (found.length > 0) {
      throw new Error(
        `The production Worker contains development-only code (${found.join(', ')}). Only ${DEVELOPMENT_ENTRY} may import it.`,
      );
    }
  }

  const { assets } = z
    .object({ assets: z.array(z.object({ file: z.string(), url: z.string() })) })
    .parse(JSON.parse(await readFile(join(generation.directory, 'manifest.json'), 'utf8')));
  for (const asset of assets) {
    const destination = join(artifact, 'public', asset.url);
    await mkdir(dirname(destination), { recursive: true });
    await cp(join(generation.directory, asset.file), destination);
  }

  // Start from the source configuration so bindings and environments are written once.
  const source = configurationSchema.parse(
    parse(await readFile(join(project, 'wrangler.jsonc'), 'utf8')),
  );
  delete source['$schema'];
  const environments = Object.fromEntries(
    Object.entries(environmentsSchema.parse(source['env'] ?? {})).map(([name, section]) => [
      name,
      prepared(section, commit),
    ]),
  );
  const configuration = join(artifact, 'wrangler.json');
  await writeFile(
    configuration,
    `${JSON.stringify(
      {
        ...prepared(source, commit),
        env: environments,
        main: 'worker/worker.js',
        assets: { directory: 'public', binding: 'ASSETS' },
        no_bundle: true,
      },
      null,
      2,
    )}\n`,
  );
  return { artifact, worker, assets: join(artifact, 'public'), configuration };
}
