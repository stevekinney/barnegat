/**
 * The person object of the development Worker and of tests: the deployed one, and a route that
 * adds captures in states production cannot reach. It is a mount and not a catalog operation, so
 * no document lists it and no client is offered it.
 *
 * @module seedable-person
 */

import { restFaultResponse } from '@barnegat/protocol';
import type { OperationHandlerMount } from '@lostgradient/backchannel';
import { resolveEnvironment } from './environment-configuration.ts';
import type { PersonHost } from './operations.ts';
import { Person } from './person.ts';
import {
  DEVELOPMENT_SEED_PATH,
  seedCaptures,
  seedCapturesInputSchema,
  seedCapturesOutputSchema,
} from './seed-captures.ts';
import { CaptureConflictError } from './store.ts';

export class SeedablePerson extends Person {
  protected override mounts(host: PersonHost): OperationHandlerMount[] {
    // Even built in, it is offered on a development machine and nowhere else.
    if (resolveEnvironment(this.env).environment !== 'development') return super.mounts(host);
    const { storage } = this.ctx;
    return [
      ...super.mounts(host),
      {
        pathPrefix: DEVELOPMENT_SEED_PATH,
        async fetch(request) {
          if (request.method !== 'POST') return new Response(null, { status: 405 });
          const input = seedCapturesInputSchema.safeParse(
            await request.json().catch(() => undefined),
          );
          if (!input.success) {
            return restFaultResponse({
              code: 'InvalidParams',
              message: 'These captures cannot be seeded',
              data: {
                issues: input.error.issues.map(({ path, message, code }) => ({
                  path: path.map((part) => (typeof part === 'number' ? part : String(part))),
                  message,
                  code: code ?? 'custom',
                })),
              },
            });
          }
          try {
            const { items, changes } = seedCaptures(storage, input.data);
            for (const change of changes) host.publish(change);
            return Response.json(seedCapturesOutputSchema.parse({ items }));
          } catch (error) {
            if (!(error instanceof CaptureConflictError)) throw error;
            return restFaultResponse({
              code: 'Conflict',
              message: error.message,
              data: { reason: 'id-in-use' },
            });
          }
        },
      },
    ];
  }
}
