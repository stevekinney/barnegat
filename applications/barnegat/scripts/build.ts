// Builds the production Worker into `dist/`: the bundled Worker, the public files at the paths the
// manifest serves them from, and a Wrangler configuration with relative paths. This follows the
// "Package a Worker for Wrangler" recipe in Velveteen's README. Deploy with
// `wrangler deploy --config dist/wrangler.json`.
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { buildProduction } from '@lostgradient/velveteen/build';
import { parse } from 'jsonc-parser';
import { z } from 'zod';

const project = join(import.meta.dir, '..');
const artifact = join(project, 'dist');

const generation = await buildProduction({
  projectDirectory: project,
  routesDirectory: join(project, 'src/routes'),
  outputDirectory: join(project, '.velveteen/production'),
  mode: 'production',
  // Server code runs in workerd. Velveteen resolves it with the `bun` condition, so name the
  // Workers conditions too; a package that lists them first then resolves to its Workers build.
  serverConditions: ['workerd', 'worker'],
});

// The generated registry imports server files by relative path, so the entry is bundled from
// inside the generation.
const entry = join(generation.directory, 'worker.ts');
await cp(join(project, 'worker.ts'), entry);
await rm(artifact, { recursive: true, force: true });
const bundle = await Bun.build({
  entrypoints: [entry],
  outdir: join(artifact, 'worker'),
  target: 'node',
  format: 'esm',
  // The conditions `velveteen dev` gives its Worker bundle, so packages resolve to their Workers
  // build in production as they do in development.
  conditions: ['workerd', 'worker'],
  external: ['node:*', 'cloudflare:*'],
});
if (!bundle.success) throw new AggregateError(bundle.logs, 'The Worker bundle failed.');

const { assets } = z
  .object({ assets: z.array(z.object({ file: z.string(), url: z.string() })) })
  .parse(JSON.parse(await readFile(join(generation.directory, 'manifest.json'), 'utf8')));
for (const asset of assets) {
  const destination = join(artifact, 'public', asset.url);
  await mkdir(dirname(destination), { recursive: true });
  await cp(join(generation.directory, asset.file), destination);
}

// Start from the source configuration so bindings and environments are written once.
const source = z
  .record(z.string(), z.unknown())
  .parse(parse(await readFile(join(project, 'wrangler.jsonc'), 'utf8')));
delete source['$schema'];
await writeFile(
  join(artifact, 'wrangler.json'),
  `${JSON.stringify(
    {
      ...source,
      main: 'worker/worker.js',
      assets: { directory: 'public', binding: 'ASSETS' },
      no_bundle: true,
    },
    null,
    2,
  )}\n`,
);
console.info(`Built the Worker into ${artifact}`);
