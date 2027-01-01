# Relaxed formula arithmetic and Inspector usability

Allow ratio and money arithmetic in Calculated column, add explicit currency conversion and `MIN`/`MAX`, organize formula operator choices, and give the Inspector a drag handle for its width.

Start from the [formula contract](../261230_12/formula-contract.md), [formula editor design](../261231_07-formula_editor_ui/README.md), and [operator lifecycle](../OPERATOR-LIFECYCLE-261227.md). Where earlier formula docs specify a stricter arithmetic matrix, use [Prompt 01](01-arithmetic-and-extrema.md) for the new Calculated column contract.

| Prompt | Deliverable | Verification gate |
| --- | --- | --- |
| [01. Relax arithmetic and add formula extrema](01-arithmetic-and-extrema.md) | Mixed numeric arithmetic and `MIN`/`MAX` in Structured and Text modes | Exact output types and values, strict comparisons and branching, legacy recalculation and replay |
| [02. Add explicit currency conversion and group formula choices](02-convert-and-operator-choices.md) | `CONVERT` with column, global, or fixed rates, and conceptual groups in formula operator pickers | Both editors round-trip saved formulas, and preview, recalculation, and world replay agree |
| [03. Add Group by minimum and maximum](03-group-by-extrema.md) | Numeric extrema in both Group by entry points | Preview and committed grouping agree, including currency and null-only groups |
| [04. Resize the Inspector](04-inspector-resize.md) | A desktop divider at the Inspector’s left edge | Mouse and keyboard resize the Inspector without disturbing either editor or the current draft |

Run the prompts in order. Run `yarn typecheck` and the affected unit and browser suites at each gate. At the final gate run `yarn typecheck`, `yarn test`, `yarn build`, and the affected Playwright suites. Record the commands, outcomes, and any verification gaps.
