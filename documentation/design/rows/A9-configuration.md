# A9. Configuration, secrets and environments

Board file: `documentation/design/boards/ArchConfig.dc.html`. Source revision `canvas 1797489821-c33b`. Caption: "environmentalist reads one schema per workspace from the Worker’s bindings. Secrets are marked in the schema, so they never reach a log or a page."

| ID | Area | Obligation | Constraint or interface | Source | Check |
| --- | --- | --- | --- | --- | --- |
| A9-001 | Configuration flow | Cloudflare configuration holds bindings per environment. | "Bindings and plain settings, per environment, plus secrets set by command." | ArchConfig | `wrangler.json` has bindings per environment |
| A9-002 | Configuration | Secrets are redacted in logs. | "Secrets redacted in logs". | ArchConfig | Unit test: logging the configuration prints a redaction marker for each secret |
| A9-003 | Configuration | Pages receive only `toPublic()` output. | "toPublic() for pages." | ArchConfig | Integration test: a rendered page's data contains `vapidPublicKey` and no secret value |
| A9-004 | Bindings | Binding `PEOPLE` is a Durable Object (SQLite) for the `Person` class, used as one object per person. | `PEOPLE`: "The Person class: one object per person". | ArchConfig; D3 | `wrangler.json` read: binding name `PEOPLE`, class `Person`, SQLite migration |
| A9-005 | Bindings | Binding `DIRECTORY` is a D1 database for people, passkeys and invite codes. | `DIRECTORY`. | ArchConfig | `wrangler.json` read: `d1_databases` entry `DIRECTORY` |
| A9-006 | Bindings | Binding `GRANTS` is a D1 database for the OAuth issuer's storage. | `GRANTS`. | ArchConfig | `wrangler.json` read: `d1_databases` entry `GRANTS` |
| A9-007 | Bindings | Binding `FILES` is an R2 bucket for attachments and exports. | `FILES`. | ArchConfig | `wrangler.json` read: `r2_buckets` entry `FILES` |
| A9-008 | Bindings | Binding `UPLOAD_CHECKS` is a Queue for R2 upload events. | `UPLOAD_CHECKS`. | ArchConfig | `wrangler.json` read: producer `UPLOAD_CHECKS` |
| A9-009 | Bindings | Binding `ASSETS` is Static Assets for Svelte bundles and fonts. | `ASSETS`. | ArchConfig | `wrangler.json` read: `assets` binding `ASSETS` |
| A9-010 | Bindings | Binding `SIGN_IN_LIMIT` is Rate Limiting for sign-in. | `SIGN_IN_LIMIT`. | ArchConfig | `wrangler.json` read: rate-limit binding `SIGN_IN_LIMIT` |
| A9-011 | Bindings | Binding `USAGE` is Analytics Engine for usage and model spend. | `USAGE`. | ArchConfig; ARC-36 | `wrangler.json` read: `analytics_engine_datasets` binding `USAGE` |
| A9-012 | Bindings | A daily Cron Trigger exists. | "Daily trigger". | ArchConfig; A8-017 | `wrangler.json` read: one `triggers.crons` entry |
| A9-013 | Settings | `PUBLIC_ORIGIN` is a setting: the canonical HTTPS address for OAuth discovery. | `PUBLIC_ORIGIN` (setting): "The canonical HTTPS address: OAuth discovery, the passkey relying party, links". | ArchConfig; D11 | Integration test: OAuth discovery metadata urls begin with `PUBLIC_ORIGIN` |
| A9-014 | Settings | `AI_GATEWAY_ID` is a setting naming the AI Gateway every model call goes through. | `AI_GATEWAY_ID` (setting). | ArchConfig; A7-017 | Unit test: schema requires it; a model call uses the gateway it names |
| A9-015 | Secrets | `ANTHROPIC_API_KEY` is a secret for the model provider. | `ANTHROPIC_API_KEY` (secret). | ArchConfig | Schema test marks it `secret()`; absent from `wrangler.json` vars |
| A9-016 | Secrets | `SEARCH_API_KEY` is a secret for the research search provider. | `SEARCH_API_KEY` (secret). | ArchConfig; D7 | Schema test marks it `secret()`; the provider itself is open (A2-007) |
| A9-017 | Settings | `VAPID_PUBLIC_KEY` is a setting for Web Push and pages may see it. | `VAPID_PUBLIC_KEY` (setting), "pages may see it". | ArchConfig; D6 | Unit test: `toPublic()` includes it |
| A9-018 | Secrets | `VAPID_PRIVATE_KEY` is a secret that signs Web Push messages. | `VAPID_PRIVATE_KEY` (secret). | ArchConfig | Schema test marks it `secret()`; `toPublic()` excludes it |
| A9-019 | Secrets | `R2_ACCESS_KEY_ID` is a secret that signs presigned upload and download links. | `R2_ACCESS_KEY_ID`; the board's "secret" cell spans this and `R2_SECRET_ACCESS_KEY` (HTML shows one cell for both). | ArchConfig | Schema test marks it `secret()` |
| A9-020 | Environments | Local runs Miniflare under `velveteen dev`. | "Runs Miniflare under velveteen dev, at a named local address". | ArchConfig; D8 | `velveteen dev` starts and a request to its address returns 200 |
| A9-021 | Environments | Preview is a Workers Preview for each pull request. | "A Workers Preview for each pull request". | ArchConfig | Pull request read-back: each open pull request has a preview URL |
| A9-022 | Environments | Production runs at `barnegat.lostgradient.workers.dev` until a domain is registered. | "barnegat.lostgradient.workers.dev until a domain is registered". | ArchConfig; D11 (full URL `https://barnegat.lostgradient.workers.dev`) | Deploy read-back: GET of the production origin returns 200 |
| A9-023 | Environments | Local passkeys are made for the local address. | Passkeys row: Local "Made for the local address". | ArchConfig | Integration test: a local passkey's relying-party id equals the local hostname |
| A9-024 | Environments | Local sign-in is a development sign-in. | Sign-in row: Local "A development sign-in, left out of production builds". | ArchConfig; brief owner decisions | Browser test: `velveteen dev` offers a development sign-in |
| A9-025 | Environments | Locally there are no deploys. | Deploys row, Local: "None". | ArchConfig | `.github` workflows have deploy jobs only on `push` and on merge to `main` |
| A9-026 | Configuration flow | The Worker's `env` is what the runtime hands the Worker on every request. | "What the runtime hands the Worker on every request." | ArchConfig | Unit test: the record source is built from the `env` of the current request |
| A9-027 | Configuration flow | `createEnvironmentRecordSource` reads that record with no file system and no process. | "createEnvironmentRecordSource reads that record, with no file system and no process." | ArchConfig | Test: the configuration module imports nothing from `node:fs` or `process` (import check exits 0) |
| A9-028 | Configuration flow | `environment-configuration.ts` holds one Zod schema per workspace. | "one Zod schema per workspace". | ArchConfig; ArchPackages | Each workspace has one schema; a missing required key fails parsing |
| A9-029 | Configuration flow | Secrets in the schema are marked with `secret()`. | "secrets marked with secret()". | ArchConfig | Schema test: each secret in A9-015 to A9-019 and A9-041 is marked |
| A9-030 | Configuration flow | Typed configuration has camelCase keys. | "camelCase keys". | ArchConfig | Unit test: parsing `PUBLIC_ORIGIN` yields `publicOrigin` |
| A9-031 | Preview | A preview has its own `PEOPLE` namespace, made automatically. | "Its own namespace, made automatically". | ArchConfig | Preview read-back: the preview's namespace id differs from production |
| A9-032 | Preview | A preview uses a separate `DIRECTORY` database. | "A separate preview database". | ArchConfig | `wrangler.json` read: preview `DIRECTORY` id differs from production |
| A9-033 | Preview | A preview uses a separate `GRANTS` database. | "A separate preview database". | ArchConfig | `wrangler.json` read: preview `GRANTS` id differs from production |
| A9-034 | Preview | A preview uses a separate `FILES` bucket. | "A separate preview bucket". | ArchConfig | `wrangler.json` read: preview bucket name differs from production |
| A9-035 | Preview | In a preview, `UPLOAD_CHECKS` is not consumed. | "Not consumed". | ArchConfig; A8 | `wrangler.json` read: no queue consumer in the preview environment |
| A9-036 | Preview | In a preview, `ASSETS` is built for each preview. | "Built for each preview". | ArchConfig | Preview deploy serves the bundle built from its own commit |
| A9-037 | Preview | In a preview, the rate-limit bindings use the same limits. | "The same limits". | ArchConfig | `wrangler.json` read: preview limits equal production limits |
| A9-039 | Bindings | Binding `DEVICE_CODE_LIMIT` is Rate Limiting for device codes. | `DEVICE_CODE_LIMIT`. | ArchConfig | `wrangler.json` read: rate-limit binding `DEVICE_CODE_LIMIT` |
| A9-040 | Bindings | Binding `MCP_LIMIT` is Rate Limiting for `/mcp`. | `MCP_LIMIT`. | ArchConfig | `wrangler.json` read: rate-limit binding `MCP_LIMIT` |
| A9-041 | Secrets | `R2_SECRET_ACCESS_KEY` is a secret that signs presigned upload and download links. | `R2_SECRET_ACCESS_KEY` (secret). | ArchConfig | Schema test marks it `secret()` |
| A9-042 | Environments | A preview deploys on each push to the branch. | Deploys row, Preview: "Each push to the branch". | ArchConfig | CI read-back: a push to a branch produces a preview deploy |
| A9-043 | Environments | Production deploys on each merge to `main`. | Deploys row, Production: "Each merge to main, by the owner." | ArchConfig; owner decision 2026-12-15 (D13 merge rule): the "by the owner" half is overruled; an agent may merge | CI read-back: a merge to `main` produces a production deploy |
| A9-044 | Configuration flow | Secrets are set by command. | "plus secrets set by command." | ArchConfig | `wrangler secret list` shows each secret in A9-015 to A9-019 and A9-041 |
| A9-045 | Bindings | The daily trigger runs the retention sweep. | "The retention sweep". | ArchConfig; A8 | Integration test: the scheduled handler runs the sweep |
| A9-046 | Bindings | The daily trigger exists in production only. | "Production only". | ArchConfig | `wrangler.json` read: `triggers.crons` absent in the preview environment |
| A9-047 | Settings | `PUBLIC_ORIGIN` is the passkey relying party. | "the passkey relying party". | ArchConfig | Integration test: the relying-party id equals the host of `PUBLIC_ORIGIN` |
| A9-048 | Settings | `PUBLIC_ORIGIN` is used for generated links. | "links". | ArchConfig | Integration test: a generated link begins with `PUBLIC_ORIGIN` |
| A9-049 | Environments | Local runs at a named local address. | "at a named local address". | ArchConfig | The start command prints an address and a request to it returns 200 |
| A9-050 | Environments | Local object data is local SQLite. | "Local SQLite for objects". | ArchConfig | A record written locally is present after restarting `velveteen dev` |
| A9-051 | Environments | Local D1 data is local SQLite. | "D1". | ArchConfig | A `DIRECTORY` row written locally is present after restarting `velveteen dev` |
| A9-052 | Environments | Local R2 data is local. | "R2". | ArchConfig | An R2 object written locally is present after restarting `velveteen dev` |
| A9-053 | Environments | Production uses production data. | Data row, Production: "Production data". | ArchConfig | Deploy read-back: production bindings are the production ids |
| A9-054 | Environments | Preview passkeys are made for the preview address. | Passkeys row: Preview "Made for the preview address". | ArchConfig | Integration test: a preview passkey's relying-party id equals the preview hostname |
| A9-055 | Environments | Production passkeys are made for the production address. | Passkeys row: Production "Made for the production address". | ArchConfig; D11 | Integration test: a production passkey's relying-party id equals the production hostname |
| A9-056 | Environments | Preview passkeys don't work in production. | "they don’t work in production". | ArchConfig | Integration test: a preview-made passkey assertion is refused by production |
| A9-057 | Environments | The development sign-in is left out of production builds. | "left out of production builds". | ArchConfig | A search of the production build output for the development sign-in module name exits 1 |
| A9-058 | Environments | Preview sign-in is invite codes. | Sign-in row: Preview "Invite codes". | ArchConfig | Integration test: a preview sign-up requires an invite code |
| A9-059 | Environments | Production sign-in is invite codes. | Sign-in row: Production "Invite codes". | ArchConfig | Integration test: a production sign-up requires an invite code |
| A9-038 | Preview | In a preview, `USAGE` is tagged with the environment. | "Tagged with the environment". | ArchConfig | Preview test: a data point carries the environment tag |

## Gaps

- The board lists no preview or production values for `PUBLIC_ORIGIN` beyond the production hostname; the preview address pattern is not named.
- The A9 rows give no secret-setting procedure ("secrets set by command" is the only text) and no rotation rule.
- Rate limit numbers (requests and period) are not on the board.
- The board's Cloudflare product for each binding is given but no `wrangler.json` field names; the checks assume the standard Wrangler fields.
- Claims removed after audit: the "non-HTTPS value fails schema validation" check (A9-013) and the `bun run dev` check (A9-020) were not on the board. A9-043 keeps the board's "by the owner" text in its constraint and records the D13 merge rule as the source that won.
- Claims removed after round 2: the "development sign-in route (404)" claim (A9-024) was not on the board, which says "left out of production builds".

## Removed rows

These described how the diagram is drawn, not what gets built: .
