# Development environment

Each checkout of Barnegat, the main one or any worktree, runs its own development server at its own address, and several can run at once. Three tools share the work:

- **Worktrunk** (`wt`): creates and removes worktrees, and runs this repository's hooks when it does.
- **Pueue**: owns each checkout's development server as a task, so the server outlives the terminal or session that started it, and is stopped by its task id.
- **Portless**: gives each checkout a named HTTPS address on `.localhost`. Passkeys and OAuth callbacks need a real origin, which `127.0.0.1:<port>` isn't.

## One-time setup on each machine

Install Worktrunk and Pueue, start Pueue's daemon with `pueued -d`, and run `bun install --frozen-lockfile`. `status` and `start` also need `lsof`, which macOS ships and many Linux images don't (`apt-get install lsof`); without it they say so and exit 1, and `stop` still works.

Run `bunx portless trust` once, so the browser trusts Portless's local certificate. It asks for your password. Until then, the named address works only with certificate errors ignored, as in `curl -k`.

Approve the Worktrunk hooks with `wt config approvals add`, from a checkout that has `.config/wt.toml`. Approve them again whenever a hook command changes. `wt config approvals list` shows what is approved. Without that approval, `wt` refuses to run the hooks when it has no terminal to ask on.

## Running the server

```sh
bun run dev                              # start, wait until it answers, print its address
bun scripts/worktree/dev.ts status       # one state, below
bun scripts/worktree/dev.ts logs --lines 50
bun scripts/worktree/dev.ts stop
```

Every command takes `--json`. `status` reports one of these states:

| State         | Means                                                                        |
| ------------- | ---------------------------------------------------------------------------- |
| `stopped`     | No task runs a server for this checkout                                      |
| `queued`      | Pueue has the task but hasn't started it                                     |
| `paused`      | The task was paused in Pueue                                                 |
| `stashed`     | The task was stashed in Pueue                                                |
| `starting`    | The task runs, and the server doesn't answer yet                             |
| `ready`       | The server answers, and the process listening on its port is this task's own |
| `failed`      | The last task ended without success; `logs` shows why                        |
| `external`    | A server started by hand serves this checkout, and no task runs it           |
| `unavailable` | Pueue can't be read, or several live tasks claim this checkout               |

`stop` ends only what this checkout's own task started. With nothing to stop, it doesn't need the Pueue daemon. It refuses to end a server someone started by hand, and names that server instead. It knows such a server by its record from the moment the server starts, before it answers.

`bun run dev` is the only way to start a checkout's server: the supervisor that Pueue runs is the one process that writes the checkout's record, so `status`, `stop` and `wt remove` always see the server. Watch it with `bun scripts/worktree/dev.ts logs`.

## How a checkout is named

`scripts/worktree/checkout.ts` derives everything from the checkout:

- **The address** comes from the branch. A branch that is already a DNS label keeps its name: `main` serves at `https://main.barnegat.localhost`. Any other branch, such as `steve/development-stack`, becomes a label with a short hash of its name added (`steve-development-stack-<hash>`), because the rewrite could otherwise give `feature/foo` and `feature-foo` one address. `bun run dev` prints the address.
- **The port** comes from a hash of the checkout's canonical path, between 6100 and 6799. The server binds it strictly: when something else holds it, the task fails rather than taking another port.
- **The Pueue label** is `barnegat-dev-` and eight hex characters from the same path. A task is this checkout's only when its label and its working directory both match.

## What runs

`bun run dev` runs `scripts/worktree/dev.ts start --wait`. That adds one task to the `barnegat-dev` Pueue group, which allows unlimited parallel tasks. The task is `exec <bun> scripts/worktree/supervisor.ts`, so the task's process is the supervisor itself. A package manager or `sh -c` in between would swallow the stop signal.

The supervisor first applies the directory's migrations to this checkout's local database with `wrangler d1 migrations apply DIRECTORY --local`, which does nothing when they are already applied. Then it starts `portless <name> --app-port <port>` around `velveteen dev --port <port> --ip 127.0.0.1 -- --var PUBLIC_ORIGIN:https://<name>.localhost`, Velveteen's development server, run from `applications/barnegat`. The Worker answers only at its public origin, so the supervisor passes this checkout's named address in place of the one in `wrangler.jsonc`. It records itself in `tmp/worktree-dev/instance.json`, forwards SIGTERM to the server, and removes the record when the server exits. `dev.ts` counts a server as this checkout's only when the record's supervisor is alive, the process listening on the port descends from it, and the port answers.

Since Velveteen 0.6.0, `velveteen dev` builds server code for Workers, so packages resolve to their Workers builds without a wrapper (COR-3144). Velveteen picks its own ports for Wrangler and the inspector. Only the front port is derived.

`pueue add` records the adding shell's environment in Pueue's state file. `dev.ts` unsets credential-named variables (keys, tokens, secrets, passwords) before adding the task. Don't print raw `pueue status --json`, which includes every task's environment.

## Local data and signing in

`velveteen dev` serves `worker.development.ts`, the Worker entry with the development sign-in. The signed-out page links to it at `/development/sign-in`: pick a person, or add one by name, and the Worker sets a session cookie for them. The sign-in answers only when `ENVIRONMENT` is `development` and the request came from this machine, and the deployed entry, `worker.ts`, doesn't contain it. The same entry takes captures to seed, so you can see a draft, a skipped capture or a discarded one: `documentation/architecture.md` says how.

Each checkout keeps its own data in `applications/barnegat/.wrangler/state`, which Git ignores: one SQLite file for each person's object and one for the `DIRECTORY` database. It survives a restart, and it goes when the checkout does. Delete the folder to start with nobody.

To keep records you care about, set `BARNEGAT_DATA_DIRECTORY` to an absolute path outside the checkout before `bun run dev`. The server then keeps its data in a folder there named for the branch, such as `main`, so a worktree started with the same setting never opens the main checkout's files. A path inside the checkout is refused, and the task fails with the reason in its log.

The Worker also answers at `http://127.0.0.1:<port>` and `http://localhost:<port>` in development, which is how a tool that doesn't trust Portless's certificate reaches it.

## Worktrees

`.config/wt.toml` runs `scripts/worktree/bootstrap.ts` before a new worktree is handed over. It confirms the manifest is Barnegat's, warns when Bun isn't the pinned version, and runs the frozen install. Before a worktree is removed, the same file runs `scripts/worktree/dev.ts stop`. A server started by hand makes that hook fail, and the removal stops with it.

Automation runs `wt` with `--no-hooks` and calls the same scripts itself:

```sh
wt switch --create <branch> --base origin/main --no-hooks
bun scripts/worktree/bootstrap.ts
# ... work ...
bun scripts/worktree/dev.ts stop && wt remove --no-hooks
```

`tmp/` is ignored by Git, so the record, the lock and logs never block `wt remove`.

## Known limits

- Velveteen 0.9.0 doesn't forward WebSocket upgrades from its front server to the Worker. The live feed runs over server-sent events, which it does forward.
- Wrangler runs on Node.js, so the development server and `bun run deploy` need `node` on the path.
