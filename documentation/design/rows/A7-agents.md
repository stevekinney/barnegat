# A7. Assistant suggestions and research runs

Board file: `documentation/design/boards/ArchAgents.dc.html`. Source revision `canvas 1797489821-c33b`. Caption: "Suggestions are one model call inside a request. Research runs take minutes, so they run on Weft inside the person object and keep going with no tab open." Groups: "A suggestion: one request", "A research run: minutes, with no tab open", "before each step", "What keeps it moving". Research runs come after the MVP (D1, D7); rows below are the contract for when they ship, except the suggestion rows.

| ID | Area | Obligation | Constraint or interface | Source | Check |
| --- | --- | --- | --- | --- | --- |
| A7-001 | Suggestion | Clarify asks for three ways to word a capture. | "Clarify asks"; "For three ways to word a capture." | ArchAgents; board 31b | Integration test with a recorded model stand-in: one request returns three options |
| A7-002 | Suggestion | Gather collects only the records this suggestion needs. | "Only the records this suggestion needs, and How I work." person object. | ArchAgents; ARC-25 | Integration test: the recorded model request contains only the declared records |
| A7-003 | Suggestion | One model call is made through AI Gateway. | "Through AI Gateway, with a time limit and a spend record." `operative-anthropic`. | ArchAgents; ArchConfig (`AI_GATEWAY_ID`) | Integration test: the call arrives at the gateway stand-in named by `AI_GATEWAY_ID` |
| A7-004 | Suggestion | Three options are shown. | "Three options"; "Board 31b." | ArchAgents; board 31b | Browser assertion: three options are shown |
| A7-005 | Suggestion | A note of what the suggestion used is kept with it, as Settings promises. | "Kept with the suggestion, as Settings promises." | ArchAgents; ARC-25, ARC-26 | Integration test: reading a saved suggestion returns a non-empty note of what it used |
| A7-006 | Research | Starting research on board 52 approves the public brief. | "Board 52. Starting approves this public brief." | ArchAgents; AGT-01..AGT-04 | Browser or integration test: a run starts only after the explicit Start action on board 52 |
| A7-007 | Research | A budget check runs before each further step. | "Budget check"; edge "From Progress back to Budget check, before each further step". | ArchAgents; ARC-32 | Integration test: the budget check runs once before every step of a three-step run |
| A7-008 | Research | Weft records the next step before it runs. | "Weft records it before it runs, so a crash resumes here." | ArchAgents; ARC-20 | Integration test: the next step is stored before its code runs |
| A7-009 | Research | An agent turn searches. | "Search, read pages, compare." | ArchAgents | Integration test with stubbed search: a turn calls the search tool |
| A7-010 | Research | Each step emits an event. | "An event per step: the run page and Waiting For update." | ArchAgents; `lifecycle` | Integration test: N steps produce N typed events |
| A7-011 | Research | The report lands in the Inbox with its sources. | "Lands in the Inbox, with its sources." | ArchAgents; canvas note "authority" | Integration test: a finished run creates one Inbox item containing source links |
| A7-012 | Research | The person object's one alarm is set for the next due step. | "The person object’s one alarm, set for the next due step." | ArchAgents; A8 | Integration test: `getAlarm()` equals the earliest of run steps and reminders |
| A7-013 | Research | When the alarm fires, `runMaintenance()` runs whatever is due. | "runMaintenance() runs whatever is due." `weft`. | ArchAgents; D4 | Integration test: advance time past a due step; the alarm handler calls `runMaintenance()` and the step runs |
| A7-014 | Research | Stop on the run page cancels the Weft run. | "Stop on the run page cancels the Weft run." | ArchAgents | Integration test: Stop sets the run cancelled and no further step runs |
| A7-015 | Research | A run that reaches a limit stops. | "one that reaches a limit stops and keeps what it found." | ArchAgents; ARC-32 | Integration test: a run hitting a limit ends stopped |
| A7-016 | Shared | Talk it through makes one request per turn. | "one request per turn, the conversation kept on the capture." | ArchAgents; CNV-01 | Integration test: each turn makes one model call |
| A7-017 | Shared | Every model call goes through AI Gateway. | "Every model call goes through AI Gateway: one place for logs, caching, rate limits and spend." | ArchAgents; ArchConfig | Integration test with a gateway stand-in: every model request in a run arrives there and none goes to a provider host directly |
| A7-018 | Shared | Search gets only approved queries. | "Search gets only approved queries and public page requests". | ArchAgents; ARC-30 | Integration test: an unapproved query is refused |
| A7-019 | Shared | Everything works with the assistant switched off. | "Everything works with the assistant switched off." | ArchAgents; ARC-21 | Integration test: with the assistant setting off, clarify, capture and review flows complete by hand |
| A7-020 | Research | A research run keeps going with no tab open. | "keep going with no tab open"; group "A research run: minutes, with no tab open". | ArchAgents; ARC-20 | Integration test: start a run, close every socket, advance time; the run completes its steps |
| A7-021 | Suggestion | The model call has a time limit. | "with a time limit". | ArchAgents; ARC-36 | Integration test: a stand-in that never answers is cancelled at the limit |
| A7-022 | Suggestion | The model call writes a spend record. | "a spend record". | ArchAgents; ARC-36; ArchConfig (`USAGE`) | Integration test: one `USAGE` data point is written per call |
| A7-023 | Research | The budget check covers minutes for the run. | "Minutes, pages and spend for the run, and the monthly cap." | ArchAgents; ARC-32 | Integration test: a run over its minutes limit stops |
| A7-024 | Research | The budget check covers pages for the run. | Same board text. | ArchAgents; ARC-32 | Integration test: a run over its pages limit stops |
| A7-025 | Research | The budget check covers spend for the run. | Same board text. | ArchAgents; ARC-32 | Integration test: a run over its spend limit stops |
| A7-026 | Research | The budget check covers the monthly cap. | Same board text. | ArchAgents; ARC-32 | Integration test: a run is not started when the monthly cap would be exceeded |
| A7-027 | Research | A run that could go over a cap isn't started. | "A run that could go over a cap isn’t started". | ArchAgents; ARC-32 | Integration test: start with an estimate above a cap returns a refusal and creates no run |
| A7-028 | Shared | The model gets the public brief and public results. | "the model gets the public brief and public results." | ArchAgents; ARC-28 | Integration test: the model request body contains the brief and public results only |
| A7-042 | Suggestion | Gather also collects How I work. | "and How I work." | ArchAgents | Integration test: the recorded model request contains How I work |
| A7-043 | Suggestion | Nothing saves until the person picks. | "Nothing saves until the person picks." | ArchAgents; canvas note "authority" | Integration test: after the suggestion returns no record has changed |
| A7-044 | Research | If a crash happens, the run resumes at the recorded step. | "so a crash resumes here." | ArchAgents; ARC-20 | Integration test: kill the object after a step is recorded; on wake the run resumes at that step |
| A7-045 | Research | An agent turn reads pages. | "read pages". | ArchAgents | Integration test with stubbed page-read: a turn calls the page-read tool |
| A7-046 | Research | An agent turn compares. | "compare." | ArchAgents | Integration test: a turn output contains a comparison step |
| A7-047 | Research | The run page updates on each step event. | "the run page and Waiting For update." | ArchAgents | Integration test: the run page query refetches on a step event |
| A7-048 | Research | Waiting For updates on each step event. | Same board text. | ArchAgents | Integration test: the Waiting For query refetches on a step event |
| A7-049 | Research | A run that reaches a limit keeps what it found. | "keeps what it found." | ArchAgents; ARC-32 | Integration test: a limit-stopped run has its findings stored |
| A7-050 | Shared | The conversation is kept on the capture. | "the conversation kept on the capture." | ArchAgents | Integration test: after two turns the capture holds both |
| A7-051 | Shared | Search gets only public page requests. | "and public page requests". | ArchAgents; ARC-30 | Integration test: a private page request is refused |
| A7-057 | Research flow | Progress leads back to Budget check before each further step. | Edge "before each further step". | ArchAgents | Integration test: the budget check runs after progress and before the next step |

## Gaps

- No spend, time or page limits are quantified on the board; they come from Settings (board 25 and 68).
- No failure-state copy for a model timeout, a gateway error or a search failure is on the board.
- Research rows are post-MVP (D1, D7); D7 (search provider) is open, so A7-009 and A7-018 can only be tested against a stand-in.
- ARC-31's append-only step log is not shown on the board; the board shows events only.
- Claims removed or reworded after audit: the A7-005 "field names, source ids and revisions" check and the A7-017 "no code path constructs a provider client" check were not on the board.
- Claims removed after round 2: "never left running forever" (A7-008) and "changes no other record" (A7-011) were not on the board.

## Removed rows

These described how the diagram is drawn, not what gets built: A7-029, A7-030, A7-031, A7-032, A7-033, A7-034, A7-035, A7-036, A7-037, A7-038, A7-039, A7-040, A7-041, A7-052, A7-053, A7-054, A7-055, A7-056, A7-058.
