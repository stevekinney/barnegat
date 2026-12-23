# Design contract

This folder is the design Barnegat is built from. It's a frozen copy of the Barnegat design canvas, revision `1797489821-c33b`, so the design an issue cites can't change underneath it.

- `boards/App.dc.html`: the working app, with every screen wired together. It's the north star: what it shows is what Barnegat looks like and how it behaves.
- `boards/`: the numbered boards. They cover what the working app doesn't show, such as loading and error states. A small board that only sets `state="…"` shows one state of the full board it names.
- `rows/`: one numbered row for each thing a board promises, such as `B04-012`. Files that start with a number describe screens, and files that start with `A` describe the architecture.
- `decisions.md`: choices made after the boards were drawn.

## Which source wins

When two of these disagree, the first one in this list wins:

1. The issue you're building.
2. `decisions.md`.
3. Loupe's rules, wherever a check fails.
4. The working app, `boards/App.dc.html`.
5. The row.
6. The numbered board.

Before building a screen, use the working app at the same width and compare. Where a row differs from it, build what the app does and correct the row in the same change, naming the owner's decision of 2026-12-22.

Where the working app fails a Loupe check, follow Loupe and change the row (the owner, 2026-12-22). If the rule itself is wrong, fix and release Loupe first, then build the screen. Never record the failure as accepted instead.

## Seeing the boards

The boards need the canvas editor's own scripts to draw, and those aren't kept here. Opened from this folder, a board shows unstyled text with `{{placeholders}}`, which isn't the design. Export the Barnegat canvas (Share, then Export), start a web server in the exported folder and open `App.dc.html` there. The phone layout is the same file at 390 pixels wide.

Sample people, projects and dates on the boards are illustrative. The shape is the requirement.

## Recording results

An issue names the row files it carries. For each row, record `matches` or `differs`, with the evidence, in the issue's completion comment. A row that differs is a defect unless `decisions.md` or the issue says otherwise. Never skip a row silently: if one can't be built, stop and ask the owner.

Changing a row or a decision needs the owner's agreement, and the change names the date they gave it.
