/**
 * Rules about the repository as a whole that no type or lint rule can hold: what may be depended
 * on, which module may pick a person's object, and where settings are read. Each one reads the
 * files Git knows, so a rule is checked on a new file before it is committed.
 *
 * @module repository-rules
 */

import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { MIGRATIONS } from '../packages/person-object/migrations/index.ts';
import { statementsThatDoNotAdd } from '../packages/person-object/src/migrations.ts';

const root = join(import.meta.dir, '..');

const listed = Bun.spawnSync(['git', 'ls-files', '--cached', '--others', '--exclude-standard'], {
  cwd: root,
});
/** Every file in the repository that Git tracks or would track, and that still exists. */
const files = listed.stdout
  .toString()
  .split('\n')
  .filter((path) => path !== '' && existsSync(join(root, path)));

const read = (path: string): string => readFileSync(join(root, path), 'utf8');

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The dependencies a manifest lists under `field`, as name and version pairs. */
function dependencies(path: string, field: string): Array<[string, string]> {
  const manifest: unknown = JSON.parse(read(path));
  const section = isRecord(manifest) ? manifest[field] : undefined;
  return isRecord(section)
    ? Object.entries(section).map(([name, version]) => [name, String(version)])
    : [];
}

const manifests = files.filter((path) => /(^|\/)package\.json$/.test(path));
const DEPENDENCY_FIELDS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
];
const everyDependency = manifests.flatMap((path) =>
  DEPENDENCY_FIELDS.flatMap((field) =>
    dependencies(path, field).map(([name, version]) => ({ path, field, name, version })),
  ),
);

const isTest = (path: string): boolean => /\.test\.ts$|\.workerd-suite\.ts$|\/testing\//.test(path);
/** The code that runs in the Worker and the browser: no tests, test helpers or build scripts. */
const sources = files.filter(
  (path) =>
    /^(applications\/barnegat\/(src\/|worker[^/]*\.ts$)|packages\/[^/]+\/(src|migrations)\/)/.test(
      path,
    ) &&
    /\.(ts|svelte)$/.test(path) &&
    !isTest(path),
);
/** What each source file imports, by specifier. */
const imports = (path: string): string[] =>
  [...read(path).matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((match) =>
    String(match[1]),
  );

describe('dependencies', () => {
  test('there are manifests and sources to check', () => {
    expect(manifests).toContain('package.json');
    expect(manifests).toContain('applications/barnegat/package.json');
    expect(sources.length).toBeGreaterThan(20);
  });

  test('are all pinned at an exact version', () => {
    const ranged = everyDependency.filter(
      ({ version }) =>
        version !== 'workspace:*' && !/^\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/.test(version),
    );
    expect(ranged).toEqual([]);
    expect(read('bunfig.toml')).toMatch(/^\s*exact\s*=\s*true\s*$/m);
    expect(read('package.json')).toMatch(/"packageManager": "bun@\d+\.\d+\.\d+"/);
  });

  test('are Svelte 5 on Velveteen, with Cinder, Backchannel and environmentalist', () => {
    const application = new Map([
      ...dependencies('applications/barnegat/package.json', 'dependencies'),
      ...dependencies('applications/barnegat/package.json', 'devDependencies'),
    ]);
    expect(application.get('svelte')).toMatch(/^5\./);
    for (const name of [
      'velveteen',
      'cinder',
      'backchannel',
      'backchannel-svelte',
      'environmentalist',
      'workerd-testing',
    ]) {
      expect(application.get(`@lostgradient/${name}`)).toMatch(/^\d+\.\d+\.\d+$/);
    }
  });

  test.each([
    'api-key-settings',
    'bureau',
    'memory',
    'chat',
    'storage-indexeddb',
    'bungalow',
    'storage-postgres',
    'node-host',
    'process-lease',
    'storage-neon',
    'storage-turso',
    'conversationalist',
  ])('do not include %s, which the architecture does not use', (unused) => {
    const found = everyDependency.filter(
      ({ name }) => name === unused || name.endsWith(`/${unused}`),
    );
    expect(found).toEqual([]);
  });

  test('include no React and nothing from Narrowleaf', () => {
    const found = everyDependency.filter(({ name }) =>
      /^(react|react-dom|@types\/react.*)$|narrowleaf/i.test(name),
    );
    expect(found).toEqual([]);
    const importing = files
      .filter((path) => /\.(ts|svelte)$/.test(path))
      .filter((path) =>
        imports(path).some((specifier) => /^react(-dom)?(\/|$)|narrowleaf/i.test(specifier)),
      );
    expect(importing).toEqual([]);
  });

  test('at run time are our own packages, plus the three packages they ask the application to bring', () => {
    // Svelte is a peer of Velveteen, Cinder and Backchannel's Svelte bindings; Zod of
    // environmentalist and Backchannel; TanStack Query of Backchannel's Svelte bindings.
    const brought = new Set(['svelte', 'zod', '@tanstack/svelte-query']);
    const runtime = manifests.flatMap((path) =>
      dependencies(path, 'dependencies').map(([name]) => name),
    );
    const others = runtime.filter(
      (name) => !/^@(lostgradient|barnegat)\//.test(name) && !brought.has(name),
    );
    expect(others).toEqual([]);
    expect(runtime).toContain('@lostgradient/environmentalist');

    const installed = join(root, 'applications/barnegat/node_modules/@lostgradient');
    const peers = new Set(
      readdirSync(installed).flatMap((name) =>
        dependencies(
          join('applications/barnegat/node_modules/@lostgradient', name, 'package.json'),
          'peerDependencies',
        ).map(([peer]) => peer),
      ),
    );
    for (const name of brought) expect(peers.has(name)).toBe(true);
  });
});

describe("a person's object", () => {
  const ROUTER = 'applications/barnegat/src/person-router.ts';
  const WORKER = 'applications/barnegat/src/server/worker.ts';

  test('is picked by the person router and by no other module', () => {
    const picking = sources.filter((path) =>
      /\b(idFromName|idFromString|newUniqueId|getByName)\s*\(/.test(read(path)),
    );
    expect(picking).toEqual([ROUTER]);
  });

  test('is reached only by handing the PEOPLE binding to the person router', () => {
    const reading = sources.filter((path) => /\.PEOPLE\b|\[['"]PEOPLE['"]\]/.test(read(path)));
    expect(reading).toEqual([WORKER]);
    const uses = read(WORKER).match(/.{0,27}\.PEOPLE\b/g) ?? [];
    expect(uses.length).toBeGreaterThan(0);
    for (const use of uses) expect(use).toEndWith('createPersonRouter(bindings.PEOPLE');
  });

  test('is named by the session and nothing else in the router', () => {
    const router = read(ROUTER);
    expect(router).toContain('people.idFromName(session.personId)');
    expect(router).not.toMatch(/headers|searchParams|formData|\.json\(\)|cookie/i);
  });
});

describe('settings', () => {
  const CONFIGURATIONS = [
    'applications/barnegat/src/environment-configuration.ts',
    'packages/person-object/src/environment-configuration.ts',
  ];

  test('are read through one module in each workspace that reads any', () => {
    const reading = sources.filter((path) =>
      imports(path).some((specifier) => specifier.startsWith('@lostgradient/environmentalist')),
    );
    expect(reading.toSorted()).toEqual(CONFIGURATIONS);
    expect(
      files.filter((path) => path.endsWith('/environment-configuration.ts')).toSorted(),
    ).toEqual(CONFIGURATIONS);
  });

  test('never come from the process or the build', () => {
    const reading = sources.filter((path) =>
      /\bprocess\.env\b|import\.meta\.env\b|\bBun\.env\b/.test(read(path)),
    );
    expect(reading).toEqual([]);
  });

  test('are read with no file system and no process', () => {
    for (const path of CONFIGURATIONS) {
      expect(
        imports(path).filter((specifier) => /^(node:|fs$|process$|bun$)/.test(specifier)),
      ).toEqual([]);
      expect(read(path)).toContain('createEnvironmentRecordSource');
    }
  });

  test.each(['packages/domain', 'packages/protocol'])('%s reads none', (workspace) => {
    expect(
      dependencies(`${workspace}/package.json`, 'dependencies').map(([name]) => name),
    ).not.toContain('@lostgradient/environmentalist');
  });
});

describe('a page', () => {
  test('is titled by its metadata: only the error page writes a title of its own', () => {
    // Velveteen doesn't title an error page. Anywhere else, a second title would sit beside the first.
    const titling = sources.filter(
      (path) => path.endsWith('.svelte') && /<svelte:head>[^]*?<title/.test(read(path)),
    );
    expect(titling).toEqual(['applications/barnegat/src/routes/+error.svelte']);
  });
});

describe('the workspace', () => {
  test('keeps Cloudflare out of the domain package', () => {
    const domain = sources.filter((path) => path.startsWith('packages/domain/'));
    expect(domain.length).toBeGreaterThan(0);
    for (const path of domain) {
      expect(
        imports(path).filter((specifier) => /^(cloudflare:|@cloudflare\/)/.test(specifier)),
      ).toEqual([]);
    }
    const names = DEPENDENCY_FIELDS.flatMap((field) =>
      dependencies('packages/domain/package.json', field),
    ).map(([name]) => name);
    expect(names.filter((name) => /cloudflare|wrangler|workerd/.test(name))).toEqual([]);
  });

  test('has one Wrangler configuration, beside the Worker entry, and none for another tool', () => {
    expect(files.filter((path) => /(^|\/)wrangler\.(jsonc?|toml)$/.test(path))).toEqual([
      'applications/barnegat/wrangler.jsonc',
    ]);
    expect(files.filter((path) => /(^|\/)(cf\.(jsonc?|toml|ya?ml|ts)|\.cf\/)/.test(path))).toEqual(
      [],
    );
    expect(files).toContain('applications/barnegat/worker.ts');
  });

  test('develops and deploys with Wrangler', () => {
    const development = dependencies('applications/barnegat/package.json', 'devDependencies').map(
      ([name]) => name,
    );
    expect(development).toContain('wrangler');
    expect(read('applications/barnegat/scripts/deploy.ts')).toContain("'wrangler'");
    expect(read('scripts/worktree/supervisor.ts')).toContain("'wrangler'");
    expect(read('package.json')).toContain(
      '"deploy": "bun applications/barnegat/scripts/deploy.ts"',
    );
  });

  test('deploys by command only: no workflow does it', () => {
    const workflows = files.filter((path) => path.startsWith('.github/workflows/'));
    expect(workflows.filter((path) => /deploy/i.test(read(path)))).toEqual([]);
  });

  test('puts each part where the architecture says it is', () => {
    for (const path of [
      'applications/barnegat/src/routes/+page.svelte',
      'applications/barnegat/src/routes/inbox/+page.svelte',
      'applications/barnegat/src/routes/inbox/+page.server.ts',
      'applications/barnegat/src/routes/+layout.svelte',
      'applications/barnegat/src/components/shell.svelte',
      'applications/barnegat/src/navigation/navigation.ts',
      'applications/barnegat/src/settings/sections.ts',
      'applications/barnegat/src/server/document.ts',
      'applications/barnegat/src/person-router.ts',
      'packages/protocol/src/catalog.ts',
      'packages/domain/src/ownership.ts',
      'packages/person-object/src/person.ts',
      'packages/person-object/src/operations.ts',
      'packages/person-object/migrations/0001-first-tables.ts',
    ]) {
      expect(files).toContain(path);
    }
    const exported = read('packages/person-object/src/index.ts');
    expect(exported).toMatch(/export \{[^}]*\bPerson\b[^}]*\} from '\.\/person\.ts'/);
    expect(exported).toContain("from './operations.ts'");
  });
});

describe('migrations', () => {
  // The Worker deployed before this one keeps answering against the same tables, and the
  // directory's migrations are applied before the new Worker goes out.
  const DIRECTORY = 'applications/barnegat/migrations/directory/';
  const PERSON_OBJECT = 'packages/person-object/migrations/';

  test('are kept in the two places a deploy runs them from', () => {
    const elsewhere = files.filter(
      (path) =>
        (path.endsWith('.sql') || /(^|\/)migrations\//.test(path)) &&
        !path.startsWith(DIRECTORY) &&
        !path.startsWith(PERSON_OBJECT),
    );
    expect(elsewhere).toEqual([]);
    const configuration = read('applications/barnegat/wrangler.jsonc');
    const directories = [...configuration.matchAll(/"migrations_dir":\s*"([^"]+)"/g)].map(
      (match) => match[1],
    );
    expect(directories.length).toBeGreaterThan(0);
    expect(new Set(directories)).toEqual(new Set(['migrations/directory']));
  });

  test("the directory's only add: every statement makes a table, an index or a column", () => {
    const migrations = files.filter((path) => path.startsWith(DIRECTORY));
    expect(migrations).toContain(`${DIRECTORY}0001_people.sql`);
    // Wrangler applies every SQL file here, so a file of another kind would be one nobody reads.
    expect(migrations.filter((path) => !path.endsWith('.sql'))).toEqual([]);
    const found = migrations.flatMap((path) =>
      statementsThatDoNotAdd(read(path)).map((statement) => ({ path, statement })),
    );
    expect(found).toEqual([]);
  });

  test("the person object's only add, and every file there is one it runs", () => {
    const found = MIGRATIONS.flatMap(({ name, statements }) =>
      statements.flatMap(statementsThatDoNotAdd).map((statement) => ({ name, statement })),
    );
    expect(found).toEqual([]);
    const written = files.filter(
      (path) => path.startsWith(PERSON_OBJECT) && path !== `${PERSON_OBJECT}index.ts`,
    );
    expect(written.length).toBe(MIGRATIONS.length);
    const index = read(`${PERSON_OBJECT}index.ts`);
    for (const path of written) {
      expect(index).toContain(`'./${path.slice(PERSON_OBJECT.length)}'`);
    }
  });
});
