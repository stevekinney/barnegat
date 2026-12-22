# Board 31b. Suggested wording: read first, edit on demand

Board file: `SuggestedOptions.dc.html` (title tag: "Suggested record: read first, edit on demand"), with `SuggestedOptionsLoading`, `SuggestedOptionsUnavailable`, `SuggestedOptionsError` and `SuggestedOptionsEdited`. Source revision: `canvas 1797489821-c33b`. The board has a `theme` tweak (light or dark) and a 1280 by 844 preview. It draws the one chosen treatment for suggested wording: read first, "Edit", then "Done" or "Cancel".

Sample values (the wording "Ask Alex Rivera for the revised office estimate" and the Context, Person and Project values) stand for the shape: an editable suggested wording above a Context, Person, Project list. Fixed phrases ("Action", "Suggested wording", "Edited by you", "Action wording", "Edit", "Done", "Cancel") are exact.

| ID | Screen and state | User job | Behavior | Visual or responsive rule | Component or token | Source | Check |
| --- | --- | --- | --- | --- | --- | --- | --- |
| B31b-001 | Suggested action, heading | Know what the card is | The board's `h1` reads "Suggested action: read first, edit on demand" and the section `h2` "The suggested action" labels the card region. | Page padding 32 px, 20 px gap; the column is at most 560 px. | none | `SuggestedOptions.dc.html` | The region is named "The suggested action" and no heading for a treatment A or C exists. |
| B31b-008 | Suggested action, reading state (default) | Read the suggestion first | A card shows the wording as text (example "Ask Alex Rivera for the revised office estimate") with a small "Edit" button to its right. No input is present. | Wording 16 px, weight 600; the row does not wrap; 12 px gap. | Cinder Button (small) | `SuggestedOptions.dc.html` | No textbox named "Action wording" exists, the wording is text and "Edit" is a button. |
| B31b-009 | Suggested action, press Edit | Start editing | "Edit" swaps the text and button for a labelled input "Action wording" holding the current wording, with "Done" and "Cancel". | Label is muted small text. | Cinder Input | `SuggestedOptions.dc.html` | Press "Edit": the textbox holds the wording and the text and "Edit" are gone. |
| B31b-010 | Suggested action, finish or abandon | Keep or discard my edit | Focus order is the input, "Done", "Cancel". "Done" keeps the typed wording (an emptied field keeps the previous one); "Cancel" discards the edit. Both return to the reading state. | none | Cinder Button | `SuggestedOptions.dc.html` | Edit and "Cancel": the old wording shows; edit and "Done": the new one shows; empty and "Done": the old one shows. |
| B31b-011 | Suggested action, metadata | See where the suggestion lands | Under the wording, in both states, three pairs: "Context", "Person", "Project" with their values (sample "Calls", "Alex Rivera", "Home office is ready for daily use"). | Two columns (auto, 1fr), 8 by 16 px gaps. | Cinder DescriptionList; `.meta` | `SuggestedOptions.dc.html` | The list has those three terms in order in both states. |
| B31b-014 | Suggested action, dark | Read it in dark mode | With the dark theme all colors come from Cinder tokens. | No per-screen tuning. | Cinder tokens | `SuggestedOptions.dc.html`; canvas note Themes and viewports | Root has `data-theme="dark"`, the card background differs from light and axe reports no color-contrast violation. |
| B31b-015 | Suggested action, narrow | Use it on a phone | At 390 px the card stays complete in one column. | Column basis 360 px. | none | `SuggestedOptions.dc.html` | At 390 px `scrollWidth` equals `clientWidth`. |
| B31b-017 | Suggested action, editing buttons | Finish or abandon the edit | Below the input a primary small "Done" and a ghost small "Cancel" sit in a row. | Buttons in a row. | Cinder Button (small) | `SuggestedOptions.dc.html` | After "Edit", buttons "Done" and "Cancel" exist and "Done" is styled primary. |
| B31b-018 | Suggested action, input size | Edit comfortably | The "Action wording" input fills the card width and is at least 44 px high. | Width 100 percent; `min-height: 44px`. | Cinder Input | `SuggestedOptions.dc.html` | The input is at least 44 px high and as wide as the card content. |
| B31b-020 | Suggested action, card surface | See it is a suggestion | The suggestion is a tinted card with the header row, the reading or editing block and the list stacked. | Tint is 6 percent accent over the raised surface, 1 px border at 28 percent accent, 12 px radius, 16 px padding, 12 px gap. | Cinder Card; `.tint` | `SuggestedOptions.dc.html` | Card background and border equal the two `color-mix` values, with 16 px padding and 12 px gap. |
| B31b-023 | Suggested action, marked as suggested or edited | Tell the suggestion from my words | The card header shows "Action" and, while the wording is the suggestion, "Suggested wording" in accent text. Once I change it the header reads "Edited by you" and the card loses its tint. | Suggested: tinted card (B31b-020). Edited: plain card. | Cinder Card; `--cinder-accent-text` | `SuggestedOptions.dc.html`, `SuggestedOptionsEdited.dc.html`; CLR-11 | Unchanged: "Suggested wording" and the tint; after "Done" with new text: "Edited by you", no tint and no "Suggested wording". |
| B31b-024 | Suggested action, loading | Know a suggestion is coming | A tinted status "Loading a suggestion" shows "Action", "Suggesting wording…" and placeholder lines. No "Edit" yet. | Skeletons shaped like the wording and three pairs. | Cinder Skeleton | `SuggestedOptionsLoading.dc.html`, `SuggestedOptions.dc.html` | Hold the suggestion request: that named status and text exist and there is no "Edit". |
| B31b-025 | Suggested action, suggestions unavailable | Do it by hand | A warning status reads "Suggestions are unavailable right now." and "Every step works by hand. Write the action yourself." A plain card holds an empty "Action wording" input (placeholder "What is the next action?") and the three pairs. | Input at least 44 px high. | Cinder Alert (warning), Input | `SuggestedOptionsUnavailable.dc.html`, `SuggestedOptions.dc.html`; CLR-12 | With the assistant off: the copy shows, no tint or "Suggested wording", and typing then saving works. |
| B31b-026 | Suggested action, request failed | Retry or write it myself | An alert reads "Couldn’t get a suggestion" and "Nothing was changed. You can write the action yourself or try again." with "Try again", above the same hand-entry card. | Danger callout. | Cinder Alert (danger) | `SuggestedOptionsError.dc.html`, `SuggestedOptions.dc.html`; CLR-12 | Fail the request: the copy and input show; "Try again" with a working server shows the suggestion. |
| B31b-027 | Suggested action, nothing saved yet | Trust that a suggestion is only a draft | A muted line under the card reads "Accent-tinted items are suggestions. Nothing is saved until you confirm the summary." | none | none | `SuggestedOptions.dc.html`; canvas note Authority | The line is present and using "Edit" or "Done" writes no record. |

## Removed rows

- B31b-002: the three-column comparison is gone; only treatment B is drawn.
- B31b-003: treatment A is no longer on the board.
- B31b-004: treatment A is no longer on the board.
- B31b-005: treatment A is no longer on the board.
- B31b-006: treatment A is no longer on the board.
- B31b-007: treatment A is no longer on the board.
- B31b-012: treatment C is no longer on the board.
- B31b-013: treatment C is no longer on the board.
- B31b-016: treatment A is no longer on the board.
- B31b-019: treatment C is no longer on the board.
- B31b-021: treatment C is no longer on the board.
- B31b-022: treatment A is no longer on the board.

## Gaps

- When the request fails or is unavailable and I have typed by hand, a later suggestion must not replace it. Recommended default: offer it as board 8d does, with "Use the suggestion" and "Dismiss".
