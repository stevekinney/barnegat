// Builds the production Worker into `dist/`. `bun run deploy` runs this with the commit it is
// deploying; without one the Worker reports that it is unreleased. Deploy the result with
// `wrangler deploy --config dist/wrangler.json --env <environment>`, which is what
// `scripts/deploy.ts` does.
import { parseArgs } from 'node:util';

import { buildWorker } from './build-worker.ts';

const { values } = parseArgs({ options: { commit: { type: 'string' } } });
const built = await buildWorker(values.commit === undefined ? {} : { commit: values.commit });
console.info(`Built the Worker into ${built.artifact}`);
