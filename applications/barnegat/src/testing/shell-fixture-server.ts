// Serves the shell fixture to the browser tests at a port of its own. Every address answers with
// the same page, which draws what the address names.
import { createSveltePlugin } from '@lostgradient/velveteen/compiler';

import { DOCUMENT_TEMPLATE } from '../server/document.ts';

const entry = `${import.meta.dir}/shell-fixture-entry.js`;
const build = await Bun.build({
  entrypoints: [entry],
  // The entry only mounts the fixture, so it is written here and not kept as a file.
  files: {
    [entry]: `import { mount } from 'svelte';
      import ShellFixture from './shell-fixture.svelte';
      mount(ShellFixture, { target: document.body });`,
  },
  target: 'browser',
  conditions: ['svelte', 'browser'],
  naming: '[name].[ext]',
  plugins: [createSveltePlugin({ target: 'client' })],
});
if (!build.success) throw new AggregateError(build.logs, 'The shell fixture could not be built.');

const files = new Map(build.outputs.map((output) => [`/${output.path.split('/').at(-1)}`, output]));
const page = DOCUMENT_TEMPLATE.replace(
  '%sveltekit.head%',
  [...files.keys()]
    .map((path) =>
      path.endsWith('.css')
        ? `<link rel="stylesheet" href="${path}">`
        : `<script type="module" src="${path}"></script>`,
    )
    .join(''),
).replace('%sveltekit.body%', '');

const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch(request) {
    const file = files.get(new URL(request.url).pathname);
    if (file) return new Response(file);
    return new Response(page, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  },
});
console.log(`Shell fixture at ${server.url.origin}`);
