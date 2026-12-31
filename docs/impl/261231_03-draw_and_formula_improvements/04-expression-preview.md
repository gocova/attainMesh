# Prompt 04 · Preview the selected expression

Show what the selected part of the formula evaluates to on one input row, using the active draw already visible in the table. Build on the [active draw](01-active-draw.md), [typed formula execution](02-formula-inputs-and-arithmetic.md), and [collapsible canvas](03-formula-canvas.md).

## Row selection and value tags

- Place one **Preview row** button or dropdown above the canvas at its right edge. Use plain labels such as `Row 1`, `Row 2`, and `Row 3`. Start on the selected input row when available, otherwise the first row. Keep the selected row by stable identity within the current input revision. If the row disappears, select the first available row and update the displayed number. Show an empty state when the input has no rows.
- Place the value tag for the selected part at the right edge on its expression row. Start with the root selected. Use the project's existing display conventions for numbers, percentages, money, Boolean values, and text. Distinguish a null result, a slot awaiting input, and a value still loading. Keep tags and the picker from crowding the formula controls.
- Put one chevron next to a composite expression's tag. The chevron points left when folded and down when open. Opening it reveals one level and shows each immediate child's value tag where available. Leave deeper parts folded until the user opens them, using the same expansion state as the formula canvas. Operand clicks remain available for editing. Give the chevron an accessible name and expose its expanded state.

## Evaluation

- Use the observed input revision, selected row, accepted formula draft, and active draw. Refresh tags when the user changes the row, applies a local edit, pastes an expression, or redraws the generator. Keep the selected row and part while a compatible update is loading. Drop stale results if the draw, revision, row, or selected part changes.
- Reuse the shared formula engine. Scope preview work to the selected row and the focused expression or visible children. Preserve lazy execution and show a skipped child as such when viewing its parent's evaluation. An explicitly selected subtree may be previewed on its own with its own warnings and must never change the result or warnings of the surrounding formula.
- Keep validation and inference available for empty inputs and incomplete drafts. Attach diagnostics to the relevant part, including currency failures and numeric warnings. The preview must leave the authored formula and simulation snapshots intact.

## Acceptance

- Use two input rows with different quotas and a generated ratio. Select `Row 1` and `Row 2` and check the root, focused child, and mixed scalar-and-money results against the table's active draw. Redraw from the generator Inspector and verify both surfaces agree again.
- Open a nested expression with its chevron. Verify one level opens, child values align with their expression rows, and the row picker stays clear of the tags. Switch rows and edit or paste a selected part. Verify unrelated folded parts remain compact.
- Cover empty input, row reorder or removal, skipped branches, nulls, invalid drafts, and superseded requests. Verify the preview remains bounded to one selected row as table size grows. Run the final verification in the [prompt index](README.md).
