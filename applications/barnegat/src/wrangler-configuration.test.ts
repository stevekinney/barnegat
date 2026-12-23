// Reads the Wrangler configuration the way Wrangler does, one environment at a time, so what is
// checked is what an environment ends up with after inheritance and not only what the file says.
import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { unstable_readConfig } from 'wrangler';

import { project } from '../scripts/build-worker.ts';
import { environmentSchema } from './environment-configuration.ts';

const read = (environment?: string) =>
  unstable_readConfig({ config: join(project, 'wrangler.jsonc'), env: environment });

const development = read();
const preview = read('preview');
const production = read('production');
const environments = [
  ['development', development],
  ['preview', preview],
  ['production', production],
] as const;

describe.each(environments)('the %s environment', (name, configuration) => {
  test('binds PEOPLE to the Person class, kept in SQLite', () => {
    expect(configuration.durable_objects.bindings).toEqual([
      { name: 'PEOPLE', class_name: 'Person' },
    ]);
    expect(configuration.migrations).toEqual([{ tag: 'v1', new_sqlite_classes: ['Person'] }]);
  });

  test('binds DIRECTORY to a D1 database with its migrations', () => {
    expect(configuration.d1_databases).toHaveLength(1);
    const [directory] = configuration.d1_databases;
    expect(directory?.binding).toBe('DIRECTORY');
    expect(directory?.migrations_dir).toBe('migrations/directory');
    expect(existsSync(join(project, 'migrations/directory/0001_people.sql'))).toBe(true);
  });

  test('binds ASSETS to Static Assets', () => {
    expect(configuration.assets?.binding).toBe('ASSETS');
  });

  test('has the bindings this issue needs and no others', () => {
    expect(configuration.r2_buckets).toEqual([]);
    expect(configuration.kv_namespaces).toEqual([]);
    expect(configuration.queues.producers ?? []).toEqual([]);
    expect(configuration.services ?? []).toEqual([]);
    expect(configuration.ai).toBeUndefined();
  });

  test('keeps its logs, which carry each request id', () => {
    expect(configuration.observability).toMatchObject({ enabled: true, logs: { enabled: true } });
  });

  test('sets every setting the Worker reads, and they pass its schema', () => {
    expect(Object.keys(configuration.vars).toSorted()).toEqual([
      'COMMIT',
      'ENVIRONMENT',
      'PUBLIC_ORIGIN',
    ]);
    expect(configuration.vars['ENVIRONMENT']).toBe(name);
    expect(environmentSchema.safeParse(configuration.vars).success).toBe(true);
  });

  test('serves the Worker entry in this application', () => {
    expect(configuration.main).toBe(join(project, 'worker.development.ts'));
    expect(configuration.compatibility_flags).toContain('nodejs_compat');
  });
});

describe('the environments', () => {
  test('are three Workers with three names', () => {
    expect(environments.map(([, configuration]) => configuration.name)).toEqual([
      'barnegat-development',
      'barnegat-preview',
      'barnegat',
    ]);
  });

  test('each have a directory database of their own', () => {
    const databases = environments.map(([, configuration]) => configuration.d1_databases[0]);
    expect(new Set(databases.map((database) => database?.database_id)).size).toBe(3);
    expect(databases.map((database) => database?.database_name)).toEqual([
      'barnegat-directory-development',
      'barnegat-directory-preview',
      'barnegat-directory',
    ]);
  });

  test('production answers only at its own domain', () => {
    expect(production.workers_dev).toBe(false);
    expect(production.preview_urls).toBe(false);
    expect(production.routes).toEqual([
      { pattern: 'barnegat.lostgradient.com', custom_domain: true },
    ]);
    expect(production.vars['PUBLIC_ORIGIN']).toBe('https://barnegat.lostgradient.com');
  });

  test('preview keeps its workers.dev address and has no domain', () => {
    expect(preview.workers_dev).toBe(true);
    expect(preview.routes).toBeUndefined();
    expect(preview.vars['PUBLIC_ORIGIN']).toEqual(
      expect.stringMatching(/^https:\/\/barnegat-preview\.[a-z0-9-]+\.workers\.dev$/),
    );
  });

  test('development is never deployed, so it has no address', () => {
    expect(development.workers_dev).toBe(false);
    expect(development.routes).toBeUndefined();
  });
});
