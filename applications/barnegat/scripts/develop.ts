// Runs the development server. This is `velveteen dev` with the Workers export conditions on the
// server graph, which the command line cannot set: server code runs in workerd, but Velveteen
// resolves it with the `bun` condition, so a package with a separate Workers build would get its
// Bun build instead.
//
// Usage: bun scripts/develop.ts [--port <number>] [--ip <address>]
import { parseArgs } from 'node:util';
import { developApplication } from '@lostgradient/velveteen/development';

const { values } = parseArgs({
  args: Bun.argv.slice(2),
  options: { port: { type: 'string' }, ip: { type: 'string' } },
});

const port = values.port === undefined ? undefined : Number(values.port);
if (port !== undefined && (!Number.isInteger(port) || port < 0 || port > 65_535)) {
  throw new Error('--port must be an integer from 0 to 65535');
}

const server = await developApplication({
  ...(port === undefined ? {} : { port }),
  ...(values.ip === undefined ? {} : { hostname: values.ip }),
  serverConditions: ['workerd', 'worker'],
});
console.info(`velveteen: serving ${server.url}`);
const close = () => void server.close();
process.once('SIGINT', close);
process.once('SIGTERM', close);
process.exitCode = await server.closed;
