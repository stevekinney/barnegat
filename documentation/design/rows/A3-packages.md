# A3. Packages: what we use and what we write

Board file: `documentation/design/boards/ArchPackages.dc.html`. Source revision `canvas 1797489821-c33b`. Title: "What we use, and what we write". Caption: "Every package below is from corvidae, plus environmentalist. Barnegat writes the parts that are about getting things done."

| ID | Area | Obligation | Constraint or interface | Source | Check |
| --- | --- | --- | --- | --- | --- |
| A3-001 | Pages and screens | Pages use `velveteen` routes. | `velveteen`: "routes, actions and the Workers build." | ArchPackages; D2 | `package.json` pins `velveteen`; a route renders a page (200) |
| A3-002 | Pages and screens | Captures render through the `markdown` package. | `markdown`: "captures, notes and reports." | ArchPackages | Unit test renders a capture's Markdown through `markdown` |
| A3-003 | Pages and screens | The capture sheet's Markdown field uses the `editor` package. | `editor`: "the capture sheet’s Markdown field." | ArchPackages; canvas note "Markdown fields are a plain text area with formatting buttons and a separate preview" | Browser assertion: capture sheet field is the `editor` component with formatting buttons and a separate preview |
| A3-004 | Pages and screens | Every control and the shell come from Cinder. | "Cinder: every control and the shell." | ArchPackages | A search of `.svelte` files for native `<button>`, `<input>` and `<select>` elements finds none (exit 1) |
| A3-005 | Operations and live data | One catalog is served by `backchannel`. | `backchannel`: "one catalog served as REST, JSON-RPC, SSE and WebSocket, with the replay-and-live feed and its OpenAPI and OpenRPC documents." Durable Objects, with WebSocket hibernation. | ArchPackages | `package.json` pins `backchannel`; integration test calls one operation through the single catalog |
| A3-006 | Operations and live data | `backchannel-svelte` provides typed bindings for each person. | "typed bindings and a TanStack Query cache for each person." | ArchPackages | `package.json` pins `backchannel-svelte`; a page query uses a typed binding |
| A3-007 | Operations and live data | Barnegat writes each operation's schemas. | "Each operation’s schemas". | ArchPackages | Test per operation asserts an input and output schema is defined |
| A3-008 | Remote MCP | `backchannel-mcp` `mountCatalog` serves `/mcp`. | `backchannel-mcp`: "mountCatalog serves /mcp, discovery and the MCP App pages from the same catalog." | ArchPackages; ArchMcp | Integration test: the tool list at `/mcp` equals the catalog's MCP operations |
| A3-009 | Remote MCP | `@lostgradient/mcp` provides the hosted OAuth issuer. | `mcp`: "the hosted OAuth issuer, the device grant and revocation." | ArchPackages | `package.json` pins the package; issuer metadata at `/oauth` answers 200 |
| A3-010 | Remote MCP | `connected-apps` provides the Connected clients operations. | `connected-apps`: "the Connected clients operations and page." | ArchPackages | Integration test lists connected clients through its operation |
| A3-011 | Remote MCP | Barnegat writes the scopes. | "The scopes and their wording, the consent page and the MCP App pages." | ArchPackages; ArchMcp | The scope strings `lists:read`, `lists:closed`, `inbox:capture` and `lists:organize` are defined in `packages/protocol/` |
| A3-012 | Sign-in | `cryptography` provides hashing. | "`cryptography`: hashing and signing." | ArchPackages | `package.json` pins `cryptography`; a unit test hashes a value with it |
| A3-013 | Sign-in | Barnegat writes passkey sign-in behind a provider seam. | "Passkey sign-in behind a provider seam, invite codes, sessions and the second passkey." Cloudflare: Rate Limiting. | ArchPackages; ARC-34 | Integration test: a test double replaces the sign-in provider and sign-in still works |
| A3-014 | Storage | `storage-cloudflare` serves the person object. | "storage with storage-cloudflare for the person object and storage-d1 for the directory and grants." | ArchPackages | `package.json` pins `storage-cloudflare`; an integration test reads and writes a person-object record through it |
| A3-015 | Storage | `hoard` provides R2 conditional writes. | "hoard: R2 conditional writes and presigned uploads." | ArchPackages | Integration test: a conditional write through `hoard` to R2 succeeds |
| A3-016 | Storage | Barnegat writes the tables. | "The tables, additive migrations and the person router." | ArchPackages; ArchData | Schema read-back lists the `ArchData` person-object tables |
| A3-017 | Assistant and research | `operative-anthropic` provides model calls. | "operative with operative-anthropic: model calls and the agent loop." | ArchPackages | `package.json` pins both; a suggestion with a recorded stand-in returns options |
| A3-018 | Assistant and research | `armorer` provides the search and page-reading tools. | "armorer: the search and page-reading tools." | ArchPackages | Integration test: a stub run calls the search tool and the page-reading tool |
| A3-019 | Assistant and research | `weft` provides durable runs inside the person object. | "weft: durable runs inside the person object." | ArchPackages; D4 | A run started in the person object is read back by id after the object is re-created |
| A3-020 | Assistant and research | Barnegat writes the prompts. | "The prompts". | ArchPackages; ArchAgents | Test: the suggestion prompt contains the capture text and How I work |
| A3-021 | Configuration | `environmentalist` provides one schema per workspace. | "environmentalist: one schema per workspace, with secrets marked and redacted." | ArchPackages; ArchConfig; AGENTS.md | `package.json` pins `environmentalist`; each workspace has one schema |
| A3-022 | Tests | `workerd-testing` runs Miniflare from `bun test`. | "workerd-testing: Miniflare from bun test." | ArchPackages | `bun test` runs a test that spins up a Worker through `@lostgradient/workerd-testing` and exits 0 |
| A3-023 | Not used | `credentials` is not used. | Why not now: "Its API keys and OIDC sign-in aren’t needed: clients connect with OAuth, and people sign in with passkeys." | ArchPackages | `package.json` does not list `credentials` |
| A3-024 | Not used | `api-key-settings` is not used. | "There are no API keys to manage." | ArchPackages | `package.json` does not list `api-key-settings` |
| A3-025 | Not used | `bureau` is not used. | "One agent per research run doesn’t need a fleet. Revisit if runs start handing work between agents." | ArchPackages | `package.json` does not list `bureau` |
| A3-026 | Not used | `memory` is not used. | "Revisit if How I work needs governed recall rather than a document." | ArchPackages | `package.json` does not list `memory` |
| A3-027 | Not used | `chat` is not used for now. | "Worth a spike for Talk it through before writing our own." | ArchPackages | `package.json` does not list `chat` |
| A3-028 | Not used | `storage-indexeddb` is not used. | "Offline work comes later." | ArchPackages. Board 29 and 65 offline capture queueing is a separate client-side behavior: see Gaps. | `package.json` does not list `storage-indexeddb` |
| A3-029 | Not used | `bungalow` is not used. | "They run on Bun and Node hosts, not Workers." | ArchPackages | `package.json` does not list `bungalow` |
| A3-030 | Not used | `storage-postgres` is not used. | "There is no database outside Cloudflare." | ArchPackages | `package.json` does not list `storage-postgres` |
| A3-031 | Workspace | `applications/barnegat/` holds the Velveteen pages. | "The one Worker: Velveteen pages, the person router, the Worker entry and its Cloudflare configuration." | ArchPackages; AGENTS.md | `applications/barnegat/` contains the route files |
| A3-032 | Workspace | `packages/protocol/` holds the operation catalog: every operation's schemas, scopes and faults. | Folder `packages/protocol/`. "Pages, MCP and tests import it." | ArchPackages | Directory exists; an import-graph check finds imports of the catalog from the pages, from MCP and from tests |
| A3-033 | Workspace | `packages/domain/` holds pure GTD rules and types with no Cloudflare APIs. | Folder `packages/domain/`. | ArchPackages; ARC-03, ARC-05 | Lint rule or import check: no `cloudflare:` or `@cloudflare/*` import in `packages/domain/` |
| A3-034 | Workspace | `packages/person-object/` holds the Durable Object class. | "The Durable Object class, its operations, migrations and Weft runs." | ArchPackages | Class `Person` is exported from `packages/person-object/` |
| A3-035 | Operations and live data | The catalog is served as REST. | "REST". | ArchPackages | Integration test: a REST call to one operation returns its result |
| A3-036 | Operations and live data | The catalog is served as JSON-RPC. | "JSON-RPC". | ArchPackages | Integration test: a JSON-RPC call to one operation returns its result |
| A3-037 | Operations and live data | The catalog is served as SSE. | "SSE". | ArchPackages | Integration test: an SSE subscription receives a change |
| A3-038 | Operations and live data | The catalog is served as WebSocket. | "WebSocket". | ArchPackages | Integration test: a WebSocket subscription receives a change |
| A3-039 | Operations and live data | Backchannel provides the replay-and-live feed. | "the replay-and-live feed". | ArchPackages; ArchRealtime | Integration test: a subscription from cursor N replays N+1 onwards then stays live |
| A3-040 | Operations and live data | An OpenAPI document is served. | "its OpenAPI and OpenRPC documents". | ArchPackages | GET of the OpenAPI document returns 200 with JSON that parses |
| A3-041 | Operations and live data | An OpenRPC document is served. | Same board text. | ArchPackages | GET of the OpenRPC document returns 200 with JSON that parses |
| A3-042 | Operations and live data | Barnegat writes each operation's access policy. | "access policy". | ArchPackages | Test per operation: a caller without the policy's scope is refused |
| A3-043 | Operations and live data | Barnegat writes each operation's faults. | "faults". | ArchPackages | Test per operation: each declared fault is returned for its triggering input |
| A3-044 | Operations and live data | Barnegat writes the change feed. | "The change feed." | ArchPackages; ArchRealtime | Integration test: each write adds one `changes` row |
| A3-045 | Remote MCP | Barnegat writes the consent page. | "the consent page". | ArchPackages; board 62 | Browser assertion: the consent page renders at its route |
| A3-046 | Remote MCP | Barnegat writes the MCP App pages. | "the MCP App pages". | ArchPackages; ArchMcp | Integration test: a `ui://` resource is listed by `/mcp` |
| A3-047 | Sign-in | Barnegat writes invite codes. | "invite codes". | ArchPackages | Integration test: an invite code can be created |
| A3-048 | Sign-in | Barnegat writes sessions. | "sessions". | ArchPackages | Integration test: a session exists after sign-in |
| A3-049 | Sign-in | Barnegat writes the second passkey. | "the second passkey". | ArchPackages; ARC-34 | Integration test: a signed-in person adds a second passkey and signs in with it |
| A3-050 | Assistant and research | Barnegat writes the research brief. | "the research brief". | ArchPackages; ArchAgents; board 52 | Integration test: a run starts only from a stored approved brief |
| A3-051 | Assistant and research | Barnegat writes the budgets. | "budgets". | ArchPackages; ArchAgents | Integration test: a run reads its minutes, pages and spend budgets from Settings |
| A3-052 | Assistant and research | Barnegat writes the report. | "the report". | ArchPackages; ArchAgents | Integration test: a finished run produces a report record |
| A3-053 | Configuration | Secrets are marked and redacted in the schema. | "with secrets marked and redacted." | ArchPackages; ArchConfig | Unit test: a secret value is redacted when the configuration is logged |
| A3-054 | Configuration | Barnegat writes `environment-configuration.ts` in each workspace. | "environment-configuration.ts in each workspace." | ArchPackages; ArchConfig | Each workspace has an `environment-configuration.ts` |
| A3-055 | Tests | `testing` provides shared helpers. | "testing: shared helpers." | ArchPackages | `package.json` pins `testing`; a test imports a helper from it |
| A3-056 | Tests | Barnegat writes a test for each operation. | "A test for each operation". | ArchPackages; ARC-37 | A check lists catalog operations and finds a test file referencing each (exit 0) |
| A3-057 | Tests | Barnegat writes isolation tests that fail when isolation breaks. | "isolation tests that fail when isolation breaks." | ArchPackages; ARC-01 | With the person router changed to take the id from a header, the isolation test exits non-zero |
| A3-058 | Tests | The Cloudflare cell for Tests is Miniflare. | Cloudflare cell: "Miniflare". | ArchPackages | `bun test` runs Worker tests on Miniflare through `workerd-testing` |
| A3-059 | Not used | `node-host` is not used. | "They run on Bun and Node hosts, not Workers." | ArchPackages | `package.json` does not list `node-host` |
| A3-060 | Not used | `process-lease` is not used. | Same board text. | ArchPackages | `package.json` does not list `process-lease` |
| A3-061 | Not used | `storage-neon` is not used. | "There is no database outside Cloudflare." | ArchPackages | `package.json` does not list `storage-neon` |
| A3-062 | Not used | `storage-turso` is not used. | Same board text. | ArchPackages | `package.json` does not list `storage-turso` |
| A3-063 | Storage | The Storage group uses Durable Objects (SQLite). | Cloudflare cell: "Durable Objects (SQLite), D1, R2, Queues". | ArchPackages | `wrangler.json` has a SQLite Durable Object binding |
| A3-064 | Caption | Every package used is from corvidae, plus environmentalist. | "Every package below is from corvidae, plus environmentalist." | ArchPackages | Every dependency in `package.json` is under the `@lostgradient` scope or a build tool, and `environmentalist` is listed |
| A3-065 | Caption | Barnegat writes the parts that are about getting things done. | "Barnegat writes the parts that are about getting things done." | ArchPackages | `packages/domain/` exists and contains the GTD rules |
| A3-066 | Configuration | The Configuration row's Cloudflare cell is "Secrets, environments". | Cloudflare cell: "Secrets, environments". | ArchPackages; ArchConfig | `wrangler.json` has an `env` block for preview and production |
| A3-067 | Pages and screens | Barnegat writes the screens on the Prototype page. | "The screens on the Prototype page". | ArchPackages | Each screen row on the Prototype page has a route that renders (200) |
| A3-068 | Pages and screens | Barnegat writes the shell. | "the shell". | ArchPackages | The shell renders around every page route |
| A3-069 | Pages and screens | Barnegat writes the copy. | "the copy". | ArchPackages | Each board copy string appears in the rendered page it belongs to |
| A3-070 | Pages and screens | Cloudflare Workers hosts the pages. | Cloudflare cell: "Workers, Static Assets". | ArchPackages | `wrangler.json` has a Worker entry `main` |
| A3-071 | Pages and screens | Cloudflare Static Assets serves the bundles. | Cloudflare cell: "Workers, Static Assets". | ArchPackages | `wrangler.json` has an `assets` entry |
| A3-072 | Operations and live data | The live data uses Durable Objects with WebSocket hibernation. | Cloudflare cell: "Durable Objects, with WebSocket hibernation". | ArchPackages; D5 | See A2-005; preview test shows the object evicted while a socket is open |
| A3-073 | Remote MCP | Remote MCP uses Rate Limiting. | Cloudflare cell: "Rate Limiting". | ArchPackages | `wrangler.json` has `MCP_LIMIT` |
| A3-074 | Sign-in | Sign-in uses Rate Limiting. | Cloudflare cell: "Rate Limiting". | ArchPackages | `wrangler.json` has `SIGN_IN_LIMIT` |
| A3-075 | Assistant and research | Model calls use AI Gateway. | Cloudflare cell: "AI Gateway". | ArchPackages | Integration test: a model request reaches the gateway stand-in |
| A3-076 | Pages and screens | `velveteen` provides actions. | "routes, actions and the Workers build." | ArchPackages | Integration test calls a Velveteen action |
| A3-077 | Pages and screens | `velveteen` provides the Workers build. | Same board text. | ArchPackages | `bun run build` exits 0 and produces a Worker bundle |
| A3-078 | Pages and screens | Notes render through the `markdown` package. | `markdown`: "captures, notes and reports." | ArchPackages | Unit test renders a note's Markdown through `markdown` |
| A3-079 | Pages and screens | Reports render through the `markdown` package. | Same board text. | ArchPackages | Unit test renders a report's Markdown through `markdown` |
| A3-080 | Operations and live data | `backchannel-svelte` provides a TanStack Query cache for each person. | "a TanStack Query cache for each person." | ArchPackages | Unit test: two people get different cache instances |
| A3-081 | Remote MCP | `backchannel-mcp` serves discovery. | "discovery". | ArchPackages; ArchMcp | GET the discovery metadata URL returns 200 |
| A3-082 | Remote MCP | `@lostgradient/mcp` provides the device grant. | "the device grant". | ArchPackages | Integration test: a device code is issued and collected |
| A3-083 | Remote MCP | `@lostgradient/mcp` provides revocation. | "revocation". | ArchPackages | Integration test: a revoked grant's token fails the bearer check |
| A3-084 | Remote MCP | `connected-apps` provides the Connected clients page. | "the Connected clients operations and page." | ArchPackages; board 67 | Browser assertion: Settings shows the Connected clients page |
| A3-085 | Remote MCP | Barnegat writes the scopes' wording. | "The scopes and their wording". | ArchPackages; ArchMcp | The consent page shows each scope's board wording |
| A3-086 | Sign-in | `cryptography` provides signing. | "hashing and signing." | ArchPackages | A unit test signs a value with `cryptography` and verifies it |
| A3-087 | Storage | `storage-d1` serves the directory and grants. | "storage-d1 for the directory and grants." | ArchPackages | `package.json` pins `storage-d1`; an integration test reads a `DIRECTORY` row through it |
| A3-088 | Storage | `hoard` provides presigned uploads. | "presigned uploads." | ArchPackages | Integration test: a presigned upload link accepts a PUT |
| A3-089 | Storage | Barnegat writes additive migrations. | "additive migrations". | ArchPackages; ArchData | Schema read-back after migration shows only added columns and tables |
| A3-090 | Storage | Barnegat writes the person router. | "the person router". | ArchPackages; ArchData | Integration test: the router resolves the person's object from a session |
| A3-091 | Assistant and research | `operative` provides the agent loop. | "the agent loop". | ArchPackages | Integration test: a stub run executes more than one turn |
| A3-092 | Assistant and research | `lifecycle` provides typed run events. | "lifecycle: typed run events." | ArchPackages | `package.json` pins `lifecycle`; a run step emits a typed event |
| A3-093 | Workspace | `applications/barnegat/` holds the person router. | "the person router". | ArchPackages | The router module exists under `applications/barnegat/` |
| A3-094 | Workspace | `applications/barnegat/` holds the Worker entry. | "the Worker entry". | ArchPackages | `wrangler.json` `main` points to a file under `applications/barnegat/` |
| A3-095 | Workspace | `applications/barnegat/` holds its Cloudflare configuration. | "its Cloudflare configuration". | ArchPackages | `applications/barnegat/wrangler.json` exists |
| A3-096 | Workspace | `packages/person-object/` holds the Durable Object operations. | "its operations". | ArchPackages | Operations are exported from `packages/person-object/` |
| A3-097 | Workspace | `packages/person-object/` holds the migrations. | "migrations". | ArchPackages | A migrations folder exists under `packages/person-object/` |
| A3-098 | Workspace | `packages/person-object/` holds the Weft runs. | "Weft runs". | ArchPackages | Run definitions are exported from `packages/person-object/` |
| A3-099 | Storage | The Storage group uses D1. | Cloudflare cell. | ArchPackages | `wrangler.json` has D1 bindings |
| A3-100 | Storage | The Storage group uses R2. | Cloudflare cell. | ArchPackages | `wrangler.json` has an R2 binding |
| A3-101 | Storage | The Storage group uses Queues. | Cloudflare cell. | ArchPackages | `wrangler.json` has a queue binding |
| A3-102 | Not used | `conversationalist` is not used for now. | "Worth a spike for Talk it through before writing our own." | ArchPackages | `package.json` does not list `conversationalist` |

## Gaps

- The board HTML names the sign-in package `cryptography` (A3-012); the earlier gap was wrong.
- Claims removed after audit: the A3-012 "never raw codes or tokens" check, the A3-032 "nowhere else" check and the A3-027 "no spike required" check were not on the board.
- The board lists packages without versions; exact versions are repository policy (`bunfig.toml`), not board content.
- A3-028: `storage-indexeddb` "Offline work comes later" sits beside canvas boards 29 and 65 (offline capture queue); the sources are not reconciled and need an owner read.
- Claims removed after round 2: the "stale etag", "refused and logged", "snapshot-matches its fixture", "created and redeemed once" and "ended at sign-out" checks were not on the Packages board.
