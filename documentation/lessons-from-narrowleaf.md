# Lessons from Narrowleaf

Narrowleaf was an earlier Getting Things Done application by the same owner, with the same shape: one Cloudflare Worker, and a SQLite Durable Object for each person. This page keeps what building it taught us that still applies to Barnegat. Read the section for the area you're about to change.

These are lessons, not requirements. The design canvas decides: where a lesson and a decision (D1–D13) or a board disagree, follow the canvas. A lesson that describes a lint rule, a required check or a monitor isn't approval to build one. Propose it to the owner first.

Most of the evidence is in the public repository `stevekinney/narrowleaf` at commit `3bbd879`, mostly in `documentation/decisions/`. The numbers in parentheses below are decision records there.

## Isolation and sign-in

- Only the person router picks a person object, using the id in a verified session or token, and never one from a URL, a form field or a header (board A4). A person object holds one person's records, so its tables need no owner column, and someone else's id answers 404 (0004).
- Tests alone can't hold that line, because they only try the field names their author thought of. A lint rule that stops any other module from calling the `PEOPLE` binding would catch the rest.
- Ship a test with every authorization change, and see that test fail before you trust it. Break the check (for example, trust the cookie's person id without comparing the secret), watch the test fail on its assertion rather than on a timeout, then restore the check.
- A passkey lives in two stores that can't commit together: its key in the directory, its name in the person object. When adding one, write the directory row first. Removing one has two rules. The list must never show a passkey that can't sign in, because someone could then remove their only working one, and a removed passkey must never still sign in. Neither order of deletes keeps both rules if the second delete fails, so record that a removal has started and finish it on a retry. Decide from the directory, not the list, whether a passkey is the last one.
- The development sign-in changes who you are, never what you can touch (0042). It works on local hosts only, and everything after the session check runs the production path. Search the built bundle for development-only code: Narrowleaf's development routes answered 404 in production while its sample-data function still shipped in the Worker.

## Data and writes

- Write plain SQL (0006). Schema changes only add, and each step runs in one transaction with the version bump that records it (0017). The previous Worker must still work against the new schema, or you can't roll back a deploy. Remove a column in a later deploy, once no deployed code reads it.
- The client creates each record's id, so a retry finds the first write instead of making a second. Save that id with the draft: Narrowleaf could create a duplicate when someone reloaded during "Saving…", because the restored draft came back under a new id.
- Page through lists with a keyset cursor, never an offset, so rows added or completed elsewhere don't shift the next page (0015).
- Every write bumps the person's version in the same transaction (0018). Boards A4 and A5 build the change feed on it.
- Store a time zone for each person, and use it for every date and day boundary the server renders (0019). The Worker runs in UTC, so late-evening records otherwise land under the wrong day.
- Keep the original words of a capture as their own record, linked to whatever clarifying made from it (0033).

## Errors and failed saves

- Pages and MCP tools answer a failure with the same set of statuses (0016, 0035). Create one request id where the Worker receives the request, and use it in the logs, the error page and the tool result.
- A failed save keeps what the person typed and offers "Try again". Check it while storage is still down: Narrowleaf kept the text only when the reads that redraw the page succeeded.
- Assert headers such as `Retry-After` on the response the Worker sends, not on the object a helper returns. A framework can drop them in between.

## MCP and live updates

- Disconnecting a client takes effect on its next call (board A6). Once the grant is revoked, the disconnect has succeeded: log a failure in any later cleanup, but don't show it as a failed disconnect or bring the grant back (0034).
- Bind a consent request to the browser that opened it, as well as to the person, so an approval can't be completed from another browser (0044). That applies to the consent screen (board 62). The device-code screen (D9) is approved in a different browser on purpose, so it needs its own protection.
- Serve MCP only from a configured public address, never from whatever host the request names (0044). In Barnegat that's `PUBLIC_ORIGIN` (board A9).
- The live feed says what changed, not what it now contains. The page re-reads the records through the same authenticated path as any other read (0036, board A5). Which transport carries the feed is still open (D5).
- Check for changes when the tab regains focus, since a sleeping tab can miss them.
- An update from elsewhere never replaces a draft, moves focus, or shifts the row someone is using. Hold it until it can be applied safely (0036).

## Interface and accessibility

- Every screen meets WCAG 2.2 AA in light and dark, at 320 px wide and at 200% zoom (0024). Run an automated accessibility scan inside the end-to-end tests, as Narrowleaf did.
- Don't dim content with opacity to show that it's loading or saving. The dimmed text failed contrast checks.
- Use Cinder's status colors rather than mixing a tint. Narrowleaf's own `oklch` mix turned a warning pink, and the accessibility scanner couldn't always compute contrast on a mixed fill.
- Where a mockup and a written decision disagree, follow the decision and tell the owner about the mismatch.
- Agents couldn't drive VoiceOver, so Narrowleaf shipped without a single screen reader check. Plan that check as work for a person, and don't report it as done.

## Previews, production and release

- Test a branch in a Workers Preview (board A9), not at a version URL, which runs against production's resources. Each preview gets its own Durable Object namespace. D1 databases, R2 buckets and queue producers are shared with whatever they're bound to, so [bind previews to separate resources](https://developers.cloudflare.com/workers/previews/resources/) (checked 2026-12-22).
- Rehearse a schema change on a preview: upgrade, roll back, write data, then upgrade again.
- Trigger the real event to prove that a monitor alerts. A test notification arriving isn't proof: Narrowleaf's migration-failure monitor passed that test and never sent an email for a real failure.
- In a script that checks production, wait for the server to confirm a save before reloading. Narrowleaf's first run reloaded too early and looked like lost data. Use one fixed test account, because each run otherwise leaves another behind.
- Rehearse renaming a Durable Object class. Local storage is keyed by the class name, so a rename can lose local ids and data even when the production migration is right (0039).
- A deploy token without zone permissions can't manage a custom domain. This matters once a domain replaces the `workers.dev` address (D11).
- A required status check must match the check's exact name, or GitHub rejects new branches the rule covers and holds up pull requests waiting for a check that never reports. If Barnegat adopts one, require it on `main` from the start.

## Planning and delivery

`AGENTS.md` holds the habits that apply to every issue. These apply when planning a project or reviewing a larger change.

- Settle shared names before issues are written in parallel, and merge them first. Narrowleaf's first issues took six or seven review rounds each, and the largest cause was issues inventing different names for the same thing. In Barnegat, operation names and schemas belong in the catalog (board A3). When a question affects several issues, write the same answer into each one.
- Groom an issue close to when someone will build it. Nearly every early Narrowleaf issue was stale by the time it was picked up.
- Write acceptance criteria as behavior, not as file names or a search that one line of code can satisfy.
- Name every credential a project needs, and whether the machine doing the work has it, before the project starts.
- For code that controls processes, such as `scripts/worktree/`, begin the review with two questions. What happens when each external command fails or is missing? What happens when an operation runs twice, or against its opposite? Narrowleaf's reviews found those holes one at a time.
- Check the finished change against its issue clause by clause, with a reviewer who didn't write it. Peanut Gallery's `stickler` agent does this. In Narrowleaf it found a real bug after every local check had passed.
- When a test fails on its first request, look at how loaded the machine is before blaming the change. Other sessions share it.
