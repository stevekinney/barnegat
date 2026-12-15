// Generates the `./$types` modules routes import, into `.velveteen/types`.
import { join } from 'node:path';
import { buildRouteManifest } from '@lostgradient/velveteen/routing';
import { generateRouteTypes } from '@lostgradient/velveteen/types';

const root = join(import.meta.dir, '..');
const manifest = await buildRouteManifest(join(root, 'src/routes'));
await generateRouteTypes(manifest, {
  outputDirectory: join(root, '.velveteen/types'),
});
