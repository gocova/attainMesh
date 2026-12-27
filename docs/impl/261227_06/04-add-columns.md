# Set 06 · Prompt 04 · Add typed blank and calculated columns

## Objective

Replace the detached add-column form with a grid action for defining either a typed field or a replayable calculation.

## Prerequisites and reuse

[Prompt 03](03-select-and-filter.md) accepted. Reuse typed column commands, the grid column menu, the existing arithmetic unit and validity rules, and operator inference and validation from the shared registry.

## Scope

- Put **+ Add column** after the last grid header. Offer **Blank column** and **Calculated column**. Move existing rename, type, and removal actions into the relevant column menu as appropriate, with all existing key-column protections. Remove the detached add-column form.
- For a blank column, ask for a unique name, an existing data type, and currency when applicable. Add it with null values using one typed command. Keep historical blank-column commands replayable.
- For a calculated column, ask for a unique name, two numeric input columns, and an operation. Support addition, subtraction, multiplication, and division or ratio. Show the inferred type and currency where applicable, a bounded preview, and actionable validation before **Add column**. Store operand column IDs and the operation as parameters in one calculated-column node. Use the shared execution path for preview and committed output.
- Apply the existing arithmetic rules for addition and multiplication. Subtraction requires matching units and preserves the unit. Division of like units produces a dimensionless ratio, and division of money by a ratio preserves currency. Reject combinations the current schema cannot represent. Preserve null inputs, treat a zero denominator as an undefined result with a diagnostic, and reject non-finite results. Preserve row and key identities, column order, and untouched immutable columns.
- Keep calculated cells read-only in the grid and through the command boundary, including after reorder or filter. Block any paste that would overwrite a calculated value as a whole. Show the computation in the producing node and let users revise it from that node's original input with the immutable branch behavior defined for filters. Recompute from the referenced input on replay and expose the output in the grid, downstream schema, and export.

## Acceptance

1. Add a blank text, ratio, boolean, and money column through the grid action. Check type, currency, null defaults, exact column placement, one revision per commit, and legacy command replay. Reject duplicate names and invalid currency and verify canceled drafts leave the path unchanged.
2. Verify all four calculated operations with independent expected values. Include matching and mismatched currencies, ratios, zero, null, and division by zero. Assert equivalent results in preview, committed materialization, registry replay, and CSV export.
3. Attempt a direct edit and a mixed writable/read-only range paste into a calculated column before and after reorder or filter. Assert atomic rejection. Revise the calculation from its node and inspect both sibling outputs.

## Completion report

Record the supported type and unit combinations, null and zero-denominator behavior, and model and browser evidence in [STATUS.md](STATUS.md).
