// The person object, with the migrations it runs open to a test. Changing `deployed.migrations`
// and evicting an object stands in for deploying a Worker that carries a later migration.
import { MIGRATIONS } from '../../migrations/index.ts';
import type { Migration } from '../migrations.ts';
import { Person as DeployedPerson } from '../person.ts';

export const deployed: { migrations: readonly Migration[] } = { migrations: MIGRATIONS };

export class Person extends DeployedPerson {
  protected override migrations(): readonly Migration[] {
    return deployed.migrations;
  }
}
