# Design contract

This folder is the design Barnegat is built from. It's a frozen copy of the Barnegat design canvas, revision `1797489821-c33b`, so the design an issue cites can't change underneath it.

- `boards/`: the canvas boards. Open one in a browser to see the screen. A small board that only sets `state="…"` shows one state of the full board it names.
- `rows/`: one numbered row for each thing a board promises, such as `B04-012`. Files that start with a number describe screens, and files that start with `A` describe the architecture.
- `decisions.md`: choices made after the boards were drawn.

## Which source wins

When two of these disagree, the first one in this list wins:

1. The issue you're building.
2. `decisions.md`.
3. The row.
4. The board.

Sample people, projects and dates on the boards are illustrative. The shape is the requirement.

## Recording results

An issue names the row files it carries. For each row, record `matches` or `differs`, with the evidence, in the issue's completion comment. A row that differs is a defect unless `decisions.md` or the issue says otherwise. Never skip a row silently: if one can't be built, stop and ask the owner.

Changing a row or a decision needs the owner's agreement, and the change names the date they gave it.
