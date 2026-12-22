# A6. Remote MCP: connect, call, disconnect

Board file: `documentation/design/boards/ArchMcp.dc.html`. Source revision `canvas 1797489821-c33b`. Caption: "Every operation in the catalog can be an MCP tool. A client gets only the scopes the person ticked, and every call runs the same checks and code as the web app." Groups: "Connect, once", "Every call", "Disconnect", "No browser on that machine".

Precedence: the board's scopes table still marks `lists:organize` and `research:start` "Not yet: decision D1". D1 (decided 2026-12-15, the board's own A2) puts full MCP in the MVP, so D1 wins for `lists:organize`; for `research:start` D1 says "Research waits for research runs".

| ID | Area | Obligation | Constraint or interface | Source | Check |
| --- | --- | --- | --- | --- | --- |
| A6-001 | MCP endpoint | A call to `/mcp` with no token is refused with 401 and a pointer. | "Claude Code calls /mcp"; "No token yet."; "401 and a pointer". Package `mcp/http`. | ArchMcp; MCP-01 | Integration test: POST `/mcp` without `Authorization` returns 401 with a `WWW-Authenticate` header pointing at resource metadata |
| A6-002 | Discovery | Resource metadata names the issuer and its scopes. | "Resource metadata names the issuer and its scopes." | ArchMcp | Integration test: GET the metadata URL returns the issuer (`/oauth`) and a scope list equal to the set of scopes the consent screen can grant |
| A6-003 | Registration | A client can register with a client metadata document, or with dynamic registration. | "With a client metadata document, or dynamic registration." `mcp/oauth`. | ArchMcp; A4 `clients` | Integration test: both registration paths produce a `clients` row |
| A6-004 | Sign in | The person signs in with their passkey in their own browser. | "With the person’s passkey, in their own browser." | ArchMcp; A1 sign-in | Browser or integration test: the authorization request lands on the sign-in page and completes with a passkey |
| A6-005 | Consent | Consent is board 62. | "Board 62." | ArchMcp; board 62 (McpConsent) | Browser assertion: the consent page renders at its route |
| A6-006 | Tokens | Tokens are issued for the ticked scopes only. | "For the ticked scopes, bound to this /mcp." | ArchMcp; ARC-33 | Integration test: a token issued with only `inbox:capture` is refused on a read tool |
| A6-007 | Scopes | Scope `lists:read` lets a client read Inbox captures, actions, projects, people, Waiting For and reference. | `lists:read`: "Read Inbox captures, actions, projects, people, Waiting For and reference." | ArchMcp scopes table; MCP-02 | Integration test: with `lists:read`, read tools succeed; without it they are refused |
| A6-008 | Scopes | Scope `lists:closed` lets a client include completed and cancelled records. | `lists:closed`: "Include completed and cancelled records." | ArchMcp scopes table; MCP-02 | Integration test: without `lists:closed` a read excludes closed records; with it they are included |
| A6-009 | Scopes | Scope `inbox:capture` lets a client add plain-text captures marked with the client's name. | `inbox:capture`: "Add plain-text captures, marked with the client’s name." | ArchMcp scopes table; MCP-03 | Integration test: with the scope, `inbox.capture` succeeds and the item records the client's name |
| A6-010 | Scopes | Scope `lists:organize` lets a client clarify, edit, complete and delete. | `lists:organize`: "Clarify, edit, complete and delete." | ArchMcp scopes table; D1 won over the table's consent cell | Integration test: with the scope an organize tool succeeds; without it the call is refused as out of scope |
| A6-011 | Scopes | Scope `research:start` lets a client start research runs within the limits in Settings. | `research:start`: "Start research runs within the limits in Settings." | ArchMcp scopes table; D1 ("Research waits for research runs") | The scope string `research:start` is defined in `packages/protocol/` |
| A6-012 | Tool call | A `tools/call` for `inbox.capture` carries the bearer token. | "inbox.capture, with the bearer token." | ArchMcp | Integration test: `tools/call inbox.capture` with a valid bearer creates one capture |
| A6-013 | Bearer check | The bearer check verifies the issuer. | "Issuer, audience, expiry, and a grant that’s still current." | ArchMcp; ARC-33 | Integration test: a token with a wrong issuer returns 401 |
| A6-014 | Scope check | `requireScopes` asks for `inbox:capture` first on a capture call. | "requireScopes asks for inbox:capture first." `mcp/http`. | ArchMcp | Integration test: a token without the scope gets an insufficient-scope refusal before the operation runs |
| A6-015 | Router | The person router picks the object for the token's person. | "Picks the object for the token’s person." | ArchMcp; A4 | Integration test with two people: a token for one never touches the other's object |
| A6-016 | Operation | The call runs the same catalog code the web app calls. | "The same catalog code the web app calls." Package `backchannel`. | ArchMcp caption | Test: the tool and the web route resolve to one operation implementation (same handler reference) |
| A6-017 | Live | A change made over MCP appears in open tabs, marked from Claude Code. | "Open tabs show it, marked from Claude Code." | ArchMcp | Integration test: an open tab's rendering of an item captured over `/mcp` includes the client's name |
| A6-018 | Connected clients | Connected clients is board 67 in Settings, with Disconnect. | "Board 67, in Settings: Disconnect." | ArchMcp; D1; MCP-01 | Browser assertion: Settings lists each connected client with a Disconnect control |
| A6-019 | Disconnect | Disconnect calls `revokeConnectedApp`, which ends the grant and its tokens. | "revokeConnectedApp ends the grant and its tokens." `connected-apps`. | ArchMcp; ARC-33 | Integration test: after revoke, the grant row is ended and its tokens no longer validate |
| A6-020 | Disconnect | The next call after revoke fails the bearer check. | "Fails the bearer check. The client must connect again." | ArchMcp; ARC-33 | Integration test: the next `/mcp` call with the revoked token returns 401 |
| A6-021 | Device code | A client with no browser asks `/oauth` for a device code. | "Asks /oauth for a device code."; group "No browser on that machine". | ArchMcp; D9 | Integration test: the device-code request returns a device code and a link |
| A6-022 | Device code | The client shows a device code of grouped characters with a hyphen, with a link to open elsewhere. | "Like BCDF-GHJK, with a link to open elsewhere." BCDF-GHJK is an example; length and alphabet are not given. | ArchMcp | Unit test: the shown code contains one hyphen and non-empty text on each side, and a link is shown with it |
| A6-023 | Device code | A new Barnegat page lets a signed-in person approve the code. | "A new Barnegat page, signed in and rate-limited." | ArchMcp; D9; board 69 (DeviceCode) | Browser test: the page requires sign-in and approves a valid code |
| A6-024 | Device code | The client's next poll collects the tokens after approval. | "The client’s next poll collects them." | ArchMcp | Integration test: a poll before approval returns pending; a poll after approval returns tokens |
| A6-025 | MCP offer | `/mcp` offers a tool for each catalog operation marked for MCP, with that operation's own schema and checks. | "A tool for each catalog operation marked for MCP, with that operation’s own schema and checks." | ArchMcp; D1 ("every operation is a tool"); MCP-04 | Integration test: the tool list matches the operations marked for MCP and each tool's input schema equals the catalog's. D1 says every operation; the board says "marked for MCP": see Gaps. |
| A6-026 | MCP offer | A `changes` tool exists that a client polls with a cursor. | "A changes tool that a client polls with a cursor, built from the catalog’s subscription." | ArchMcp | Integration test: `tools/list` at `/mcp` includes `changes`; a call with a cursor returns changes |
| A6-027 | MCP offer | MCP App pages at `ui://` exist. | "MCP App pages (ui://)". | ArchMcp | Integration test: a `ui://` resource is listed by `/mcp` |
| A6-028 | Transport | `/mcp` speaks Streamable HTTP. | "Streamable HTTP at /mcp". | ArchMcp | Integration test: a Streamable HTTP `initialize` at `/mcp` succeeds |
| A6-029 | Transport | The same tools are available over stdio for local development. | "The same tools over stdio, for local development." | ArchMcp | Test: run the stdio server, call `tools/list`, and compare with the HTTP list |
| A6-030 | Rate limit | `/mcp` is rate-limited. | `MCP_LIMIT` (A9); "Rate Limiting: Sign-in, device codes, MCP." | ArchOverview; ArchConfig | Integration test: exceeding `MCP_LIMIT` returns a refusal |
| A6-031 | Consent label | The consent screen shows "Read your lists" for `lists:read`. | "Yes: Read your lists". | ArchMcp; board 62 | Browser assertion: the consent page has a permission labelled "Read your lists" |
| A6-032 | Consent label | The consent screen shows "Include closed records" for `lists:closed`. | "Yes: Include closed records". | ArchMcp; board 62 | Browser assertion: the label "Include closed records" is present |
| A6-033 | Consent label | The consent screen shows "Add captures" for `inbox:capture`. | "Yes: Add captures". | ArchMcp; board 62 | Browser assertion: the label "Add captures" is present |
| A6-034 | Consent label | The consent screen shows the "Organize your lists" permission, unticked, for `lists:organize`. | Board cell reads "Not yet: decision D1"; the label "Organize your lists" comes from D1 and the screens. | D1; board 62 (McpConsent); board 69 (DeviceCode). D1 won over the table cell | Browser assertion: the label "Organize your lists" is present and unticked on board 62's screen |
| A6-035 | Consent label | The consent screen does not yet offer `research:start`. | Board cell: "Not yet: decision D1". | ArchMcp; D1 | Browser assertion: the consent page has no research permission |
| A6-036 | MCP offer | Claude can show the MCP App pages. | "MCP App pages (ui://) that Claude can show". | ArchMcp | Integration test: the host-facing resource list includes the page resources |
| A6-038 | MCP offer | Tools only those pages call stay hidden from the model. | "Tools only those pages call stay hidden from the model." | ArchMcp | Integration test: a page-only tool is absent from the model-visible tool list |
| A6-039 | Transport | `/mcp` is stateless. | "stateless". | ArchMcp; ArchRealtime | Integration test: `initialize` returns no session id and a second call works with the bearer token alone |
| A6-040 | Transport | `/mcp` supports protocol version `2026-07-28`. | "2026-07-28". | ArchMcp | Integration test: `initialize` with `2026-07-28` succeeds |
| A6-041 | Transport | `/mcp` supports protocol version `2025-11-25`. | "2025-11-25". | ArchMcp | Integration test: `initialize` with `2025-11-25` succeeds |
| A6-042 | Scopes table | The scopes table has the column "Scope". | Table header. | ArchMcp | Documentation row: string search of the board for "Scope" exits 0 |
| A6-043 | Scopes | A client gets only the scopes the person ticked. | "A client gets only the scopes the person ticked". | ArchMcp | Integration test: for each of the four consent scopes, a token ticked for only that scope succeeds on that scope's tools and is refused on every other scope's tools |
| A6-045 | Call flow | `tools/call` goes to the Bearer check. | Edge "From tools/call to Bearer check". | ArchMcp | Integration test: a `tools/call` with an invalid token returns 401 before any operation runs |
| A6-054 | Heading | The board has a heading "Scopes". | Heading. | ArchMcp | Documentation row: string search exits 0 |
| A6-055 | Heading | The board has a heading "What /mcp offers". | Heading. | ArchMcp | Documentation row: string search exits 0 |
| A6-056 | Consent | Nothing is ticked until the person chooses. | "Nothing is ticked until they choose." | ArchMcp; board 62 | Browser assertion: every permission checkbox is unticked on first render |
| A6-057 | Tokens | Tokens are bound to this `/mcp`. | "bound to this /mcp." | ArchMcp; ARC-33 | Integration test: a token for another audience is refused |
| A6-058 | Bearer check | The bearer check verifies the audience. | "Audience". | ArchMcp | Integration test: a token with a wrong audience returns 401 |
| A6-059 | Bearer check | The bearer check verifies the expiry. | "expiry". | ArchMcp | Integration test: an expired token returns 401 |
| A6-060 | Bearer check | The bearer check verifies a grant that's still current. | "a grant that’s still current." | ArchMcp; ARC-33 | Integration test: a token whose grant was revoked returns 401 |
| A6-061 | Disconnect | After revoke the client must connect again. | "The client must connect again." | ArchMcp | Integration test: after revoke only a fresh connect yields a working token |
| A6-062 | Device code | The approve page is rate-limited. | "signed in and rate-limited." | ArchMcp; ArchConfig (`DEVICE_CODE_LIMIT`) | Integration test: exceeding `DEVICE_CODE_LIMIT` refuses the next approve request |
| A6-063 | Scopes table | The scopes table has the column "Lets a client". | Table header. | ArchMcp | Documentation row: string search exits 0 |
| A6-064 | Scopes table | The scopes table has the column "On the consent screen". | Table header. | ArchMcp | Documentation row: string search exits 0 |

## Gaps

- Board 62's consent copy for the "Organize your lists" permission is on board 62, not here; this board shows only the scope table.
- The scopes table row for `research:start` reads "Not yet: decision D1", which D1 does not settle beyond "Research waits for research runs"; whether `research:start` is advertised before research ships is unsaid.
- A6-022: the board gives one example code; the alphabet, length and expiry are not stated. Claims removed after audit: the "four consonants" shape and the "absent from the discovery metadata" claim for `research:start`.
- No refusal status or body is named for an insufficient scope (only that `requireScopes` runs).
- D1 says "every operation is a tool"; the board says "each catalog operation marked for MCP". Not reconciled.
- Rows deleted after round 2: A6-037 (capture review and research report) made board examples a requirement; the examples are only in A6-027's quoted text. Claims removed: the "unrelated grant with the same client display name", "user code" and "once" claims were not on the MCP board.

## Removed rows

These described how the diagram is drawn, not what gets built: A6-044, A6-046, A6-047, A6-048, A6-049, A6-050, A6-051, A6-052, A6-053, A6-065, A6-066, A6-067, A6-068, A6-069, A6-070, A6-071, A6-072, A6-073, A6-074, A6-075.
