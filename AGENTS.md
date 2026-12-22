# Barnegat

A personal Getting Things Done application on Cloudflare Workers: Svelte 5 on Velveteen, with the Cinder component library and Backchannel. The Barnegat design canvas holds the prototype and the architecture boards (A1–A9) that the work implements. Treat its decisions (D1–D13) as requirements, and its boards as acceptance criteria for the screens they show.

## Tracking

- Linear team `BAR` (Barnegat), a sub-team of `ENG`. File Barnegat work there, never in `ENG`.
- GitHub repository `stevekinney/barnegat`. Pull requests go straight into `main`. An agent may merge its own pull request once its checks pass and its review threads are resolved; the owner said so on 2026-12-15, overriding the canvas's D13 line that only the owner merges.
- A defect in a `@lostgradient/*` package is filed upstream: Velveteen, Cinder and Backchannel in `COR`, and environmentalist on its own GitHub repository. Link it to the Barnegat issue it blocks with a native `blocked by` relation, and don't patch around it here.
- Before building an issue, compare it with `main` and the canvas, and correct what has gone stale. Read it again before closing it, and check the result against its current text.
- If another session owns the issue, stop and ask the owner.
- When the owner decides something in chat, record it on the issue it settles straight away, and here if it changes a standing rule.
- When a check fails on your branch and on `main` too, look for an open pull request that already fixes it before writing another fix.
- See a regression test fail without the fix before you trust it.

## Layout

| Folder                   | Holds                                                        |
| ------------------------ | ------------------------------------------------------------ |
| `applications/barnegat/` | The one deployable Worker: routes, the Worker entry, build   |
| `packages/`              | Shared packages, each added by the first issue that needs it |
| `scripts/`               | Repository tooling, such as the worktree scripts             |
| `documentation/`         | How the repository works, for the next session               |
| `tmp/`                   | Scratch space and local state, ignored by Git                |

Board A3 plans three packages: `packages/protocol/` (the operation catalog), `packages/domain/` (pure GTD rules) and `packages/person-object/` (the person's Durable Object). Don't create one before an issue needs it.

## Lessons from Narrowleaf

Before changing sign-in, authorization, storage, error handling, MCP, live updates, screens or deployment, or planning a project, read that area's section in `documentation/lessons-from-narrowleaf.md`. The canvas wins where the two disagree.

## Tooling

- Bun 1.4.4, pinned in `packageManager`, with every dependency at an exact version (`bunfig.toml` sets `exact = true`). Install with `bun install --frozen-lockfile`.
- Checks, from the root, each by its exit code: `bun run format:check`, `bun run lint` (oxlint, warnings fail), `bun run typecheck` (tsc and svelte-check), `bun test` and `bun run build`.
- Tests use `bun test`. Code that needs a real Worker runtime uses `@lostgradient/workerd-testing`.
- Settings come from `@lostgradient/environmentalist` through `applications/barnegat/src/environment-configuration.ts`, never from `process.env` or a binding read directly.
- Use a Cinder component before writing a bespoke one, and compose a bespoke one from Cinder.
- Interface work, design canvas boards included, follows `ui.rules.md`. Read Loupe's `ui-rules` cards before drawing or building a screen, and run `ui-verify` on what you drew or built before you publish it or call it done.

## Worktrees and the development server

- Create a worktree with `wt switch --create <branch> --base origin/main`. Worktrunk's `pre-start` hook installs it.
- An agent-created worktree runs `bun install --frozen-lockfile` before anything else.
- Start this checkout's server with `bun run dev`, which waits until it answers and prints its address, named for the branch, such as `https://main.barnegat.localhost`. `bun scripts/worktree/dev.ts status`, `logs` and `stop` do the rest, and each takes `--json`.
- Never stop a server by process name or port. Use `bun scripts/worktree/dev.ts stop`, which ends only what this checkout started.

The mechanics, and the one-time setup each machine needs, are in `documentation/development-environment.md`.
