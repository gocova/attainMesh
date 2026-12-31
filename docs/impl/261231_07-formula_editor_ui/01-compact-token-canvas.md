# Prompt 01 · Build the compact token canvas

Rework the Calculated column Inspector’s formula canvas so the formula is a compact, keyboard-first token editor with one focused editing placeholder. Preserve the existing typed formula tree, evaluation, preview values, and saved formula representation. This prompt changes presentation and interaction only; do not change the formula language, compiler, evaluator, or payload format.

Start at [`calculated-column-inspector.tsx`](../../../src/ui/calculated-column-inspector.tsx), [`formula-canvas.tsx`](../../../src/ui/formula-canvas.tsx), and [`style.css`](../../../src/ui/style.css). Read the current [formula canvas](../261231_03-draw_and_formula_improvements/03-formula-canvas.md) and [expression preview](../261231_03-draw_and_formula_improvements/04-expression-preview.md) contracts before editing.

## Canvas behavior

- Render the formula’s active level as one compact symbolic token line using the existing canonical notation. Column references remain `[column]`, project values remain `{global}`, literals stay typed, and operations stay symbolic. Do not replace formulas with sentence-style “Add X and Y” prose.
- Keep explicit parentheses around composite operands in the structured view, even when precedence would make them optional. The displayed tree must never make grouping ambiguous. For example, show `([Revenue] + [Cost]) ÷ [Units]` for a sum divided by units.
- Keep the existing vertical layout for an open binary expression: render the left operand, the operator, and the right operand on separate rows. Preserve the one-level expansion rule: opening a composite operand must not also open its children. Each chevron action reveals exactly one level.
- Keep value tags pinned to the right edge of every visible expression row. Composite expressions keep their chevron beside the value tag. Preserve all existing tag states and behavior: selected part, null, awaiting input, loading, skipped, error, warnings, result type, and first/preview row changes. Clicking a chevron changes only expansion; clicking an operand selects that operand for editing.
- Keep the **Row n** preview picker at the top of the canvas, aligned to the right edge, with the existing stable row identity and fallback behavior.
- Allow only one token/operand to be in its editing state at a time. The active row opens a compact inline editor or anchored popover with the appropriate picker or input. Other rows remain compact rows with their value tags. Committing a valid edit is immediate from that one placeholder; there is no per-slot **Apply** control.
- Remove visible positional labels `Left`, `Right`, `Operand`, and `Expression` from binary, unary, and root controls. Keep meaningful branch words such as **Condition**, **Then**, **Else**, **Cutoff**, **Return**, and **Otherwise** for `If / else` and `Range switch`. Use accessible names for positional controls where needed.
- Remove the per-slot **Apply** row, the per-leaf **Add operation** button, the per-slot source `<select>` (`Column / Fixed / Global / Expression`), and the per-slot **Edit as text** / **Collapse** controls. Infer the source from the selected token and expose changes through the focused token editor. Wrapping a leaf in an operation stays available through the focused editor or operator selection, not through permanent buttons.
- Remove the root wrapper’s form header and duplicate source/layout controls. Keep one clear root mode control for `Expression`, `If / else`, and `Range switch`. Root expressions and nested composites use the same token and expansion model.
- Remove the permanent clipboard toolbar row from the canvas. Clipboard actions remain reachable from a compact overflow menu or context menu.
- Keep the Inspector’s final **Cancel** and **Apply** actions. Preserve invalid draft behavior, final Apply validation, saved command shape, preview row selection, and all existing table/formula handoffs.
- Keep the layout usable at the Inspector’s narrow width, with long column names, deep nesting, and wrapped formulas. Do not let the value rail overlap or hide the editable tokens.

## Constraints

- Do not modify formula parsing, binding, typing, formatting, evaluation, preview semantics, or persistence in `src/core/formula.ts` or `src/model/formula-types.ts`.
- Do not change the generated-column operator, generator parameters, simulation, or captured replay paths.
- Do not add a new dependency in this prompt.
- Reuse the existing expansion, selection, diagnostics, and `FormulaTokens` helpers where practical instead of creating a second evaluator or duplicate state.
- Keep the production diff free of test-only hooks, fixtures, or mode switches.

## Acceptance

- Open a nested formula such as `([Revenue] + [Cost]) ÷ [Units]`. Verify the root opens one level, `([Revenue] + [Cost])` stays a single compact composite row with its value tag, the operator occupies its own row, and `[Units]` is another row. Open the composite’s chevron and verify only its immediate `[Revenue]`, `+`, and `[Cost]` rows appear.
- Verify explicit parentheses remain visible around composite operands, and verify values/preview types come from the selected preview row and active draw.
- Verify selecting a token opens exactly one editing placeholder, other rows remain compact, and no per-slot Apply or Add operation button is present. Verify changing a leaf, column reference, literal, and operator updates the draft and preview without losing unrelated operands.
- Verify the Row picker remains above the canvas and changing it refreshes root and visible-child value tags.
- Verify `If / else` and `Range switch` still render their meaningful branch labels, ranges, cutoffs, and Otherwise branch.
- Verify Cancel leaves the saved formula unchanged and final Apply saves the edited formula.
- Run type checking, the production build, and the affected unit and browser suites. Include exact commands and observed results in the stage handoff.
