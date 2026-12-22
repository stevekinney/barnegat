# A5. One change, live everywhere

Board file: `documentation/design/boards/ArchRealtime.dc.html`. Source revision `canvas 1797489821-c33b`. Caption: "A capture on the phone shows up in an open laptop tab within a second, and Claude Code finds it the next time it looks. The person’s version number is the cursor for all of them." Lanes: Phone (the web app), Worker (routes and the catalog), Person object (records and the feed), Laptop tab (the web app, open), Claude Code (over remote MCP).

| ID | Area | Obligation | Constraint or interface | Source | Check |
| --- | --- | --- | --- | --- | --- |
| A5-001 | Capture | A capture on the phone calls `inbox.capture` with a client id. | "inbox.capture, with a client id". | ArchRealtime step 1 | Integration test: the request to `inbox.capture` carries a client id |
| A5-002 | Capture | The Worker runs `capture()` after the session check. | "capture(), after the session check". | ArchRealtime step 1 | Integration test: with no session the call is refused and `capture()` does not run |
| A5-003 | Capture | A write inserts the item. | "One transaction: insert the item, version 41 → 42, change row 42." (inserts the item; the rule is restated in A5-034 and A5-035) | ArchRealtime; ArchData rules | Integration test: one capture inserts one item |
| A5-004 | Capture | The Worker answers the phone "saved; the Inbox shows it". | Edge Worker to Phone: "saved; the Inbox shows it". | ArchRealtime step 1 | Integration test: the capture response is a success and the Inbox query then includes the item |
| A5-005 | Live feed | The cache drops the Inbox queries. | "The cache drops the Inbox queries and refetches the ones on screen." | ArchRealtime; `backchannel-svelte` | Test: on an inbox change event, every Inbox query key is invalidated |
| A5-006 | Live feed | An open laptop tab receives the new event over its WebSocket. | "event 42, over the tab’s WebSocket" (42 is the example version). | ArchRealtime step 1 | Integration test: after a write at version V+1, a second open tab's socket receives an event with version V+1 |
| A5-007 | Live feed | A capture shows in an open laptop tab within a second. | "within a second". | ArchRealtime caption; ARC-38 | Integration test: time from capture response to the second tab's event is under 1000 ms on a local runtime |
| A5-008 | Wake and replay | A tab that wakes from sleep subscribes from the last event it saw. | "subscribe from event 40" (40 is the example cursor). | ArchRealtime step 2 | Integration test: a tab with last event N subscribes with cursor N |
| A5-009 | Wake and replay | The feed replays every event after the cursor, then stays live. | "replays 41 and 42, then stays live" (41 and 42 are the example events). | ArchRealtime step 2 | Integration test: with cursor N and writes N+1 and N+2, those events arrive in order, then a new write arrives live on the same socket |
| A5-010 | Wake and replay | A cursor older than the feed keeps gets "reload". | "A cursor older than the feed keeps gets “reload”, and the tab refetches everything." | ArchRealtime why-this-shape | Integration test: after the feed is pruned past N, subscribing from N-1 returns a "reload" event. The retention size is not on the board (see Gaps). |
| A5-011 | MCP catch-up | Claude Code calls the `changes` tool with a cursor via `/mcp`. | "changes tool from 40, via /mcp" (40 is the example cursor). | ArchRealtime step 3; ArchMcp | Integration test: `tools/call changes` with cursor N returns changes after N |
| A5-012 | MCP catch-up | The tool returns the events after the cursor and the next cursor. | "events 41 and 42, cursor 42" (the example). | ArchRealtime step 3 | Integration test: with cursor N and writes N+1, N+2 the tool returns those two events and next cursor N+2 |
| A5-013 | Cursor | The person's version number is the cursor for the phone, the laptop tab and Claude Code. | "The person’s version number is the cursor for all of them." | ArchRealtime caption; A4 `changes` | Unit test: the cursor value equals `changes.version` for every subscriber type |
| A5-014 | Hibernation | An idle tab's WebSocket hibernates. | "An idle tab’s WebSocket hibernates, so open tabs cost almost nothing." | ArchRealtime; D5 (spike) | See A2-005; preview read-back shows the object evicted while a tab is open |
| A5-015 | Fallback | If a WebSocket can't connect, the same feed is served over SSE. | "If a WebSocket can’t connect, the same feed is served over SSE." | ArchRealtime | Integration test: with WebSocket upgrade blocked, an SSE subscription returns the same events for the same cursor |
| A5-016 | MCP | `/mcp` is stateless; MCP clients poll the `changes` tool with a cursor instead of holding a stream. | "/mcp is stateless, so MCP clients poll the changes tool with a cursor instead of holding a stream." | ArchRealtime; ArchMcp | Integration test: `initialize` returns no `Mcp-Session-Id`; a `changes` call with only the cursor and bearer token succeeds |
| A5-017 | Live feed | A change made over MCP appears in open tabs marked with the connecting client's name. | "Open tabs show it, marked from Claude Code." (stated on ArchMcp "Live", not on this board) | ArchMcp (the board that states it); ArchRealtime shows only the client id | Integration test: an open tab's rendering of an item captured over `/mcp` includes the client's name |
| A5-018 | Capture | A failed write leaves the item, the version and the change row all unchanged. | "One transaction". | ArchRealtime; ARC-09 | Integration test: force a failure mid-write; none of the three changes |
| A5-019 | Live feed | The cache refetches the queries on screen. | "refetches the ones on screen." | ArchRealtime | Test: on an inbox event, only mounted queries refetch |
| A5-020 | Wake and replay | After "reload" the tab refetches everything. | "the tab refetches everything." | ArchRealtime | Test: on a "reload" event every mounted query refetches |
| A5-021 | Hibernation | The object wakes only to send. | "The object wakes only to send." | ArchRealtime | Preview or integration test: an idle open socket causes no object wake until a write |
| A5-022 | Hibernation | Open tabs cost almost nothing while idle. | "so open tabs cost almost nothing." | ArchRealtime | Preview read-back: with 10 idle open tabs the object is evicted (hibernated) |
| A5-024 | Edge | The person object returns the item at its new version to the Worker. | Edge: "From Person object back to Worker: the item at version 42" (42 is the example). | ArchRealtime | Integration test: the person object's response carries the item and its new version |
| A5-033 | Edge | The Worker answers the phone with "saved". | Edge: "From Worker back to Phone: saved". | ArchRealtime | Integration test: the response to the phone is a success |
| A5-034 | Capture | A write moves the person's version forward by one. | "version 41 → 42" (example). | ArchRealtime; ArchData rules | Integration test: from version V one write leaves version V+1 |
| A5-035 | Capture | A write adds a change row carrying the new version. | "change row 42" (example). | ArchRealtime; ArchData rules | Integration test: one write adds a `changes` row with the new version |

## Gaps

- The feed's retention (how many rows or how long) is not given, so "older than the feed keeps" has no number.
- The board names the "reload" event but gives no wire shape or event name beyond the word.
- Claims reworded after audit: the example numbers 41, 42 and 40 now appear as examples of a rule; the "source field" in A5-017 is removed because the board does not draw one.
- The performance target ARC-38 (within one second of pressing Return) applies to M2; the board repeats "within a second" without a measurement method.
- Claims removed after round 2: "the stored change row records the client id" (A5-001) and "zero invocations" (A5-022) were not on the board; `changes` columns are "version, kind, id, time".

## Removed rows

These described how the diagram is drawn, not what gets built: A5-023, A5-025, A5-026, A5-027, A5-028, A5-029, A5-030, A5-031, A5-032, A5-036, A5-037.
