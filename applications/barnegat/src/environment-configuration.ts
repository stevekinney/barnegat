// The Worker's settings, read from its bindings with no file system and no process. Every setting
// Barnegat reads goes through this schema, so secrets are marked once and redacted everywhere.
import type { Person } from '@barnegat/person-object';
import { publicOriginSchema } from '@barnegat/protocol';
import {
  createEnvironmentRecordSource,
  environmentalist,
  type Environment,
} from '@lostgradient/environmentalist';
import { z } from 'zod';

/** What `COMMIT` says when the build was not made from a pushed commit. */
export const UNRELEASED = 'unreleased';

export const environmentSchema = z.object({
  ENVIRONMENT: z.enum(['development', 'preview', 'production']).meta({
    description: 'Which deployment this Worker is: set per environment in wrangler.jsonc.',
  }),
  PUBLIC_ORIGIN: publicOriginSchema,
  COMMIT: z.union([z.literal(UNRELEASED), z.string().regex(/^[0-9a-f]{40}$/)]).meta({
    description:
      'The full hash of the commit this Worker was built from, written by the deploy command.',
  }),
});

export type BarnegatEnvironment = Environment<typeof environmentSchema>;

/** What the runtime hands the Worker on every request. */
export interface WorkerBindings {
  ASSETS: Fetcher;
  /** One object per person. Only the person router resolves one. */
  PEOPLE: DurableObjectNamespace<Person>;
  /** The people who can sign in. */
  DIRECTORY: D1Database;
  ENVIRONMENT: string;
  PUBLIC_ORIGIN: string;
  COMMIT: string;
}

function isBindingRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

/** The typed settings a schema reads out of a Worker's bindings. */
export function readSettings<Schema extends z.ZodObject>(
  schema: Schema,
  bindings: unknown,
): Environment<Schema> {
  if (!isBindingRecord(bindings)) {
    throw new TypeError('Expected the Worker bindings as the platform; none were passed.');
  }
  return environmentalist.sync({
    name: 'barnegat',
    schema,
    sources: [createEnvironmentRecordSource({ schema, environment: bindings }), 'defaults'],
    argv: [],
    coerce: false,
  });
}

const resolved = new WeakMap<object, BarnegatEnvironment>();

/**
 * The typed settings for a Worker's bindings, which Velveteen passes to a load as `platform`. A
 * binding record lives as long as its isolate, so each record is resolved once.
 */
export function resolveEnvironment(bindings: unknown): BarnegatEnvironment {
  if (!isBindingRecord(bindings)) {
    throw new TypeError('Expected the Worker bindings as the platform; none were passed.');
  }
  const cached = resolved.get(bindings);
  if (cached !== undefined) return cached;
  const environment = readSettings(environmentSchema, bindings);
  resolved.set(bindings, environment);
  return environment;
}

/** Whether search engines may index this deployment's public pages. Only production's. */
export function isIndexed(settings: BarnegatEnvironment): boolean {
  return settings.environment === 'production';
}
