# Design decisions

These settle what the boards leave open, and where they disagree with each other. They win over rows and boards. The owner approved the plan and the kinds of default used here on 2026-12-22, without reviewing each line, so ask the owner if one looks wrong. A line with its own date records a decision the owner made directly.

## Platform

- **Address**: production is `https://tasks.stevekinney.com`, and that hostname is the passkey relying party. Replaces A2-011 and A9-022, and the address in A2-037 and A9-047.
- **Delivery**: no pull requests. An agent merges into local `main`, pushes `main`, deploys and confirms the live page. Replaces A2-013, A2-016, A9-021, A9-042 and A9-043.
- **Preview**: one Wrangler environment named `preview`, deployed by command when an issue needs it, with its own databases and bucket. Replaces the preview for each branch in A1-029 and A9-036.
- **Before sign-in ships**: production answers its health check and a signed-out page, and refuses every request for a person's records. Until then the application is used locally with the development sign-in.
- **Long work**: Weft runs inside the person object, driven by its alarm. The spike in A2-004 is settled, so A2-018 doesn't apply.
- **Live feed**: Backchannel's hibernating WebSocket transport carries it, with server-sent events as the fallback. A2-021 doesn't apply.
- **Passkeys**: passkeys, invite codes, recovery codes and sessions come from `@lostgradient/credentials`. Replaces A3-013, A3-023, A3-047, A3-048 and A3-049.
- **Limits**: sign-in allows 5 tries a minute and `/mcp` 60 calls a minute for each client. Lists page by 50 and MCP tools by 25. The change feed keeps the last 1,000 rows or 7 days, whichever is fewer. A person can store 1 GiB of files.
- **Device codes**: 8 characters from `BCDFGHJKLMNPQRSTVWXZ`, shown as `BCDF-GHJK`, valid for 10 minutes.
- **Errors**: another person's record answers 404 with `{"error":"not_found"}`. A missing scope answers 403 with `insufficient_scope`. A cursor that is too old gets `{"type":"reload"}`.
- **Nothing to build**: A1-056 to A1-059, A2-014, A2-015, A2-025, A2-026, A4-043, A6-042, A6-054, A6-055, A6-063 and A6-064 describe the boards themselves.

## Models and research

- **Provider**: every model call goes to OpenRouter through `@lostgradient/operative` and `@lostgradient/operative-openrouter`. `OPENROUTER_API_KEY` replaces `ANTHROPIC_API_KEY`. Replaces A1-019, A3-017 and A9-015.
- **No AI Gateway**: OpenRouter reports cost and enforces a monthly limit, and the gateway would store prompts. Replaces A3-075, A7-003, A7-017 and A9-014.
- **Privacy**: every request sends `data_collection: "deny"` and `zdr: true`. Settings says requests go to OpenRouter, that providers may not train on or keep them, and that some may hold text briefly for abuse checks.
- **Model choice**: Settings offers one model for suggestions and one for research (rows B25-096 to B25-098). Every suggestion and run records its model.
- **Budget**: $50 a month across suggestions and research, enforced by Barnegat and by the limit on the OpenRouter key.
- **Search**: Exa, called by Barnegat's own search tool, which refuses a query the person didn't approve. The interface never names it. Settles A2-007.
- **Research limits**: 5 minutes, 40 pages and $0.50 for each run by default. A brief holds at most 4,000 characters.
- **Suggested wording**: one suggestion, shown to read first with Edit, Done and Cancel. Nothing saves until the person confirms. Replaces the three options in A7-001 and A7-004.

## Every screen

- Durations are spelled out: "1 hour", never "60 minutes" or "min".
- Copy never uses a middle dot as a separator, and never names a device a person may not be using: say "this device".
- Long text is edited as rich text in place, with no Write and Preview tabs (2026-12-21).
- A failed load shows an alert with "Try again" and leaves working controls usable. A failed save keeps what was typed.
- Touch targets are at least 44 pixels in each direction, even where a board draws them smaller.
- Counts are left out while they load or when they fail. Singular and zero have their own wording.

## Shell, capture and Inbox

- **00**: Profile opens Settings. When several banners apply, the order is signed out, offline, back online.
- **02**: no Done view. The offline callout sits in the Inbox only.
- **03**: offer to split a capture with two or more lines. "Add to Inbox" then saves one capture.
- **29**: Add saves the note and photos with the capture, then clears them. Online success reads "Saved to Inbox"; a failure queues the capture. A photo over 4 MB is refused when it's attached.
- **59**: "Put back in Inbox" makes the capture unprocessed again. "Show older" loads the next page. An empty filter reads "Nothing here yet".
- **65**: a set-aside capture offers Edit and Discard. Editing a queued capture prefills it and keeps its place. The first copy in `PhoneQueue.dc.html` is the design; the second is stale.

## Clarify

- **04**: Confirm is always the fourth step, and its Save commits. A failed draft save reads "Draft not saved. Retrying…".
- **05**: a failed Undo or Redo keeps the receipt and offers "Try again".
- **06**: Save is disabled, with the reason, until a flagged answer is settled. "The capture" line shows on all three branches.
- **07**: the footer button is "Save", not "Continue".
- **08**: follow-up copy follows the date field. Save is disabled until the person, agreement and commitment are chosen. "Someone new…" gets a name field.
- **09**: conflict buttons are "Choose a project", "Choose a person", "Choose a context" and "Save unlinked". An ended session offers "Sign in".
- **10**: the button reads "Apply changes". "Move them to another project" gets a project select.
- **31b**: a suggestion that arrives after the person has typed offers "Use the suggestion" and "Dismiss".

## Daily work

- **01**: a hidden action lists only real causes. "Anywhere" with nothing fitting shows no explanation. An unestimated group reads "1 thing, unestimated". Hide an empty side card.
- **13**: "Add a date" offers only dates that aren't set. A schedule has an interval and a start date. Overdue help reads "<N> days ago. Shows as due on Home."
- **14**: "Fulfilled" is a confirmation. Nothing saves until the button.
- **15**: date help on the person's own promise reads "What you said". "Remind me" moves the follow-up date and drops the badge.
- **17**: a project with a recorded wait is Waiting, not missing a next action. A future-dated action with no wait reads "The next action isn’t available until <date>."
- **18**: moving an item with no project chosen blocks the save. "Closes right away" still needs the button.
- **19**: "Use this wording" and "Keep mine" stay, because they compare a suggestion with the person's own words. "Move" opens a menu of the other groups. On a conflict, "See the latest" shows both versions, and "Keep my choices" dismisses it until the next save checks again.
- **20**: "Edit" is an inline form. An empty person page keeps the "New topic" field.
- **24**: commands also list People, Library, Settings, Capture and New project. The first result is selected in every mode. The results list is at most 440 pixels tall.
- Rows B12-002, B14-008, B14-009, B15-011, B16-031, B18-008, B19-014 and B20-008 correct mistakes in the prototype. Build the row.

## Time, Library and review

- **21**: an appointment is a button that opens its detail. Delete confirms in place. Day items show no times. "Linked to" is a searchable list.
- **22**: a reference opens its item, an area opens Projects filtered to it, and a checklist opens its items and confirms before it creates actions. A tickler gets a date field. A blank name disables "Add".
- **23**: "On a date…" is preselected, and the date must be in the future. "Start something" offers Action, preselected, or Project. A failure reads "Nothing changed."
- **26**: a deferred row reads "Deferred: <reason>", and an empty reason doesn't count the row. "Use the latest" reloads and clears. "Keep my answer" saves against the latest.
- **60**: the finished screen offers the "What happened?" note after the last tick. Notes save when the field loses focus, with retry. The progress line reads "minutes left".

## Settings and access

- **25**: a context has a "Remove" button and an area an "Archive" button. Add and Rename use an inline name field. Limits are positive, and the monthly cap is at least the limit for one run. Sections live at `/settings/<section>`.
- **25**: quiet hours start as 22:00 to 07:00. An export link lasts 24 hours.
- **47**: recovery codes share the sign-in limit. Cancelling a new passkey shows the notice in B47-032.
- **62**: Allow returns to the client, not to Settings.
- **69**: a disabled Allow shows the same hint as board 62. The permission list looks like board 62's.

## Planning and the assistant

- **48**: How I work holds at most 20,000 characters. Leaving with unsaved changes asks first. The side list and the document show one set of rules. Deleting a rule offers Undo.
- **49**: a promise counts toward the Save count. Undo disappears once it no longer applies. A suggestion is read first, with Edit, Done and Cancel.
- **50**: Skip moves to the next question and keeps a linked capture. Rule switches include the rule in their names. After an answer, focus moves to the next answer. The saved state is the card on the board.
- **51**: the handle works by drag, touch and keyboard, and each step's menu also has "Move up" and "Move down". By hand, the heading is "Steps".
- **52**: show the exact queries before every Start. A run that ends at a limit names the limit.
