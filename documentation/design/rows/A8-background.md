# A8. Background work

Board file: `documentation/design/boards/ArchBackground.dc.html`. Source revision `canvas 1797489821-c33b`. Caption: "Nothing waits on a cron loop that scans everyone. Each person’s object sets its own alarm; Cloudflare events and one daily sweep do the rest." Groups: "Reminders and the tickler", "Uploads", "Export everything", "Retention".

| ID | Area | Obligation | Constraint or interface | Source | Check |
| --- | --- | --- | --- | --- | --- |
| A8-001 | Alarm | One alarm per person fires, set for the earliest row in `alarm_work`. | "One per person, set for the earliest row in alarm_work." Durable Object. | ArchBackground; A4 `alarm_work`; ARC-16 | Integration test: with three rows, `getAlarm()` equals the earliest time |
| A8-002 | Alarm | Due work includes reminders. | "Reminders, tickler items, follow-ups, deadline mornings, review day." | ArchBackground | Integration test: a due reminder fires from the alarm |
| A8-003 | Alarm | Processing the same due item twice leaves one resurfaced occurrence. | Plan ARC-16 wording: "Processing the same due item twice leaves one unacknowledged resurfaced occurrence." Hosted mode verifies with every client closed. | ARC-16 (the board does not state this) | Integration test: fire the alarm handler twice for one item and assert one occurrence |
| A8-004 | Quiet hours | Quiet hours hold messages until morning in the person's time zone. | "Held until morning in the person’s time zone, then sent together." | ArchBackground | Integration test: a reminder due before the test's defined morning in the person's time zone is not sent until that morning. The board gives no hours (see Gaps). |
| A8-005 | Web Push | Web Push goes to the devices that allowed it. | "To the devices that allowed it. Home shows it either way." | ArchBackground; D6 | Integration test: a device without permission receives no push |
| A8-006 | Alarm | The next alarm is set from what is left in the list. | "Set from what is left in the list." | ArchBackground | Integration test: after processing, `getAlarm()` equals the earliest remaining row, or none when empty |
| A8-007 | Upload | The browser puts the file straight into R2 with a presigned upload. | "The browser puts the file straight into R2." `hoard`. | ArchBackground; A4 | Integration test: a presigned PUT stores the object under `attachments/‹person›/‹id›` |
| A8-008 | Upload | R2 emits an object-created event notification. | "An object-created notification." | ArchBackground | Test: `wrangler.json` has an R2 event notification to the `UPLOAD_CHECKS` queue |
| A8-009 | Upload | The queue retries until the check succeeds. | "Retries until the check succeeds." Queues. | ArchBackground | Integration test: a consumer that throws once is retried and succeeds on the second delivery |
| A8-010 | Upload | The size check records the real size. | "Records the real size." | ArchBackground; A4 `attachments` | Integration test: after the check, `attachments.size` equals the stored object's size |
| A8-011 | Upload | The size check deletes a file over 4 MB. | "Deletes a file over 4 MB or over quota." | ArchBackground; ArchOverview ("up to 4 MB") | Integration test: a file larger than 4 MB is gone from R2 after the check |
| A8-012 | Upload | An attachment shows on its record, live, once ready. | "Shows on its record, live." Step: "Attachment ready". | ArchBackground; A5 | Integration test: after the check passes, the person's tab receives a change event for the attachment |
| A8-013 | Export | Export is started from Settings, Data. | "Settings, Data." | ArchBackground | Browser assertion: Settings, Data has an export control |
| A8-014 | Export | A Weft job in the person object exports one step per batch of records. | "In the person object, one step per batch of records." `weft`. | ArchBackground; D4 | Integration test: an export of N batches runs N steps |
| A8-015 | Export | The archive contains JSON. | "JSON, Markdown and attachments in one file." | ArchBackground | Test: the zip contains a JSON file of records |
| A8-016 | Export | A link appears in the Inbox. | "A download link that expires." | ArchBackground | Integration test: a finished export adds an Inbox item with a download link |
| A8-017 | Retention | A daily Cron Trigger runs once a day. | "Once a day, for everyone." | ArchBackground; ArchConfig | `wrangler.json` has one daily cron expression |
| A8-018 | Retention | The sweep deletes only what is marked expired or used. | "Deletes only what is marked expired or used." | ArchBackground | Integration test: rows not marked expired or used survive a sweep |
| A8-019 | Retention | The sweep deletes used invite codes. | "Used invite codes, expired OAuth codes and device codes." | ArchBackground; A4 | Integration test: a used `invite_codes` row is deleted by a sweep; an unused one stays |
| A8-020 | Previews | In previews, queue consumers do not run. | "In previews Queue consumers and Cron Triggers run only in production". | ArchBackground; ArchConfig | Preview `wrangler.json` has no queue consumer |
| A8-021 | Upload | The size check deletes a file over quota. | Same board line; quota amount not given. | ArchBackground | Integration test: a file that exceeds the person's quota is gone from R2 after the check |
| A8-022 | Retention | The sweep deletes expired OAuth codes. | Same board line. | ArchBackground; A4 | Integration test: an expired `codes` row is deleted; an unexpired one stays |
| A8-023 | Retention | The sweep deletes expired device codes. | Same board line. | ArchBackground; A4 | Integration test: an expired `device_codes` row is deleted |
| A8-024 | Previews | In previews, Cron Triggers do not run. | Same board text. | ArchBackground; ArchConfig | Preview `wrangler.json` has no cron entry |
| A8-025 | Previews | Previews skip the size check. | "previews skip the size check and the sweep." | ArchBackground | Preview read-back: an oversized upload is not deleted |
| A8-026 | Previews | Previews skip the sweep. | Same board text. | ArchBackground | Preview read-back: an expired code is not deleted |
| A8-027 | Previews | Local runs in Miniflare cover both the size check and the sweep. | "Local runs in Miniflare cover both." | ArchBackground | Two Miniflare tests: one for the size check and one for the sweep, both exit 0 |
| A8-028 | Alarm | No cron loop scans everyone for reminders. | "Nothing waits on a cron loop that scans everyone." | ArchBackground | Integration test: with the cron trigger disabled, a due reminder still fires from the alarm |
| A8-029 | Alarm | Due work includes tickler items. | Due work list. | ArchBackground | Integration test: a due tickler item fires from the alarm |
| A8-030 | Alarm | Due work includes follow-ups. | Due work list. | ArchBackground | Integration test: a due follow-up fires from the alarm |
| A8-031 | Alarm | Due work includes deadline mornings. | Due work list. | ArchBackground | Integration test: a deadline morning fires from the alarm |
| A8-032 | Alarm | Due work includes review day. | Due work list. | ArchBackground | Integration test: review day fires from the alarm |
| A8-047 | Quiet hours | Held messages are sent together. | "then sent together." | ArchBackground | Integration test: two held reminders are sent in one batch |
| A8-048 | Web Push | Home shows a reminder either way. | "Home shows it either way." | ArchBackground | Integration test: Home lists the reminder whether or not push was sent |
| A8-049 | Export | The archive contains Markdown. | "JSON, Markdown and attachments in one file." | ArchBackground | Test: the zip contains Markdown files |
| A8-050 | Export | The archive contains attachments. | Same board text. | ArchBackground | Test: the zip contains the person's attachment files |
| A8-051 | Export | The download link expires. | "A download link that expires." | ArchBackground | Integration test: after expiry the link is refused |
| A8-052 | Retention | The daily Cron Trigger runs for everyone. | "Once a day, for everyone." | ArchBackground | Integration test: one scheduled run sweeps every person's data |

## Gaps

- The per-person storage quota amount is not on the board.
- The export download link's lifetime and the retry limit of the upload queue are not stated.
- Quiet hours' start and end times are not on the board.
- Attachment failure feedback to the person when a file is deleted for size is not shown (no error state).
- Claims removed after audit: "its record removed" (A8-011) and "a presigned download URL" (A8-016) were not on the board.
- Claims removed after round 2: "survives a restart" (A8-014) and "configured quiet hours" (A8-004) were not on the board.

## Removed rows

These described how the diagram is drawn, not what gets built: A8-033, A8-034, A8-035, A8-036, A8-037, A8-038, A8-039, A8-040, A8-041, A8-042, A8-043, A8-044, A8-045, A8-046, A8-053, A8-054, A8-055, A8-056, A8-057, A8-058, A8-059, A8-060, A8-061.
