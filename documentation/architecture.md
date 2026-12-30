# Architecture

How a request becomes a record, and where each part of that lives. The design boards A1 to A9 in `documentation/design/` are the agreement this implements, and `documentation/design/decisions.md` wins where they differ.

## The path of a request

One Worker serves everything. `applications/barnegat/src/server/worker.ts` takes each request through the same steps, and stops at the first that answers:

1. It gives the request an id, which goes out in the `x-request-id` header and in the request's one log line.
2. It refuses a request for a host that isn't the public origin's, with 421. In development it also accepts loopback addresses, where the health check and the API answer and a page is redirected to the public origin.
3. It answers `/health` with the commit the Worker was built from and the environment's name.
4. It refuses a write whose `Origin` isn't this site, with 403.
5. It lets the session provider answer its own routes, such as the development sign-in.
6. It sends `/api/*` to the person router, or answers 401 when nobody is signed in. A call from a page drawn for someone else gets 412.
7. It renders a Velveteen page. A signed-out request gets the signed-out page at `/`, `/robots.txt` and `/sitemap.xml`, and 401 anywhere else. A proxy that ends TLS, as Portless does, hands the Worker an `http` address, so it first puts back the scheme the browser used, which Velveteen checks.

The **person router** (`applications/barnegat/src/person-router.ts`) is the only code that picks a person's object. It names the object by the person id in the verified session and calls it by RPC. Nothing in a URL, a header, a body or a cookie other than the session can name a person, so a request reaches its own person's records or none. Asking for a record id that belongs to someone else answers 404, the same answer as for an id nobody has.

The **person object** (`packages/person-object`) is one SQLite Durable Object for each person, bound as `PEOPLE`. It serves the whole operation catalog itself through Backchannel, so pages, other clients and tests all call the same operations. The object belongs to the first person it serves and answers "not found" to anyone else.

The **directory** is a D1 database bound as `DIRECTORY`. It holds who exists: the `people` table. Lookups read from the primary, so a person added a moment ago is found by the next request.

## Failures and the log

Workers Logs keeps what the Worker writes to its console, and every line is one JSON object with the request's id in `requestId`.

- The Worker writes one `request` line for each request. Its `level` is `error` when the request failed and `warn` when it took a second or more.
- A person object writes a `person object failed` line when something inside it fails, with the operation, the transport and what was thrown. A caller is told only "internal error", so this line is where the cause is. It never holds what the operation was given.
- The Worker writes a `request failed` line when a page or the Worker itself throws.

Something an operation throws is a failure unless it is a fault, which is an answer such as "not found". A failure always answers "internal error", whatever its words say. JSON-RPC answers 200 even then, so the object marks that answer with the `x-barnegat-server-fault` header. The Worker reads the header, logs the request at `error` with the fault's name in `fault`, and takes the header off before the answer leaves.

Two failures show only in the object's line. A live feed that fails after its response has started can't change its status: the follower gets an `error` event, and the request's own line was already written as a 200. A JSON-RPC notification, a call with no `id`, is answered 204 with nothing in it, so its request line stays at `info`.

## The operation catalog

`packages/protocol/src/catalog.ts` holds one entry for each operation: its name, input and output schemas, the scope it needs, the faults it can answer with and its REST route. Everything else is derived from an entry:

- **JSON-RPC** at `/api/jsonrpc`, which is what pages call.
- **REST** at the entry's own route, such as `PUT /api/v1/inbox/:id`.
- **Server-sent events** at `/api/v1/subscriptions/<name>` for a subscription.
- **Documents** at `/api/openapi.json` and `/api/openrpc.json`, served to a signed-in caller.

To add an operation, add its entry to the catalog and its handler to `packages/person-object/src/operations.ts`. `packages/person-object/src/catalog.integration.test.ts` runs its checks against every entry, so a new one is tested for its schema, its scope, each fault it declares and a second person's record before it has a test of its own. Add tests for what is particular to it.

A page reads through `applications/barnegat/src/browser/catalog.ts` and a server load or action through `locals.operations`. Both take their types from the catalog entry.

## Pages and the shell

`applications/barnegat/src/routes/+layout.svelte` draws the shell around every page a signed-in person opens: the sidebar or the phone's tabs, the breadcrumb and one live feed for the whole application. The shell itself is `src/components/shell.svelte`, which knows nothing about data. `src/browser/signed-in-frame.svelte` gives it the Inbox count and the theme.

- **A view** ships by taking its place in `src/navigation/navigation.ts`. That file lists all nine in the design's order and says which have shipped. The sidebar, the tabs, the More page and the breadcrumb follow from it.
- **A section of Settings** ships the same way, in `src/settings/sections.ts`, with its panel in `src/routes/settings/[section]/+page.svelte`. A section draws its settings with `setting-group.svelte` and `setting-row.svelte`, which is Cinder's own row and gives the control its name, description and failure, and saves them with `src/browser/setting-save.ts`, so every section says "Saved" or offers "Try again" in one way.
- **The session** belongs to the browser, so another tab can end it or sign in as someone else while a page is open. Every link asks again who is signed in, and the frame is drawn anew for a new person. Every call from a page names the person it was drawn for in the `x-barnegat-page-person` header (`src/browser/session-change.ts`). The Inbox's form, sent without the page's script, names them beside the capture's id in its button's value (`src/browser/capture-form.ts`). Either way that name can only refuse a request, never choose whose records it reaches. A refused page shows `session-alert.svelte` and stops the controls it can no longer save, and the Inbox keeps the words in its field in the tab's own storage until that person is back.
- **The theme** is a setting of the person's. The Worker reads it with the page and writes it on the document it sends (`src/server/document.ts`), so the first frame is already right. With "System" the document says nothing and the browser follows the device.

- **A title** comes from the `metadata` a route exports from its `+page.ts`, which Velveteen also makes the Open Graph tags from, so it never holds what somebody wrote. The root `+layout.ts` tells search engines to skip every page. Only the signed-out home page opts out, and only in production. A new public page turns `noindex` off in its own metadata, joins `PUBLIC_ROUTES` in `src/server/worker.ts` and is named in `src/routes/sitemap.xml/+server.ts`. Velveteen doesn't title an error page, so `+error.svelte` writes its own.

- **A list's view is its address.** The filter, the search and the page of `/inbox` and `/history` are in the query string, so Back, a reload and a shared link all work. `src/captures/addresses.ts` reads and writes those addresses, and makes the operation input from them for both the server's load and the page's own read. Each list is drawn anew for each address and starts from the answer that came with the page.
- **A change to one capture**, such as a tick, an Undo or a restore, goes through `src/browser/capture-change.ts`. It answers that the capture changed, that something else changed it first, that the session refused, or that the call failed, and only the last is offered again.
- **The palette**, "Capture or search", belongs to `signed-in-frame.svelte`, so it opens from every page: from the top bar, with ⌘K or Control+K, and with C and / unless Settings turns those off. `src/browser/shortcuts.ts` decides which key press opens it. Words that fail to save come back the next time it opens. The same frame holds the notifications, so an Undo outlives the row it is about.
- **The capture sheet**, for a longer capture with a note, belongs to the same frame, and `src/browser/longer-capture-context.ts` opens it from any page. The palette opens it with ⇧↵ and hands over the words typed there. `src/browser/longer-capture-draft.ts` decides what is kept and which ids a save uses: the same words sent again name the same captures, so a retry adds nothing. Every save, a retry included, reads the fields and works its lines out as it is pressed, never from what a button said earlier. Words handed over while others are being saved join those in the fields, and once the save lands only the new ones are left. Closing the sheet keeps the words until the page is loaded again. The two editors are in `src/components/capture-fields.svelte`, which nothing else imports, so the editor and its styles load only when the sheet opens. The editor writes an empty paragraph as `<br />`, and `asMarkdown` turns that back into a blank line before anything is saved or split.
- **Times** are written for the person's time zone and the current day, from `getClock()` in `src/browser/clock-context.ts`. The server draws with the moment it rendered, and the page starts from that moment, so the two agree. The first page a person opens saves their browser's time zone.

`src/testing/shell-fixture.svelte` draws the shell with everything the design has in it, shipped or not. `tests/browser/shell-design.spec.ts` checks the design's rows against that, and `tests/browser/shell.spec.ts`, `tests/browser/capture.spec.ts` and `tests/browser/capture-sheet.spec.ts` check the application itself.

## Writes, versions and the change feed

Every write is one transaction that does three things: it changes the record, moves the person's version forward by one, and adds a row to `changes`. Either all three happen or none do. The version is the key of the `changes` table, so the change row is what moves it.

A create takes an id its client made. Sending the same id with the same input again returns the first result and writes nothing, so a retry or a form sent twice has one effect. The same id with different input is refused with a conflict. A capture's source isn't compared, because the page works it out as it sends.

A call that changes a capture already there names the capture's `version` as the page read it. The rules are in `decideCaptureEvent` in `packages/domain/src/captures.ts`, and they are tried in this order:

- The capture is already where the call would put it: the answer is the capture as it stands, and nothing is written. This is what a retry after a lost answer gets.
- The capture has changed since that version: `stale_revision`, with the current version. A page that gets this reads the capture again and lets the person decide. It never sends the call again by itself with the new version, because a late tick would then undo somebody's undo.
- The call doesn't apply to the capture where it stands, such as checking off a discarded one: `conflict`, with a reason such as `capture-discarded`.

The change feed is that table, read through Backchannel. A subscriber names the last version it saw and gets every change after it once, in order, then stays connected for new ones. The feed keeps the last 1,000 rows or seven days, whichever is fewer. A subscriber whose place is older than that gets one `reload` message, which tells the page to fetch everything again, and then the rows still kept.

In the browser, `applications/barnegat/src/browser/live-updates.ts` applies each message to the person's TanStack Query cache: a change drops the queries that read what changed, and the ones on screen fetch again. `READS_BY_CHANGE_KIND` in the catalog says which reads a kind of change makes stale, so add to it when adding a read.

## What a capture keeps

`items` holds a capture as it is now: its words and note exactly as sent, its source, when it was captured, its state, and when it closed. Four more things about it are worth knowing before changing any of this:

- **What happened to it** is in `capture_events`, one row for each time it was checked off, undone, clarified, discarded or restored, with the version and time of that write. Rows are only ever added. Nothing shows this history yet.
- **Its place** in the Inbox is the version it was captured at, then its position within a split. It never changes, so a capture that comes back stands where it stood. Undoing a tick keeps its skipped mark, and restoring a discarded capture clears it.
- **An unfinished clarification** is a row in `drafts` that names the capture, so a draft can later belong to something else. `skipped_at` is a column of the capture's.
- **Its closing place** orders Done and capture history, by the version it closed at. Both use a cursor made of versions, so a capture that closes while somebody pages through them moves nothing.

The Inbox's two filters, its counts, Done and capture history all read these tables. History search is `matchesSearch` in `packages/domain`: it looks in a capture's words as typed or as shown, and case, accents, punctuation and one wrong letter in a word of four or more don't matter. It reads the rows itself, because SQLite can do none of that. `searchExcerpt` beside it marks in a list what the search found.

A capture's **Markdown** is stored as typed and only ever turned into HTML by `renderCaptureMarkdown` in `applications/barnegat/src/browser/capture-markdown.ts`. HTML in it is shown as the characters typed, no address that can run survives, and an image from another site is shown as its description so that reading a capture tells nobody. A list's one line comes from `captureLine` in `packages/domain`, which gives plain text. The same module splits a text into captures: a line is a paragraph or a list item that isn't empty, and any other block stays whole.

**Seeding** puts captures in states nothing in production leads to yet: with a draft, skipped, clarified or discarded. Send `POST /api/development/seed-captures`, signed in, with the input `packages/person-object/src/seed-captures.ts` describes. `worker.development.ts` exports a person object that has it, and that object still answers 404 unless `ENVIRONMENT` is `development`.

## Schema changes

A person object migrates itself the first time it wakes after a deploy. Its migrations are in `packages/person-object/migrations/`, numbered from 1, and each runs in one transaction with the record of having run. The directory's are SQL files in `applications/barnegat/migrations/directory/`, which `bun run deploy` applies before it deploys.

Migrations only add. The Worker deployed before this one keeps answering while the new one goes out, and must still work against the new schema. A migration may hold three kinds of statement: `CREATE TABLE`, `CREATE INDEX` and `ALTER TABLE … ADD`. `scripts/repository-rules.test.ts` reads every statement of both sets of migrations and fails on any other kind, so a drop, a rename or a change to rows fails it. Extend the list in `packages/person-object/src/migrations.ts` when a migration needs another kind of statement that only adds.

## Settings

Each workspace that reads a setting has one `environment-configuration.ts`, with one Zod schema, read through environmentalist from the bindings the runtime hands the Worker. `applications/barnegat` reads `ENVIRONMENT`, `PUBLIC_ORIGIN` and `COMMIT`, and `packages/person-object` reads `PUBLIC_ORIGIN` and `ENVIRONMENT`, which counts as `production` when it is missing. The `protocol` and `domain` packages read none. Plain settings are `vars` in `applications/barnegat/wrangler.jsonc`; secrets are set by command and marked secret in the schema, which redacts them wherever the settings are printed.

## Environments and deploying

`applications/barnegat/wrangler.jsonc` is the only Cloudflare configuration. Its top level is the development machine, and it has two named environments:

| Environment | Worker | Address | `DIRECTORY` database |
| --- | --- | --- | --- |
| `development` | `barnegat-development` | The checkout's own, never deployed | A local SQLite file |
| `preview` | `barnegat-preview` | Its `workers.dev` address | `barnegat-directory-preview` |
| `production` | `barnegat` | `tasks.lostgradient.com`, and no other | `barnegat-directory` |

Each deployed Worker has its own `PEOPLE` namespace, because a namespace belongs to its Worker.

There are two Worker entries. `worker.development.ts` adds the development sign-in and seeding, and is what `velveteen dev` serves. `worker.ts` has neither and is the only one that is built for deployment. The build fails if the bundle it makes from `worker.ts` contains either.

`bun run deploy` deploys production and `bun run deploy preview` deploys the preview environment. `applications/barnegat/scripts/deploy.ts` runs these steps, and stops at the first that fails:

1. The working tree has no uncommitted changes.
2. The commit is pushed. Production takes only the commit at `origin/main`; preview takes any commit on a pushed branch.
3. The packages in that commit's `bun.lock` are installed.
4. The Worker is built with that commit as its `COMMIT` setting.
5. The directory's migrations are applied to the environment's database.
6. Wrangler deploys the built Worker.
7. The environment's `/health` reports that commit. The deploy asks for up to five minutes, which a first deploy needs while its domain's certificate is issued.

Don't request a new domain before its first deploy: a resolver that is asked for a name with no record remembers that answer for a while.
