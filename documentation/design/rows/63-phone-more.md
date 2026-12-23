# Board 63. Phone: More menu

Board file: `PhoneMore.dc.html`. Source revision: canvas 1797489821-c33b.

Plan sources: "Phone Shell", "Phone Navigation Menu", "Information Architecture" ("Projects, People, Calendar, Library, and Settings live under More, and More is highlighted when one of them is open"). Canvas note "Themes and viewports" keeps this board because the interaction changes. The tab bar here is drawn inside the phone frame as its own component; its behavior is the same as the shell's bottom bar in `00-shell.md`.

Frame 390 by 844: a plain header, one scrolling list and the tab bar.

| ID | Screen and state | User job | Behavior | Visual or responsive rule | Component or token | Source | Check |
| --- | --- | --- | --- | --- | --- | --- | --- |
| B63-001 | More, header | Know where I am | A header at the top holds the level-one heading "More". | Header padding 16 px 16 px 10 px, surface background, bottom border. | `h1` | `PhoneMore.dc.html` | Browser at 390: `h1` "More". |
| B63-002 | More, first group | Reach secondary views | A list of four link rows in order: "Projects", "People", "Calendar", "Library". Each goes to that view. | none | `.mrow`, `.mi`, `.chev` | `PhoneMore.dc.html`; plan "Phone Navigation Menu" | Browser: four links in this order. |
| B63-003 | More, Projects row | Open Projects | "Projects" (folder icon) goes to Projects. | none | `.mrow` | `PhoneMore.dc.html` | Browser: link goes to the Projects route. |
| B63-004 | More, People row | Open People | "People" (two-people icon) goes to People. | none | `.mrow` | `PhoneMore.dc.html` | Browser: link goes to the People route. |
| B63-005 | More, Calendar row | Open Calendar | "Calendar" (calendar icon) goes to Calendar. | none | `.mrow` | `PhoneMore.dc.html` | Browser: link goes to the Calendar route. |
| B63-006 | More, Library row | Open Library | "Library" (books icon) goes to Library. | none | `.mrow` | `PhoneMore.dc.html` | Browser: link goes to the Library route. |
| B63-007 | More, second group | Reach Settings | A separate group, 24 px below the first, holds one row "Settings" (sliders icon, chevron) that goes to Settings. | same row style | `.mrow` | `PhoneMore.dc.html` | Browser: "Settings" row sits after the first group with a 24 px gap; goes to Settings. |
| B63-008 | More, tab bar | Return to a main view | A navigation named "Main" at the bottom holds Home, Inbox, Actions, Review, More in that order, icon above label. More is current (`aria-current="page"`, accent color, semibold). | none | `.tb` | `PhoneMore.dc.html`; plan "Phone Shell" | Browser: five links in order; "More" has `aria-current="page"`. |
| B63-009 | More, tab destinations | Jump back | Home goes to the phone-width Home and Inbox to the phone-width Inbox; Actions and Review go to those pages (the board links the desktop boards for Actions, Review and the More rows, which are the same pages reflowed). | none | `.tb a` | `PhoneMore.dc.html`; canvas note "Themes and viewports" (same pages reflowed) | Browser: each tab goes to its view's route. |
| B63-010 | More, touch targets | Tap accurately | Every row and tab is at least 44 px in each direction. | Rows 52 px, tabs 48 px. | none | `PhoneMore.dc.html`; plan PLT-06 | Browser: bounding boxes of rows and tabs are at least 44 px tall. |
| B63-011 | More, dark | Use More in dark | Same content in the dark theme. | Cinder dark tokens. | `data-theme="dark"` | `PhoneMore.dc.html`; canvas note "Themes and viewports" | Capture at 390x844 dark: axe reports no contrast violations. |
| B63-012 | More, names and focus | Use More with a screen reader | Icons are decorative; each row's name is its label; focus rings are visible. | Ring 2 px offset 2 px. | `--cinder-ring-color` | `PhoneMore.dc.html`; plan PLT-06 | Browser: axe has no violations. |
| B63-013 | More, row anatomy | Recognize a row | Each row has a leading icon in accent text, the label, and a trailing chevron; icons and chevrons are decorative. | Grid 24 px icon, label, 16 px chevron; 14 px gaps. | `.mrow`, `.mi`, `.chev` | `PhoneMore.dc.html` | Browser: each row's icon and chevron `svg` have `aria-hidden="true"`. |
| B63-014 | More, row size and dividers | Tap a row | Rows are at least 52 px tall with 16 px text; a hairline sits above and below each row, inside its height, as in the working app (the owner, 2026-12-22). | 52 px, 16 px. | `.mrow` | `PhoneMore.dc.html` | Browser: each row is at least 52 px tall. |
| B63-015 | More, tab bar layout | See the bar | Five equal columns, tabs at least 48 px tall, 4 px padding with 20 px at the foot, and a top border. | Grid 5 columns. | `.tb` | `PhoneMore.dc.html`; `App.dc.html`, the owner's decision of 2026-12-22 | Browser at 390: five equal widths; each tab at least 48 px tall. |
| B63-016 | More menu, above 760 px | Reach secondary views on a wide screen | Above 760 px wide there is no More menu or "More" tab: the sidebar lists Projects, People, Calendar and Library directly. The explanatory note on the variant board is not product copy. | Sidebar replaces the tab bar above 760 px. | Sidebar; `00-shell.md` | `PhoneMoreWide.dc.html`; plan "Phone Navigation Menu" | Browser at 820 px: no "More" link is displayed and the sidebar has links to the four views. |

## Gaps

None.
