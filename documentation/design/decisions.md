# Design decisions

These settle what the boards leave open, and where they disagree with each other. They win over rows and boards. The owner approved the plan and the kinds of default used here on 2026-12-22, without reviewing each line, so ask the owner if one looks wrong. A line with its own date records a decision the owner made directly.

## Platform

- **Address**: production is `https://tasks.lostgradient.com`, and that hostname is the passkey relying party. Replaces A2-011 and A9-022, and the address in A2-037 and A9-047.
- **Delivery**: no pull requests. An agent merges into local `main`, pushes `main`, deploys and confirms the live page. Replaces A2-013, A2-016, A9-021, A9-042 and A9-043.
- **Preview**: one Wrangler environment named `preview`, deployed by command when an issue needs it, with its own databases and bucket. Replaces the preview for each branch in A1-029 and A9-036.
- **Before sign-in ships**: production answers its health check and a signed-out page, and refuses every request for a person's records. Until then the application is used locally with the development sign-in.
- **Long work**: Weft runs inside the person object, driven by its alarm. The spike in A2-004 is settled, so A2-018 doesn't apply.
- **Live feed**: Backchannel's hibernating WebSocket transport carries it, with server-sent events as the fallback. A2-021 doesn't apply.
- **Passkeys**: passkeys, invite codes, recovery codes and sessions come from `@lostgradient/credentials`. Replaces A3-013, A3-023, A3-047, A3-048 and A3-049.
- **Limits**: sign-in allows 5 tries a minute and `/mcp` 60 calls a minute for each client. Lists page by 50 and MCP tools by 25. The change feed keeps the last 1,000 rows or 7 days, whichever is fewer. A person can store 1 GiB of files.
- **Device codes**: 8 characters from `BCDFGHJKLMNPQRSTVWXZ`, shown as `BCDF-GHJK`, valid for 10 minutes.
- **Errors**: another person's record answers 404 with `{"error":"not_found"}`. A missing scope answers 403 with `insufficient_scope`. A cursor that is too old gets a message with `"type": "reload"` and the cursor to continue from.
- **Features that ship later**: a control, badge, link or sentence about a feature that hasn't shipped isn't shown, and copy never promises it. The issue that ships the feature adds it, restores the drawn copy and checks the row again.
- **Storage**: the person object's records and the directory are ordinary SQL tables. `storage-cloudflare` holds Weft's state, and `storage-d1` holds the OAuth grants. Narrows A3-014 and A3-087.
- **Change rows**: one row for each write, keyed by the person's version. `kind` and `id` name the main record, and one more column lists every record the write changed.
- **Who the person is**: always the one in the verified session or token. There is no configured owner.
- **Settings modules**: a workspace has an `environment-configuration.ts`, with one schema, only when it reads a setting (2026-12-22). `packages/domain` and `packages/protocol` read none. Narrows A3-021, A3-054 and A9-028.
- **Packages beside ours**: `svelte`, `zod` and `@tanstack/svelte-query` are run-time dependencies beside the `@lostgradient` packages, because A1-002, A9-028 and A3-080 call for them (2026-12-22). Any other one needs a line here. Narrows A3-064.
- **Test helpers**: `@lostgradient/testing` isn't published, so A3-055 doesn't apply.
- **Nothing to build**: A1-056 to A1-059, A2-014, A2-015, A2-025, A2-026, A4-043, A6-042, A6-054, A6-055, A6-063 and A6-064 describe the boards themselves.

## Models and research

- **Provider**: every model call goes to OpenRouter through `@lostgradient/operative` and `@lostgradient/operative-openrouter`. `OPENROUTER_API_KEY` replaces `ANTHROPIC_API_KEY`. Replaces A1-019, A3-017 and A9-015.
- **No AI Gateway**: OpenRouter reports cost and enforces a monthly limit, and the gateway would store prompts. Replaces A3-075, A7-003, A7-017 and A9-014.
- **Privacy**: every request sends `data_collection: "deny"` and `zdr: true`. Settings says requests go to OpenRouter, that providers may not train on or keep them, and that some may hold text briefly for abuse checks.
- **Model choice**: Settings offers one model for suggestions and one for research (rows B25-096 to B25-098). Every suggestion and run records its model.
- **Budget**: $50 a month for suggestions, plus a separate $10 a month for research that counts both model calls and searches (2026-12-22). Settings can change the research cap and shows what each has spent. Barnegat enforces both for each person, and the OpenRouter key's $60 monthly limit is the total stop.
- **Suggestions**: on from the start, and prepared when a capture is opened (2026-12-22). They never skip a question.
- **Page requests**: Exa fetches pages, and only addresses from the approved brief or its own results. Barnegat drops a page whose returned address differs from the one it asked for.
- **Restarts**: a research run resumes at its recorded step. "Interrupted" shows only when that step can't safely be repeated. Narrows B52-043 and B52-055.
- **Research from a connected client**: it can propose a run, never start one. The label is "Propose research". Replaces the wording in A6-011 and A6-035, and B62-022 then applies only to a permission that doesn't exist.
- **MCP App page**: there is one, a finished research report, and it ships with research. It covers A3-046, A6-027, A6-036 and A6-038.
- **Search**: Exa, called by Barnegat's own search tool, which refuses a query the person didn't approve. The interface never names it. Settles A2-007.
- **Research limits**: 5 minutes, 40 pages and $0.50 for each run by default. A brief holds at most 4,000 characters.
- **Suggested wording**: one suggestion, shown to read first with Edit, Done and Cancel. Nothing saves until the person confirms. Replaces the three options in A7-001 and A7-004.

## Every screen

- The working app wins over the rows, the numbered boards, and any undated line below about a single screen (2026-12-22). It doesn't override the rules in this section: its middle dots, its "60 minutes" and its small touch targets aren't copied.
- Loupe wins over the working app wherever one of its checks fails (2026-12-22). A rule that is wrong is fixed in Loupe first.
- Durations are spelled out: "1 hour", never "60 minutes" or "min".
- Copy never uses a middle dot as a separator, and never names a device a person may not be using: say "this device".
- Long text is edited as rich text in place, with no Write and Preview tabs (2026-12-21).
- The formatting toolbar is one Tab stop with arrow keys inside it, and its show and hide button sits on the label's row before it, as Cinder's MarkdownField builds them. Narrows B03-016, B03-033 and B48-019.
- A failed load shows an alert with "Try again" and leaves working controls usable. A failed save keeps what was typed.
- Touch targets are at least 44 pixels in each direction, even where a board draws them smaller.
- Counts are left out while they load or when they fail. Singular and zero have their own wording.

## Shell, capture and Inbox

- **00**: Profile opens its own page, as in the working app: the display name and the passkeys (2026-12-22). It ships with sign-in. When several banners apply, the order is signed out, offline, back online.
- **00**: the Inbox item shows how many captures are unprocessed, 0 included, and no other item has a count (2026-12-22).
- **00**: status banners sit at the top of the main column, and the page below moves down to make room (2026-12-22). The sidebar and the phone's tab bar never move. Narrows B00-047 to B00-049. The owner chose this over a banner along the bottom.
- **00**: the page for a missing address links to the home page from its brand mark, and to the Inbox from its button (2026-12-22).
- **02**: "To do" and "Done" switch the Inbox, as in the working app (2026-12-22). Done lists what was ticked off or clarified, newest day first, and can't be edited there. The quick-add placeholder is "What’s on your mind?". The offline callout sits in the Inbox only.
- **03**: offer to split a capture with two or more lines. "Add to Inbox" then saves one capture.
- **29**: Add saves the note and photos with the capture, then clears them. Online success reads "Saved to Inbox"; a failure queues the capture. A photo over 4 MB is refused when it's attached.
- **02**: ticking a capture off gives it a third outcome, done, beside clarified and discarded.
- **03**: a capture is stored exactly as typed. Trimming only decides whether it's blank. When it's split, a line is a paragraph or list item that isn't empty, and each new capture gets the note.
- **29**: under 760 pixels this screen replaces the capture sheet everywhere.
- **29**: a capture owns its photos. Confirming moves them to the first action or project it creates, and Undo moves them back. Otherwise they stay with the capture and are deleted with it.
- **59**: history lists captures that were clarified, ticked off, discarded or put back, not ones never handled. Its search works from the start, so B59-018 doesn't apply.
- **59**: "Put back in Inbox" makes the capture unprocessed again. "Show older" loads the next page. An empty filter reads "Nothing here yet".
- **65**: a set-aside capture offers Edit and Discard. Editing a queued capture prefills it and keeps its place. The first copy in `PhoneQueue.dc.html` is the design; the second is stale.

## Clarify

- **04**: Confirm is always the fourth step, and its Save commits. A failed draft save reads "Draft not saved. Retrying…".
- **04**: by hand there are four short steps, with nothing preselected (2026-12-22). Meaning confirms or rewords the text and offers "Discard it". Decision is the question in B06-004. Details is board 8 for an action, a choice of project, action or loose idea with an optional date for someday, and optional links for reference. Confirm is B04-067. "Next" moves on from the first three steps, and only Confirm has "Save". Board 8 starts with no choice, so "Next" is disabled with "Choose how it moves forward." Narrows B04-049, B06-009, B07-012, B08-009, B08-011 and B08-017. The assistant later fills in the same steps.
- **04**: when a draft is stale, an alert shows both versions with "Use the latest" and "Keep my answers".
- **31b**: the card replaces the editable title only for suggested action wording, in the summary and on Confirm. Its caption, B31b-001, isn't built.
- **05**: a failed Undo or Redo keeps the receipt and offers "Try again".
- **06**: "Next" is disabled, with the reason, until a flagged answer is settled. "The capture" line shows on all three branches.
- **07**: by hand, the question appears when a word in the capture matches the first or full name of two or more people. "More likely" shows only when exactly one of them is linked to the chosen project.
- **08**: time offers 5, 15, 30 and 45 minutes, 1 hour, 2 hours and "Not set". An action stores a list of contexts, and the screen edits one.
- **08**: follow-up copy follows the date field. "Next" is disabled until the person, agreement and commitment are chosen. "Someone new…" gets a name field.
- **09**: conflict buttons are "Choose a project", "Choose a person", "Choose a context" and "Save unlinked". An ended session offers "Sign in".
- **10**: the button reads "Apply changes". "Move them to another project" gets a project select.
- **31b**: a suggestion that arrives after the person has typed offers "Use the suggestion" and "Dismiss".

## Daily work

- **01**: a hidden action lists only real causes. "Anywhere" with nothing fitting shows no explanation. An unestimated group reads "1 thing, unestimated". Hide an empty side card.
- **01**: a deadline needs attention when it's overdue or within 7 days. A promise does once its expected or follow-up date passes, or after 7 days when it has neither (2026-12-22).
- **13**: the title is edited in place, and each link has a picker. A status menu offers Next, Later, Someday and Cancel, with Undo.
- **13**: a repeat keeps the board's three choices, with Cinder's ScheduleBuilder inside "On a schedule".
- **13**: "Add a date" offers only dates that aren't set. A schedule has an interval and a start date. Overdue help reads "<N> days ago. Shows as due on Home."
- **14**: "Fulfilled" is a confirmation. Nothing saves until the button.
- **14**: "Ask me again on Home" saves that the promise was kept and leaves the action blocked. Home then shows it under Needs attention with "Ready now?". Escape saves nothing.
- **15**: "Mark received" saves at once, with Undo, when the promise blocks nothing.
- **15**: date help on the person's own promise reads "What you said". "Remind me" moves the follow-up date and drops the badge.
- **17**: a project with a recorded wait is Waiting, not missing a next action. A future-dated action with no wait reads "The next action isn’t available until <date>."
- **17**: a project page shows the waiting panel, not the "No next action" strip, whenever the attention table says Waiting. Narrows B17-011. The table also wins over the examples in B16-011 and B16-033.
- **17**: a project can be deleted (2026-12-22). "Delete project" is in its menu, and an inline confirmation counts what it affects. Its actions, promises and reference stay, with no project, and the open actions of a Someday project become Someday actions. Its files, plan and notes go with it. The project is hidden everywhere at once. Receipts say "Deleted project". Undo is on the notice, and the project's old address offers "Restore" for 30 days, after which it is removed for good. Restoring brings back only links that haven't changed since, and lists what it left alone.
- **18**: "Complete it" on a repeating action ends the series, and the result line says so.
- **18**: moving an item with no project chosen blocks the save. "Closes right away" still needs the button.
- **19**: "Use this wording" and "Keep mine" stay, because they compare a suggestion with the person's own words. "Move" opens a menu of the other groups. On a conflict, "See the latest" shows both versions, and "Keep my choices" dismisses it until the next save checks again.
- **20**: "Add a person" sits above the list and opens the same form as "Edit". With nobody yet, the list reads "No people yet".
- **20**: two people can be merged (2026-12-22). "Merge with…" in a person's menu picks the person to keep and lists what moves. Every link and agenda topic moves to the person kept, and the other name still finds them. The kept person's name, relationship and area win, and the other person's notes are added under their name. A record linked to both keeps one link. A promise between them names the same person twice, and the confirmation says so. Undo is on the notice and in the kept person's menu for 30 days, with the same rule for links changed since. An old link to the merged person opens the one kept.
- **20**: "Edit" is an inline form. An empty person page keeps the "New topic" field.
- **24**: search matches any part of a title or a capture's text, ignoring case. Captures are the last group and open Clarify. A discarded one opens Capture history at its row. Replaces the destination in B24-029.
- **24**: commands also list People, Library, Settings, Capture and New project. The first result is selected in every mode. The results list is at most 440 pixels tall.
- Rows B12-002, B14-008, B14-009, B15-011, B16-031, B18-008, B19-014 and B20-008 correct mistakes in the prototype. Build the row.

## Time, Library and review

- **21**: an appointment is a button that opens its detail. Delete confirms in place. Day items show no times. "Linked to" is a searchable list.
- **22**: a reference opens its item, an area opens Projects filtered to it, and a checklist opens its items and confirms before it creates actions. A tickler gets a date field. A blank name disables "Add".
- **22**: adding a checklist to a project asks which project, and each ticked item becomes a next action (2026-12-22).
- **23**: an action's own reminder opens the action, which offers "Remind me <date>" and "Dismiss". Completing it or changing the date also settles it.
- **23**: an item with a date and no time comes back at the start of that day in the person's time zone.
- **23**: "On a date…" is preselected, and the date must be in the future. "Start something" offers Action, preselected, or Project. A failure reads "Nothing changed."
- **26**: "Resolved" records an answer and changes nothing else. "Defer…" also sets aside a missing next action until the next review.
- **26**: Home shows one row, "N items not reviewed", that links to the list (2026-12-22). An item leaves it once it's changed or answered. Replaces the separate rows in B26-022.
- **26**: when a later review day has passed, an unfinished review offers "Continue" and "Start a new review". The second keeps the old answers in history.
- **26**: a deferred row reads "Deferred: <reason>", and an empty reason doesn't count the row. "Use the latest" reloads and clears. "Keep my answer" saves against the latest.
- **60**: the finished screen offers the "What happened?" note after the last tick. Notes save when the field loses focus, with retry. The progress line reads "minutes left".

## Settings and access

- **25**: a context has a "Remove" button and an area an "Archive" button. Add and Rename use an inline name field. Limits are positive, and the monthly cap is at least the limit for one run. Sections live at `/settings/<section>`.
- **25**: quiet hours start as 22:00 to 07:00. An export link lasts 24 hours.
- **25**: a notification shows the title and the reason, and opens that item (2026-12-22). Ones held overnight become one, such as "3 things came back", that opens Home.
- **25**: a revoked device loses its open live feed at once.
- **25**: until the assistant ships, "Group available work into sessions" and a link "Edit How I work" sit in General.
- **25**: the time zone comes from the browser on first use, or Los Angeles if it's unknown. The list holds every time zone. Contexts start as Calls, Home, Computer and Errands.
- **25**: the shell ships before Cinder's theme switch has a 3:1 outline and a failed state (2026-12-22). Until BAR-5 finishes both, B25-081 waits and Loupe's UI-264 on the theme switch is the one failure allowed.
- **25**: archiving an area moves everything in it that isn't finished, and the dialog counts it all.
- **47**: an invite code lasts 7 days. The last passkey can never be removed, even with a recovery code on file.
- **47**: recovery codes share the sign-in limit. Cancelling a new passkey shows the notice in B47-032.
- **62**: every operation names its permission or says it isn't offered to clients. Sign-in, sessions, passkeys, codes, connected clients, file contents, permanent deletion and exports are never offered. A client with Organize may confirm a clarification. One with only Capture can't.
- **62**: a second connection from the same client is allowed. B62-024 shows only when the same installation asks again.
- **62**: Allow returns to the client, not to Settings.
- **69**: a disabled Allow shows the same hint as board 62. The permission list looks like board 62's.

## Planning and the assistant

- **48**: How I work holds at most 20,000 characters. Leaving with unsaved changes asks first. The side list and the document show one set of rules. Deleting a rule offers Undo.
- **49**: skipped and unanswered rows become linked captures. Text with nothing to do stays with the original in history. "Keep in Inbox" splits nothing off. Narrows B49-031.
- **49**: the Inbox decides that a capture holds several things by counting its lines and sentences. Nothing goes to a model until "Sort it out" is pressed.
- **50**: a saved capture stays in the Inbox while a question is unanswered, and is otherwise clarified.
- **49**: a promise counts toward the Save count. Undo disappears once it no longer applies. A suggestion is read first, with Edit, Done and Cancel.
- **50**: Skip moves to the next question and keeps a linked capture. Rule switches include the rule in their names. After an answer, focus moves to the next answer. The saved state is the card on the board.
- **48**: a proposed rule waits outside the document and never reaches a model until it's added.
- **51**: "Break it into steps" is on every open action that doesn't repeat. The hint shows only when an estimate reaches the size setting. The action's own project is preselected when it has one.
- **51**: available-from, reminder, promise and people move to the first step, the deadline to the last, and files to the project.
- **19**: nothing starts ticked by hand, so B19-006 applies once the assistant suggests ideas.
- **51**: the handle works by drag, touch and keyboard, and each step's menu also has "Move up" and "Move down". By hand, the heading is "Steps".
- **52**: "Research this" on an action starts a brief filled from its title. "Draft the searches" sends only the brief to the model. Nothing is searched or fetched before Start.
- **52**: show the exact queries before every Start. A run that ends at a limit names the limit.
