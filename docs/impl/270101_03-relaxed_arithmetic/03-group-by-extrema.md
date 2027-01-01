# Prompt 03 · Add Group by minimum and maximum

Add `Minimum` and `Maximum` to the Group by function picker in the [Inspector](../../../src/ui/group-inspector.tsx) and the [inline table Group by editor](../../../src/ui/table.tsx). Update the command contract, schema inference, and grouped evaluation in the [table model](../../../src/model/table.ts) and the existing [table command integration](../../../src/core/operators/table-commands.ts).

- Each extremum consumes one ratio or money column and preserves its type and currency. Skip null values inside each group and emit null for an all-null group. Use an initial value from the group so positive-only minima and negative-only maxima work. Validate numeric inputs consistently with existing aggregates. Compute each extremum in the existing single pass over group inputs without sorting or accumulating the group’s input values.
- Reuse shared labels and eligibility for the two editors where practical. Keep stable aggregation IDs, grouping keys, group order, preview and export behavior, and the existing results for Row count, Sum, and Average. Preserve the current Group by eligibility boundary for tables with world-varying columns.

## Acceptance

- Use multiple groups with ratio and money measures, nulls, all-null values, all-positive minima, all-negative maxima, and ties. Verify exact output values and money currency. Include an empty input and an invalid measure reference or type. Compare Minimum and Maximum next to existing aggregations in one command.
- Preview, apply, reopen, and edit a grouping through both entry points. Check that the preview, committed values, and exported result agree, and that existing Group by commands still open and recalculate. Extend [Group by unit tests](../../../tests/unit/group-by.test.mjs) and [Group by browser tests](../../../tests/browser/group-by-06.spec.ts).
