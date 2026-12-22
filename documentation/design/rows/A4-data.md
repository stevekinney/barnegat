# A4. Where data lives, and who can reach it

Board file: `documentation/design/boards/ArchData.dc.html`. Source revision `canvas 1797489821-c33b`. Title: "Where data lives, and who can reach it". Caption: "Each person’s records stay in their own object. The Worker reaches an object only through the person router, and only with the id from a verified session or token."

| ID | Area | Obligation | Constraint or interface | Source | Check |
| --- | --- | --- | --- | --- | --- |
| A4-001 | Request | A request can carry a session cookie from the web app. | "Carries a session cookie from the web app, or a bearer token from an MCP client." | ArchData | Integration test: a request with a valid session cookie resolves to the person |
| A4-002 | Person router | The router reads the person id from the verified session or token, and from nowhere else. | "Reads the person id from the verified session or token, and from nowhere else." Barnegat middleware. | ArchData; ARC-01 | Integration test: a person id in a URL, a form field and a header is ignored when it differs from the session's person |
| A4-003 | Person router | Only the person router picks a person object. | "Only the person router picks a person object, by the id in the verified session or token." | ArchData rules | Lint or search test: `PEOPLE.idFromName` or equivalent appears only in the person router module |
| A4-004 | Person router | Someone else's id answers 404. | "Someone else’s id answers 404." | ArchData rules | Integration test with two synthetic people: person A requesting person B's record id gets HTTP 404 |
| A4-005 | Sign-in | Sign-in checks the passkey. | "Checks the passkey, then starts a session in the person’s object." | ArchData | Integration test: an invalid passkey assertion is refused |
| A4-006 | OAuth issuer | The OAuth issuer handles consent. | "Consent, tokens and revocation." | ArchData; ArchMcp | Integration test: a consent request returns the consent page |
| A4-007 | Files | Files live in one R2 bucket. | "R2 bucket, one prefix for each person." | ArchData; ArchConfig | `wrangler.json` has one R2 binding `FILES` |
| A4-008 | Files | Attachment keys follow `attachments/‹person›/‹id›`. | `attachments/‹person›/‹id›` | ArchData | Unit test on the key builder returns the exact shape |
| A4-009 | Files | Export keys follow `exports/‹person›/‹date›.zip`. | `exports/‹person›/‹date›.zip` | ArchData; ArchBackground | Unit test on the key builder returns the exact shape |
| A4-010 | Files | R2 holds bytes only. | "Bytes only". | ArchData | Integration test: a stored object has no person-visible name or size metadata beyond the bytes |
| A4-011 | Files | Browsers upload with a presigned link. | "Browsers upload with a presigned link". | ArchData; A8 | Integration test: a browser-style PUT to a presigned link stores the object |
| A4-012 | Person object | The Person Durable Object is bound as `PEOPLE`. | "The Person Durable Object, bound as PEOPLE". | ArchData; D3 | `wrangler.json` binding `PEOPLE` to class `Person` |
| A4-013 | Person object tables | Table `items` holds captures. | `items`: "captures, actions, projects, someday, reference". | ArchData | Integration test: a capture written reads back from `items` |
| A4-014 | Person object tables | Table `people` exists in the person object. | `people`. | ArchData | Schema read-back lists `people` |
| A4-015 | Person object tables | Table `contexts` exists. | `contexts`. | ArchData | Schema read-back lists `contexts` |
| A4-016 | Person object tables | Table `reviews` exists. | `reviews`. | ArchData | Schema read-back lists `reviews` |
| A4-017 | Person object tables | Table `settings` holds the time zone. | `settings`: "time zone, assistant and research limits". | ArchData | Test saves and reads the time zone |
| A4-018 | Person object tables | Table `sessions` exists. | `sessions`. | ArchData | Schema read-back lists `sessions` |
| A4-019 | Person object tables | Table `attachments` holds name, size and R2 key. | `attachments`: "name, size, R2 key". | ArchData | Schema read-back lists the three columns |
| A4-020 | Person object tables | Table `changes` is the change feed with version, kind, id and time. | `changes`: "version, kind, id, time: the change feed". | ArchData; A5 | Schema read-back lists the four columns |
| A4-021 | Person object tables | Table `research_runs` exists. | `research_runs` "and Weft’s own tables". | ArchData; D4 | Schema read-back lists `research_runs` |
| A4-022 | Person object tables | Table `alarm_work` holds the next reminders and run steps. | `alarm_work`: "the next reminders and run steps". | ArchData; A8 | Schema read-back lists `alarm_work` |
| A4-023 | Person object | Open WebSockets are held in the person object. | "Open WebSockets are held here too, tagged by tab, and hibernate when idle." | ArchData | Integration test: an open socket is held by the person object |
| A4-024 | Directory | The directory is a D1 database read from the primary. | "D1 database, read from the primary." Binding `DIRECTORY`. | ArchData; ArchConfig | Integration test: a person written to `DIRECTORY` is found by the next sign-in lookup with no delay |
| A4-025 | Directory | Table `people` holds id, display name and status. | `people`: "id, display name, status". | ArchData | Schema read-back lists the columns |
| A4-026 | Directory | Table `passkeys` holds credential id, person id, public key and sign count. | `passkeys`: "credential id, person id, public key, sign count". | ArchData | Schema read-back lists the columns |
| A4-027 | Directory | Table `invite_codes` holds hash, used by and used at. | `invite_codes`: "hash, used by, used at". | ArchData | Schema read-back lists the columns; no raw code column |
| A4-028 | Grants | Grants is a D1 database the OAuth issuer owns. | "D1 database the OAuth issuer owns." Binding `GRANTS`. | ArchData | `wrangler.json` has D1 binding `GRANTS`; only the issuer module imports it |
| A4-029 | Grants | Table `clients` holds clients registered, or from a metadata document. | `clients`: "registered, or from a metadata document". | ArchData; ArchMcp | Integration test registers a client both ways and finds a row for each |
| A4-030 | Grants | Table `grants` holds person, client, scopes and last used. | `grants`: "person, client, scopes, last used". | ArchData | Schema read-back lists the columns |
| A4-031 | Grants | Table `codes` holds hashes only. | `codes`, `tokens`: "hashes only". | ArchData | Test: after issuing a code, no stored value equals the raw code |
| A4-032 | Grants | Table `device_codes` holds hashes only. | `device_codes`: "hashes only". | ArchData | Test: no stored value equals the displayed code |
| A4-033 | Rules | Every write bumps the person's version. | "Every write bumps the person’s version in the same transaction, and adds a row to the change feed." | ArchData rules; ArchRealtime; ARC-09 | Integration test: after one write, the version has increased by one |
| A4-034 | Rules | Schema changes are additive. | "Schema changes are additive." | ArchData rules | A test scans migration files and exits non-zero on `DROP` or any statement that removes a column or table |
| A4-035 | Rules | Sign-in and token checks read the directory and grants from the primary, so a revoked grant fails on the next call. | "Sign-in and token checks read the directory and grants from the primary, so a revoked grant fails on the next call." | ArchData rules; ARC-33 | Integration test: revoke a grant, then the next `/mcp` call with its token gets 401 |
| A4-036 | Rules | A model sees only what the person approved: the records a suggestion needs. | "A model sees only what the person approved: the records a suggestion needs, or a public research brief." | ArchData rules; ARC-25 | Integration test: the recorded model request body contains only records the feature's declared inputs name |
| A4-037 | Rules | Push messages are encrypted for the device so push services can't read them. | "Push messages are encrypted for the device, so push services can’t read them." | ArchData rules; D6 | Test: the payload sent to a stubbed push endpoint is ciphertext that decrypts with the device's key |
| A4-038 | Edge | A request goes to the person router with its cookie or token. | "From A request to Person router, with its cookie or token". | ArchData | See A4-001 and A4-002 |
| A4-039 | Edge | The person router goes down to the person object by person id. | "From Person router down to Person object, by person id". | ArchData | Integration test: the router resolves the `PEOPLE` stub by the verified person id |
| A4-040 | Edge | Sign-in goes down to the directory by credential id. | "From Sign-in down to Directory, by credential id". | ArchData | Integration test: sign-in reads the `passkeys` row by credential id |
| A4-041 | Edge | The OAuth issuer goes down to grants. | "From OAuth issuer down to Grants"; label "client, grant". | ArchData | Integration test: the issuer reads and writes `clients` and `grants` rows |
| A4-042 | Edge | The person object issues presigned upload links to files. | "From Person object to Files, with presigned upload links"; label "upload links". | ArchData | Integration test: the person object returns a presigned link for the person's R2 prefix |
| A4-043 | Legend | Boxes shown as "Barnegat code": Person router, Sign-in and Person object. | Legend; class `own`. | ArchData | Documentation row: three boxes carry class `own` in the board file |
| A4-045 | Person object tables | Table `waiting_for` exists. | `waiting_for`. | ArchData | Schema read-back lists `waiting_for` |
| A4-046 | Person object tables | Table `areas` exists. | `areas`. | ArchData | Schema read-back lists `areas` |
| A4-047 | Person object tables | Table `how_i_work` exists. | `how_i_work`. | ArchData | Schema read-back lists `how_i_work` |
| A4-048 | Person object tables | Table `passkey_names` exists. | `passkey_names`. | ArchData | Schema read-back lists `passkey_names` |
| A4-049 | Files | A queue checks each file's real size. | "a queue checks each file’s real size." | ArchData; A8 | Integration test: after an upload, the queue consumer records the object's real size |
| A4-050 | Person object | The person object uses SQLite. | "with SQLite". | ArchData; D3 | `wrangler.json` migration lists `Person` under `new_sqlite_classes` |
| A4-051 | Person object | The person object is named by the person id. | "named by the person id." | ArchData | Unit test: the stub is resolved with `idFromName(personId)` |
| A4-052 | Rules | The version bump happens in the same transaction as the write. | "in the same transaction". | ArchData rules; ARC-09 | Integration test: a forced failure after the write rolls back the version bump |
| A4-053 | Rules | Every write adds a row to the change feed. | "adds a row to the change feed." | ArchData rules | Integration test: each write adds one `changes` row |
| A4-054 | Rules | Each object runs migrations in a transaction. | "Each object runs them in a transaction". | ArchData rules | Integration test: a migration that fails midway leaves the schema unchanged |
| A4-055 | Rules | An object runs migrations the first time it wakes after a deploy. | "the first time it wakes after a deploy." | ArchData rules | Integration test: after a deploy with a new migration, the first request to a person's object finds the new schema |
| A4-056 | Request | A request can carry a bearer token from an MCP client. | Same board text. | ArchData | Integration test: a request with a valid bearer token resolves to the person |
| A4-057 | Sign-in | Sign-in starts a session in the person's object. | "starts a session in the person’s object." | ArchData | Integration test: a `sessions` row exists after a valid passkey sign-in |
| A4-058 | OAuth issuer | The OAuth issuer handles tokens. | "Consent, tokens and revocation." | ArchData | Integration test: the token endpoint returns a token |
| A4-059 | OAuth issuer | The OAuth issuer handles revocation. | Same board text. | ArchData | Integration test: a revoked grant's token fails the next call |
| A4-060 | Files | Files have one prefix for each person. | "one prefix for each person." | ArchData | Integration test: keys written for person A start with person A's id after `attachments/` or `exports/` |
| A4-061 | Files | Names, sizes and keys live in the person object. | "names, sizes and keys live in the person object." | ArchData | Integration test: an attachment's name, size and key are read from `attachments` |
| A4-062 | Person object tables | Table `items` holds actions. | `items`. | ArchData | Integration test: an action written reads back from `items` |
| A4-063 | Person object tables | Table `items` holds projects. | `items`. | ArchData | Integration test: a project written reads back from `items` |
| A4-064 | Person object tables | Table `items` holds someday. | `items`. | ArchData | Integration test: a someday record written reads back from `items` |
| A4-065 | Person object tables | Table `items` holds reference. | `items`. | ArchData | Integration test: a reference record written reads back from `items` |
| A4-066 | Person object tables | Table `settings` holds the assistant limit. | `settings`. | ArchData | Test saves and reads the assistant limit |
| A4-067 | Person object tables | Table `settings` holds the research limit. | `settings`. | ArchData | Test saves and reads the research limit |
| A4-068 | Person object tables | Weft's own tables exist in the person object. | "and Weft’s own tables". | ArchData; D4 | Schema read-back lists Weft's tables (outcome of D4 decides their names) |
| A4-069 | Person object | Open sockets are tagged by tab. | "tagged by tab". | ArchData | Integration test: each socket carries a tag naming its tab |
| A4-070 | Person object | Open sockets hibernate when idle. | "hibernate when idle." | ArchData; D5 | See A2-005; preview test shows an idle socket does not keep the object resident |
| A4-071 | Grants | Table `tokens` holds hashes only. | `tokens`: "hashes only". | ArchData | Test: after issuing a token, no stored value equals the raw token |

## Gaps

- The board says "Someone else’s id answers 404" but names no body or error shape.
- Table column types, indexes and foreign keys are not on the board; ARC-01 and ARC-02 (cross-owner association rejection) are not shown here.
- No retention rule per table beyond A8's sweep.
- Claims removed after round 2: the "a request with neither is refused" claim (A4-001) and the `getTags` check (A4-023) were not on the Data board.

## Removed rows

These described how the diagram is drawn, not what gets built: A4-044, A4-072, A4-073.
