# Barnegat

Barnegat is a personal Getting Things Done application: capture what's on your mind, clarify what it means, and do the next action. It runs on Cloudflare Workers and is built with Svelte 5 on Velveteen, the Cinder component library and Backchannel.

## Developing

You need Bun 1.5.0, Node.js for Wrangler, [Worktrunk](https://worktrunk.dev) and [Pueue](https://github.com/Nukesor/pueue) with its daemon running (`pueued -d`). Then:

```sh
bun install --frozen-lockfile
bunx portless trust   # once per machine, so the browser trusts the local certificate
bun run dev           # starts this checkout's server and prints its address
```

Each checkout, worktrees included, gets its own address, such as `https://main.barnegat.localhost`, and its own port, so several can run at once. `bun scripts/worktree/dev.ts stop` stops this checkout's server. [The development environment guide](documentation/development-environment.md) covers the rest, including the Worktrunk hooks.

The signed-out page links to a development sign-in, which adds a person to the local directory and signs you in as them. It is not part of the deployed Worker.

Before delivering a change, run `bun run format:check`, `bun run lint`, `bun run typecheck`, `bun test` and `bun run build`. With the development server running, `bun run test:browser` runs the browser tests.

## Deploying

```sh
bun run deploy           # production, from the commit at origin/main
bun run deploy preview   # the preview environment, from any pushed commit
```

Each builds the Worker with its commit, applies the directory's migrations, deploys with Wrangler, and fails unless the environment's `/health` reports that commit. [The architecture guide](documentation/architecture.md) covers the environments.

## License

GPL-3.0. See [LICENSE](LICENSE).
