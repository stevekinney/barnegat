// The settings a person's object reads from its bindings, with no file system and no process. The
// object is handed the same bindings as the Worker and reads only what it needs from them.
import {
  createEnvironmentRecordSource,
  environmentalist,
  type Environment,
} from '@lostgradient/environmentalist';
import { publicOriginSchema } from '@barnegat/protocol';
import { z } from 'zod';

export const environmentSchema = z.object({
  PUBLIC_ORIGIN: publicOriginSchema,
});

export type PersonObjectEnvironment = Environment<typeof environmentSchema>;

/** The typed settings for a person object's bindings. */
export function resolveEnvironment(bindings: unknown): PersonObjectEnvironment {
  if (typeof bindings !== 'object' || bindings === null) {
    throw new TypeError("Expected the person object's bindings; none were passed.");
  }
  return environmentalist.sync({
    name: 'barnegat-person-object',
    schema: environmentSchema,
    sources: [
      createEnvironmentRecordSource({ schema: environmentSchema, environment: bindings }),
      'defaults',
    ],
    argv: [],
    coerce: false,
  });
}
