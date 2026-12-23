# Barnegat

A personal Getting Things Done application on Cloudflare Workers: Svelte 5 on Velveteen, with the Cinder component library and Backchannel. `documentation/design/` holds the agreed design: a frozen copy of the design canvas, a numbered row for each thing it promises, and the decisions made since. Rows are acceptance criteria, and `decisions.md` wins over rows and boards.

## Tracking

- Linear team `BAR` (Barnegat), a sub-team of `ENG`. File Barnegat work there, never in `ENG`.
- GitHub repository `stevekinney/barnegat`. No pull requests (owner, 2026-12-22): see [Delivery](#delivery).
- A defect in a `@lostgradient/*` package is filed upstream: Velveteen, Cinder and Backchannel in `COR`, and environmentalist on its own GitHub repository. Link it to the Barnegat issue it blocks with a native `blocked by` relation, and don't patch around it here.
- Before building an issue, compare it with `main` and `documentation/design/`, and correct what has gone stale. Read it again before closing it, and check the result against its current text.
- If another session owns the issue, stop and ask the owner.
- When the owner decides something in chat, record it on the issue it settles straight away, and here if it changes a standing rule.
- When a check fails on your branch and on `main` too, look for an open pull request that already fixes it before writing another fix.
- See a regression test fail without the fix before you trust it.

## Delivery

An agent delivers its own issue, from its own worktree:

1. Commit on the branch, then run `git fetch origin main` and `git merge origin/main`.
2. Run every check under [Tooling](#tooling) on the merged result.
3. Fast-forward local `main` with `git fetch . HEAD:main`, then `git push origin main`. If Git refuses because another worktree has `main` checked out, use `git push origin HEAD:main` and leave that worktree alone.
4. Deploy with `bun run deploy`, which fails unless the live health check reports the commit you pushed.

One session merges at a time. If the push is rejected, start again from the first step, and never force-push. Browser suites run on a Sprite once for each milestone, not for each issue.

## Interface work

Every issue that changes a screen carries these, and isn't done without them:

- Read `ui.rules.md` and Loupe's `ui-rules` cards before writing the screen.
- Run Loupe's `ui-verify` on each changed screen and state at 390, 834 and 1280 pixels, in light and dark. Fix every blocking finding and run it again.
- Record a result for every design row the issue carries, and a recorded walkthrough of the journey, on the issue.

If Loupe can't run, the issue stays open. A screenshot someone looked at isn't a substitute.

## Layout

| Folder                    | Holds                                                               |
| ------------------------- | ------------------------------------------------------------------- |
| `applications/barnegat/`  | The one deployable Worker: routes, the person router, entry, deploy |
| `packages/protocol/`      | The operation catalog: every operation's schemas, scope and faults  |
| `packages/domain/`        | Getting Things Done rules and types, with no Cloudflare code        |
| `packages/person-object/` | The `Person` Durable Object: its tables, migrations and operations  |
| `scripts/`                | Repository tooling, such as the worktree scripts                    |
| `documentation/`          | How the repository works, for the next session                      |
| `tmp/`                    | Scratch space and local state, ignored by Git                       |

`documentation/architecture.md` follows a request through these, and says how to add an operation, a table or a setting.

## Lessons from Narrowleaf

Before changing sign-in, authorization, storage, error handling, MCP, live updates, screens or deployment, or planning a project, read that area's section in `documentation/lessons-from-narrowleaf.md`. The design folder wins where the two disagree.

## Tooling

- Bun 1.5.0, pinned in `packageManager`, with every dependency at an exact version (`bunfig.toml` sets `exact = true`). Install with `bun install --frozen-lockfile`.
- Checks, from the root, each by its exit code: `bun run format:check`, `bun run lint` (oxlint, warnings fail), `bun run typecheck` (tsc and svelte-check), `bun test` and `bun run build`.
- Tests use `bun test`. Code that needs a real Worker runtime uses `@lostgradient/workerd-testing`.
- Browser tests run headless in Playwright's own Chromium with `bun run test:browser`, against this checkout's running server or an address you pass. Run the ones for what you changed, such as `bun run test:browser settings` or `bun run test:browser -g "the theme"`.
- Settings come from `@lostgradient/environmentalist` through the `environment-configuration.ts` of the workspace that reads them, never from `process.env` or a binding read directly.
- Only `applications/barnegat/src/person-router.ts` picks a person's object, and only from a verified session. `scripts/repository-rules.test.ts` fails when another module does.
- `bun run deploy` deploys production from the commit at `origin/main`, and `bun run deploy preview` deploys the preview environment from any pushed commit. Neither runs from a tree with uncommitted changes.
- Use a Cinder component before writing a bespoke one, and compose a bespoke one from Cinder.
- Model calls go through `@lostgradient/operative` and `@lostgradient/operative-openrouter`, never a provider's own SDK, so a model can be swapped in Settings.

## Worktrees and the development server

- Create a worktree with `wt switch --create <branch> --base origin/main`. Worktrunk's `pre-start` hook installs it.
- An agent-created worktree runs `bun install --frozen-lockfile` before anything else.
- Start this checkout's server with `bun run dev`, which waits until it answers and prints its address, named for the branch, such as `https://main.barnegat.localhost`. `bun scripts/worktree/dev.ts status`, `logs` and `stop` do the rest, and each takes `--json`.
- Sign in locally through the development sign-in the signed-out page links to. It exists only in `worker.development.ts`, which is never deployed.
- Never stop a server by process name or port. Use `bun scripts/worktree/dev.ts stop`, which ends only what this checkout started.

The mechanics, and the one-time setup each machine needs, are in `documentation/development-environment.md`.
