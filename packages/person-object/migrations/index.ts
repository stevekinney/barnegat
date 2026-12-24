import type { Migration } from '../src/migrations.ts';
import { firstTables } from './0001-first-tables.ts';
import { captureHistory } from './0002-capture-history.ts';

/**
 * Every migration, oldest first. Add to the end and never edit one that has shipped: an object
 * that already ran it will not run it again.
 */
export const MIGRATIONS: readonly Migration[] = [firstTables, captureHistory];
