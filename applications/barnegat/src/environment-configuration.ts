// The Worker's settings, read from its bindings with no file system and no process. Every setting
// Barnegat reads goes through this schema, so secrets are marked once and redacted everywhere.
import {
  createEnvironmentRecordSource,
  environmentalist,
  type Environment,
} from '@lostgradient/environmentalist';
import { z } from 'zod';

export const environmentSchema = z.object({
  ENVIRONMENT: z.enum(['development', 'preview', 'production']).meta({
    description: 'Which deployment this Worker is: set per environment in wrangler.jsonc.',
  }),
});

export type BarnegatEnvironment = Environment<typeof environmentSchema>;

/** What the runtime hands the Worker on every request. */
export interface WorkerBindings {
  ASSETS: Fetcher;
  ENVIRONMENT: string;
}

const resolved = new WeakMap<object, BarnegatEnvironment>();

function isBindingRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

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
  const environment = environmentalist.sync({
    name: 'barnegat',
    schema: environmentSchema,
    sources: [
      createEnvironmentRecordSource({
        schema: environmentSchema,
        environment: bindings,
      }),
      'defaults',
    ],
    argv: [],
    coerce: false,
  });
  resolved.set(bindings, environment);
  return environment;
}
