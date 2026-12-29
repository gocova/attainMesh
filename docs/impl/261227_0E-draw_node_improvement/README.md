# Set 0E · Generate columns and combine tables

Add a stochastic column to a table, inspect it in one simulated world, and compose table revisions with Sort rows and Concat.

Read the [roadmap](../README-261227.md), [common prompt](../COMMON-PROMPT-261227.md), [operator lifecycle](../OPERATOR-LIFECYCLE-261227.md), and [Inspector authoring rules](../261227_0A/OPERATOR-EDITOR-ADDENDUM.md). Build on the existing [workspace and table operators](../261227_06/README.md) and [world-aware execution](../261227_07/README.md).

Complete one numbered prompt at a time. Record actual commands, results, measurements, and remaining gates in the [stage ledger](STATUS.md).

1. [Create the Project variables sheet](01-project-variables.md)
2. [Author a Generate column node](02-generate-column.md)
3. [Inspect table output for a selected world](03-world-preview.md)
4. [Commit Sort rows as a graph operation](04-sort-rows.md)
5. [Concatenate tables by rows or columns](05-concat.md)

## Stage acceptance

1. Set `Attainment volatility` in Project variables. On a roster, create `Simulated attainment` with its mean bound to `Expected attainment` and its standard deviation bound to the project variable. Use the generated column in a downstream numeric calculation. Select the generator from the graph and verify that the spreadsheet and Inspector follow the selected revision.
2. Verify exact draws with a zero standard deviation, then use a positive standard deviation and compare the same row and world across draft preview, completed-run replay, and different batch sizes. Rename the variable and confirm the binding survives. Change its value and confirm that the original snapshot still replays the original value.
3. Append two rosters with duplicate data rows and an optional unmatched column. Sort two branches by a unique employee key and concatenate them side by side. Check the exact output rows, column order, and lineage. Verify that grid-only sorting leaves the pairing unchanged.
4. Run the 40-row, 10,000-world browser benchmark with a generated column. Record elapsed time, peak column buffer use, and preview responsiveness. Record results for `yarn typecheck`, `yarn test`, `yarn build`, and `yarn test:browser`, including existing generator and table regression coverage.
