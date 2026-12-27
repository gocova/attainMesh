# Set 06 · Prompt 03 · Commit column reordering and filters as graph operations

## Objective

Make column order and filters part of the selected view's reproducible lineage. Use grid gestures to author transformations that replay through the shared planner.

## Prerequisites and reuse

[Prompt 02](02-grid-sorting-and-rows.md) accepted. Reuse stable grid identities, the typed command boundary, immutable revisions, the [operator lifecycle](../OPERATOR-LIFECYCLE-261227.md), and the Set 04 mixed registry.

## Scope

- Let users drag column headers with a visible drop indicator. Commit one `SELECT` node at drop when the order changes. Offer **Move left** and **Move right** in the column menu and keep focus on the moved header. Separate drag, sort, and menu targets so each gesture invokes only its own action. Cancel widget-owned writes and restore the canonical order on rejection or cancellation.
- Persist the full ordered list of stable column IDs. In this increment `SELECT` reorders the existing columns. Validate that the list is a permutation of the input schema, including the key. Preserve row order, key identity, column types, values, and shared immutable column storage where possible. Use the output order in the grid, downstream schema, and CSV export.
- Open a filter form from the column menu. Offer comparisons appropriate to the column type and explicit null checks. Distinguish null from empty text and compare numeric and boolean values using their types. Let users review the condition before **Apply filter**, then publish one `FILTER` node. Store the typed predicate and stable column ID as parameters. Retain matching row IDs in input order, including when display sorting is active, and support empty outputs with the original schema.
- Show applied conditions on the corresponding headers and expose filter settings from the producing node. When revising a filter, preview and apply against that node's original input revision so previously excluded rows can return. Publish the replacement condition as a sibling and select its output. Preserve the original filter and its descendants for navigation.
- Distinguish an unchanged command from a new filter whose predicate happens to match every current row. A new predicate is part of lineage and must replay even when current values are identical. Canceled drafts, invalid parameters, same-position drops, and resubmission of an unchanged filter publish nothing.

## Acceptance

1. Reorder columns by drag and by keyboard menu action. Verify one connected node and revision per valid move, the selected output and breadcrumb, exact downstream and export column order, and stable input row and key identities. Verify canceled, same-position, and invalid reorder attempts leave lineage unchanged.
2. Apply text, numeric, boolean, and null filters to a fixture with distinguishable rows. Verify exact retained IDs, unchanged input schema, empty output behavior, and replay against the original input through the registry. Include a new predicate that currently matches every row and verify it is persisted. Confirm sorting never changes the filter's model row order.
3. Edit a filter to bring back an excluded row. Verify the new node uses the original filter input, the old branch remains navigable, and the selected output and header condition agree. Reject malformed or stale filters without graph or revision changes.
4. Verify the source-row actions stop at `SELECT` and `FILTER` outputs and become available again at an eligible source revision. Recheck cell and clipboard targeting after column reordering, including edits whose displayed position has changed.

## Completion report

Record command parameters, branch behavior, inferred and executed output checks, and browser evidence in [STATUS.md](STATUS.md).
