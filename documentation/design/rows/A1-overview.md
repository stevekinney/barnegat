# A1. System overview

Board file: `documentation/design/boards/ArchOverview.dc.html`. Source revision `canvas 1797489821-c33b`. Title on the board: "Barnegat on Cloudflare". Caption: "One Worker serves the pages, the API and remote MCP. Each person’s records live in their own Durable Object, which also tells every open tab what changed." Legend: "Barnegat code", "A @lostgradient package", "A Cloudflare product", "Outside Cloudflare".

| ID | Area | Obligation | Constraint or interface | Source | Check |
| --- | --- | --- | --- | --- | --- |
| A1-001 | Worker | One deployable Worker serves the pages, the API and remote MCP. | One Worker; pages and API at the Worker routes, remote MCP at `/mcp`, OAuth issuer at `/oauth`. | ArchOverview; ArchPackages workspace table (`applications/barnegat/`); ARC-35 | `wrangler.json` has exactly one Worker for `applications/barnegat/`; integration test requests a page, an API route, `/mcp` and `/oauth` from the same Worker under `@lostgradient/workerd-testing` and none returns 404 |
| A1-002 | Web app | The web app is Svelte 5 pages in Cinder. | "Svelte 5 pages in Cinder, on desktop and phone." | ArchOverview; D2 | `package.json` has Svelte 5 and `@lostgradient/cinder` at exact versions; `bun run build` exits 0 |
| A1-003 | Web app | Each open tab keeps one live WebSocket. | "Each open tab keeps one live WebSocket." | ArchOverview; ArchRealtime | Integration test: one open tab holds exactly one WebSocket to the person object; opening a second tab makes two |
| A1-004 | MCP clients | Claude Code can connect to `/mcp`. | "Claude Code and Codex". | ArchOverview; MCP-01 | Integration test completes an OAuth connect as a Claude Code client and calls one tool |
| A1-005 | Sign-in | Sign-in offers passkeys. | "Passkeys, invite codes and sessions." | ArchOverview; ARC-34 | Integration test: a passkey assertion signs a registered person in |
| A1-006 | Pages and API | The Worker serves routes. | "Routes, actions and the operation catalog over JSON-RPC, SSE and WebSocket." | ArchOverview | Integration test requests a page route and gets 200 |
| A1-007 | MCP endpoint | `/mcp` serves each catalog operation as a tool. | "Each catalog operation is a tool". | ArchOverview; ArchMcp; D1 | Integration test lists tools at `/mcp` and compares the set with the catalog |
| A1-008 | OAuth issuer | The OAuth issuer at `/oauth` handles consent. | "OAuth issuer at /oauth": "Consent, tokens, device codes and connected clients." Package `@lostgradient/mcp`. | ArchOverview; ArchMcp | Integration test: a consent request to `/oauth` returns the consent page (HTTP 200) |
| A1-009 | Directory | The directory holds people. | "People, passkeys and invite codes." D1. | ArchOverview; ArchData | Schema read-back lists `people` in `DIRECTORY` |
| A1-010 | Person router | The person router checks the session or the token. | "Checks the session or the token". | ArchOverview; ArchData | Integration test: a request with a valid session and one with a valid token both pass; an invalid one is refused |
| A1-011 | Grants | Grants holds OAuth clients. | "OAuth clients, grants, tokens and device codes." D1, `storage-d1`. | ArchOverview; ArchData | Schema read-back lists `clients` in `GRANTS` |
| A1-012 | Person object | The person object holds the Inbox. | "Inbox, actions, projects, people". `storage-cloudflare`. | ArchOverview; ArchData; D3 | Integration test: a capture written through the catalog reads back from the person's object |
| A1-013 | Person object | The person object holds settings. | "Settings, How I work, time zone". | ArchOverview; ArchData | Integration test saves and reads a setting |
| A1-014 | Person object | The person object holds sessions. | "Sessions and passkey names". | ArchOverview; ArchData | Integration test lists a session after sign-in |
| A1-015 | Person object | The person object keeps the change feed: one row a write. | "The change feed: one row a write". | ArchOverview; ArchData (`changes`); ArchRealtime | Integration test: N writes produce exactly N `changes` rows |
| A1-016 | Person object | Live WebSockets are held in the person object and hibernate. | "Live WebSockets, hibernating". | ArchOverview; D5 | Preview test: an idle open socket does not keep the person object resident (the object is evicted while the socket stays open) |
| A1-017 | Person object | The person object has one alarm for reminders and runs. | "One alarm for reminders and runs". | ArchOverview; ArchBackground | Integration test: after scheduling a reminder and a run step, `getAlarm()` returns one time, the earliest |
| A1-018 | Person object | Research runs run on Weft inside the person object. | "Research runs, on Weft". Package `weft`. | ArchOverview; ArchAgents; D4 | See A2-004 (D4 spike); integration test starts a run and reads its state from the person object's Weft tables |
| A1-019 | Model provider | Model calls go to Anthropic through AI Gateway for logs, caching and spend. | "Anthropic, through AI Gateway for logs, caching and spend." Package `operative-anthropic`. | ArchOverview; ArchAgents; ArchConfig (`AI_GATEWAY_ID`) | Integration test with a stubbed gateway: a suggestion call's request goes to the host named by `AI_GATEWAY_ID`, never directly to Anthropic |
| A1-020 | Web search API | The web search API is used by research runs only. | "Research runs only. It gets the approved queries." Armorer tool. | ArchOverview; ArchAgents | Integration test: a suggestion request never calls search |
| A1-021 | Files | Files hold attachments up to 4 MB. | "Attachments up to 4 MB and exports. Browsers upload directly." R2, `hoard`. | ArchOverview | Integration test: a presigned upload of a 4 MB attachment is accepted |
| A1-022 | Push services | Web Push goes to the devices that allow it. | "Web Push to the devices that allow it." Outside Cloudflare. | ArchOverview; ArchBackground; D6 | Integration test with a stubbed push endpoint: a device that has not granted permission receives nothing |
| A1-023 | Static Assets | Svelte bundles and fonts are served as Static Assets. | "Static Assets: Svelte bundles and fonts". | ArchOverview; ArchConfig (`ASSETS`) | `wrangler.json` has an `assets` binding named `ASSETS`; GET of a built bundle path returns 200 |
| A1-024 | Queues | A queue checks each upload's size. | "Queues: Checks each upload’s size". | ArchOverview; ArchConfig (`UPLOAD_CHECKS`) | `wrangler.json` has a queue producer and consumer for `UPLOAD_CHECKS` |
| A1-025 | Cron Triggers | A cron trigger runs the daily retention sweep. | "Cron Triggers: The daily retention sweep". | ArchOverview; ArchBackground | `wrangler.json` has one `triggers.crons` entry for production |
| A1-026 | Rate Limiting | Rate Limiting covers sign-in. | "Rate Limiting: Sign-in, device codes, MCP." | ArchOverview; ArchConfig (`SIGN_IN_LIMIT`) | Integration test: exceeding `SIGN_IN_LIMIT` refuses the next sign-in attempt |
| A1-027 | Workers Logs | Logs carry request ids. | "Workers Logs: Logs with request ids". | ArchOverview | `wrangler.json` enables observability logs; a request's log line contains its request id |
| A1-028 | Analytics Engine | Usage and model spend are written to Analytics Engine. | "Analytics Engine: Usage and model spend". | ArchOverview; ArchConfig (`USAGE`); ARC-36 | `wrangler.json` has an Analytics Engine binding `USAGE`; a model call writes one data point |
| A1-029 | Workers Previews | Each branch gets its own Worker preview. | "Workers Previews: A Worker per branch". | ArchOverview; ArchConfig environments | A pushed branch produces a preview URL that answers 200 (deploy read-back) |
| A1-031 | Web app | The web app works on desktop and on phone. | "on desktop and phone". | ArchOverview; canvas note themesViewports | Browser captures at 1280 px and 390 px both render the Inbox with no horizontal scroll |
| A1-032 | Web app | The pages use the `velveteen` package. | Package label `velveteen`. | ArchOverview | `package.json` pins `velveteen`; `bun run build` exits 0 |
| A1-033 | Web app | The web app uses `backchannel-svelte`. | Package label `backchannel-svelte`. | ArchOverview; ArchPackages | `package.json` pins `backchannel-svelte`; a page query goes through its typed binding |
| A1-034 | MCP clients | The Claude connector can connect to `/mcp`. | "the Claude and ChatGPT connectors". | ArchOverview; MCP-01 | Integration test completes a connector-style OAuth connect named Claude and calls one tool |
| A1-035 | MCP clients | Every MCP client connects with OAuth. | "Each one connects with OAuth." | ArchOverview | Integration test: a `/mcp` call with no OAuth token returns 401 |
| A1-036 | Pages and API | The Worker serves the operation catalog. | "the operation catalog". | ArchOverview; ArchPackages | Integration test calls one catalog operation and gets its result |
| A1-037 | Pages and API | The catalog is served over JSON-RPC. | "JSON-RPC". | ArchOverview | Integration test calls one operation over JSON-RPC and gets a result |
| A1-038 | Pages and API | The catalog is served over SSE. | "SSE". | ArchOverview; ArchRealtime | Integration test subscribes over SSE and receives a change event |
| A1-039 | Pages and API | The catalog is served over WebSocket. | "WebSocket". | ArchOverview | Integration test subscribes over WebSocket and receives a change event |
| A1-040 | OAuth issuer | The OAuth issuer issues tokens. | "Consent, tokens, device codes and connected clients." | ArchOverview; ArchMcp | Integration test: the token endpoint returns a token for an approved consent |
| A1-041 | OAuth issuer | The OAuth issuer issues device codes. | Same board line. | ArchOverview; ArchMcp | Integration test: the device-authorization endpoint returns a device code |
| A1-042 | OAuth issuer | The OAuth issuer serves connected clients. | Same board line. | ArchOverview; ArchMcp | Integration test: connected clients lists a client after consent |
| A1-043 | Edge | Web app to Sign-in, labelled "passkey". | Aria label: "From Web app to Sign-in, with a passkey". | ArchOverview | Integration test: the web app sends a passkey assertion to sign-in and gets a session |
| A1-044 | Edge | Web app to Pages and API carries pages. | "From Web app to Pages and API: pages, calls and the live feed". | ArchOverview | Integration test: the web app fetches a page from Pages and API (200) |
| A1-045 | Edge | MCP clients to Remote MCP, labelled "tool calls". | "From MCP clients to Remote MCP, for tool calls". | ArchOverview | Integration test: an MCP client sends `tools/call` to `/mcp` |
| A1-046 | Edge | MCP clients to the OAuth issuer, labelled "connect, tokens". | "From MCP clients to the OAuth issuer, to connect". | ArchOverview | Integration test: an MCP client reaches `/oauth` to connect and collect tokens |
| A1-047 | Edge | Sign-in to Directory, labelled "passkey lookup". | "From Sign-in to Directory, to look up the passkey". | ArchOverview; ArchData | Integration test: sign-in reads a `passkeys` row from `DIRECTORY` |
| A1-048 | Edge | Pages and API to Person router, labelled "session". | "From Pages and API to Person router, with the session". | ArchOverview | Integration test: a page request reaches the person router carrying its session |
| A1-049 | Edge | Remote MCP to Person router, labelled "token". | "From Remote MCP to Person router, with the verified token". | ArchOverview | Integration test: an `/mcp` call reaches the person router with its verified token |
| A1-050 | Edge | OAuth issuer to Grants, labelled "grants". | "From OAuth issuer to Grants". | ArchOverview; ArchData | Integration test: consent writes a `grants` row to `GRANTS` |
| A1-051 | Edge | Person router to Person object, labelled "RPC". | "From Person router to that Person object, by RPC". | ArchOverview | Integration test: the router calls a method on the `PEOPLE` stub |
| A1-052 | Edge | Person object to Model provider carries suggestions. | "From Person object to Model provider, for suggestions and research". | ArchOverview; ArchAgents | Integration test with a stand-in: a suggestion request leaves the person object for the model provider through the gateway |
| A1-053 | Edge | Person object to Web search API, labelled "approved queries". | "From Person object to Web search API, approved queries only". | ArchOverview; ArchAgents | Integration test: only approved queries reach a stubbed search API |
| A1-054 | Edge | Person object to Files, labelled "upload links". | "From Person object to Files, with upload links". | ArchOverview; ArchData | Integration test: the person object returns a presigned upload link for `FILES` |
| A1-055 | Edge | Person object to Push services, labelled "reminders". | "From Person object to Push services, for reminders". | ArchOverview; ArchBackground | Integration test: a due reminder leaves the person object for a stubbed push endpoint |
| A1-056 | Legend | Boxes shown as "Barnegat code": Web app, Sign-in, Person router and Person object. | Legend "Barnegat code"; box class `own`. | ArchOverview | Documentation row: the board file marks those four boxes `own`; no product behavior |
| A1-057 | Legend | Boxes shown as "A @lostgradient package": Pages and API, Remote MCP at /mcp and OAuth issuer at /oauth. | Legend "A @lostgradient package"; class `pkg`. | ArchOverview | Documentation row: the board file marks those three boxes `pkg` |
| A1-058 | Legend | Boxes shown as "A Cloudflare product": Directory, Grants, Files and the seven boxes under "Also on Cloudflare". | Legend "A Cloudflare product"; class `cf`. | ArchOverview | Documentation row: ten boxes carry class `cf` in the board file |
| A1-059 | Legend | Boxes shown as "Outside Cloudflare": MCP clients, Model provider, Web search API and Push services. | Legend "Outside Cloudflare"; class `ext`. | ArchOverview | Documentation row: four boxes carry class `ext` in the board file |
| A1-068 | Person object | The person object tells every open tab what changed. | Caption: "which also tells every open tab what changed." | ArchOverview; ArchRealtime | Integration test: with two open tabs, a write sends an event to both |
| A1-069 | Sign-in | Sign-in offers invite codes. | "invite codes". | ArchOverview; ArchData | Integration test: an invite code is accepted at sign-up and its row shows `used by` and `used at` |
| A1-070 | Sign-in | Sign-in offers sessions. | "sessions". | ArchOverview | Integration test: sign-in creates a session that authenticates the next request |
| A1-071 | Pages and API | The Worker serves actions. | "Routes, actions". | ArchOverview | Integration test calls a Velveteen action and gets its result |
| A1-072 | MCP endpoint | Each tool at `/mcp` is checked against its grant. | "checked against its grant." | ArchOverview; ArchMcp | Integration test: a tool call outside the token's grant is refused |
| A1-073 | Directory | The directory holds passkeys. | "passkeys". | ArchOverview; ArchData | Schema read-back lists `passkeys` in `DIRECTORY` |
| A1-074 | Directory | The directory holds invite codes. | "invite codes". | ArchOverview; ArchData | Schema read-back lists `invite_codes` in `DIRECTORY` |
| A1-075 | Person router | After the check the router picks that person's object. | "then picks that person’s object." | ArchOverview | Integration test: a verified request reaches that person's object |
| A1-076 | Person router | Nothing else picks a person object. | "Nothing else picks one." | ArchOverview; ArchData | Search test: only the router module resolves a `PEOPLE` stub |
| A1-077 | Grants | Grants holds grants. | "grants". | ArchOverview; ArchData | Schema read-back lists `grants` |
| A1-078 | Grants | Grants holds tokens. | "tokens". | ArchOverview; ArchData | Schema read-back lists `tokens` |
| A1-079 | Grants | Grants holds device codes. | "device codes". | ArchOverview; ArchData | Schema read-back lists `device_codes` |
| A1-080 | Person object | The person object holds actions. | "actions". | ArchOverview; ArchData | Integration test: an action written through the catalog reads back |
| A1-081 | Person object | The person object holds projects. | "projects". | ArchOverview; ArchData | Integration test: a project written through the catalog reads back |
| A1-082 | Person object | The person object holds people. | "people". | ArchOverview; ArchData | Integration test: a person record written through the catalog reads back |
| A1-083 | Person object | The person object holds How I work. | "How I work". | ArchOverview; ArchData | Integration test saves and reads How I work |
| A1-084 | Person object | The person object holds the time zone. | "time zone". | ArchOverview; ArchData | Integration test saves and reads the time zone |
| A1-085 | Person object | The person object holds passkey names. | "passkey names". | ArchOverview; ArchData | Integration test lists a passkey name |
| A1-086 | Web search API | The web search API gets the approved queries. | "It gets the approved queries." | ArchOverview; ARC-30 | Integration test: an approved query reaches the search stub |
| A1-087 | Files | Files hold exports. | "exports". | ArchOverview; ArchBackground | Integration test: an export archive is stored under `exports/‹person›/‹date›.zip` |
| A1-088 | Files | Browsers upload directly to files. | "Browsers upload directly." | ArchOverview | Integration test: a presigned PUT from a client stores the object in R2 without passing through the Worker body |
| A1-089 | Rate Limiting | Rate Limiting covers device codes. | "device codes". | ArchOverview; ArchConfig (`DEVICE_CODE_LIMIT`) | Integration test: exceeding `DEVICE_CODE_LIMIT` refuses the next request |
| A1-090 | Rate Limiting | Rate Limiting covers MCP. | "MCP". | ArchOverview; ArchConfig (`MCP_LIMIT`) | Integration test: exceeding `MCP_LIMIT` refuses the next `/mcp` request |
| A1-091 | Edge | Web app to Pages and API carries calls. | "pages, calls, live feed". | ArchOverview | Integration test: the web app calls one operation through Pages and API |
| A1-092 | Edge | Web app to Pages and API carries the live feed. | "pages, calls, live feed". | ArchOverview | Integration test: the web app receives a live event through Pages and API |
| A1-093 | Edge | Person object to Model provider carries research. | "suggestions, research". | ArchOverview; ArchAgents | Integration test with a stand-in: a research step calls the model provider through the gateway |

## Gaps

- Claims removed or reworded after audit: "tagged for that tab" (A1-003) and "a repeated invite code is refused" (A1-005) were not on the Overview board; the second is now tied to ArchData `invite_codes`.
- Arrow directions were read from the board HTML aria labels (A1-043 to A1-055); none remains open.
- No rows exist for how the overview reaches the local environment (Miniflare); see A9.
- Claims removed after round 2: the A1-046 "register" step and the A1-021 "deleted" claim were not on the Overview board; the second is covered by A8-011.

## Removed rows

These described how the diagram is drawn, not what gets built: A1-030, A1-060, A1-061, A1-062, A1-063, A1-064, A1-065, A1-066, A1-067.
