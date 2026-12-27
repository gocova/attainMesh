# Set 06 · Refine the workspace and spreadsheet authoring

Build on the [Set 05 workspace and RevoGrid integration](../261227_05/README.md). Keep the breadcrumb, node canvas, and selected table together. Make routine editing available where users work in the grid and show the effect of committed transformations in the shared DAG.

Read the [roadmap](../README-261227.md) and [common prompt](../COMMON-PROMPT-261227.md). Run the prompts in order, one accepted increment at a time, and record observed evidence in [STATUS.md](STATUS.md). Complete the Set 06 gates before starting Set 07.

1. [Simplify workspace navigation, import, and results](01-workspace-shell.md)
2. [Sort by column and edit source rows in the grid](02-grid-sorting-and-rows.md)
3. [Commit column reordering and filters as graph operations](03-select-and-filter.md)
4. [Add typed blank and calculated columns](04-add-columns.md)
5. [Author grouped views and verify the integrated workflow](05-group-by.md)

Display sorting, focus, navigation, and panel state belong to the workspace. Successful data edits and committed transforms publish through the canonical project and DAG. A CSV import creates a new table source. Row insertion belongs to the source and its direct-edit lineage. Calculated values and grouped output are read-only in the grid.
