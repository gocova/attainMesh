# Set 0E · Prompt 04 · Commit Sort rows as a graph operation

## Objective

Persist a reproducible row order for downstream operators, including side-by-side concat and CSV export.

## Prerequisites and reuse

Reuse the existing [grid comparison rules](../261227_06/02-grid-sorting-and-rows.md), revision-aware table commands, and Inspector authoring. Build on the table representation and preview from [Prompt 02](02-generate-column.md) and [Prompt 03](03-world-preview.md).

## Scope

Add **Sort rows** to the operator palette. In the Inspector, select Input A and one or more ordered sort columns with an ascending or descending direction for each. Apply commits one graph node and one output revision. Column-header sorting remains a presentation control for the grid.

## Technical contracts

Persist sort keys by column ID. Use typed comparisons, compare text as text, put nulls last in either direction, and preserve input order when all configured keys tie. Keep row identities and cell values attached to the reordered rows. The committed order drives downstream execution and export.

The first release accepts sort keys whose values are shared across worlds. Apply the same row permutation to generated columns in every world. Report a world-varying sort key as incompatible in the Inspector.

## Acceptance

1. Apply a multi-key sort with mixed directions. Check numeric, text, and boolean order, including negatives, zero, leading zeros in text, empty text, nulls, and ties. Compare the committed revision, preview, and CSV order against an independent expected sequence.
2. Verify stable row identities and that generated values follow their original rows across the sort in multiple worlds. Attempt a sort on a world-varying column and verify the diagnostic points to the sort key.
3. Confirm one node and one output revision on Apply. Verify Cancel and invalid configuration create neither. Toggle header sorting and verify that downstream input order and CSV order remain as committed.

## Completion report

Record the model, replay, grid, and export evidence in [STATUS.md](STATUS.md).

## Implementation handoff

Sort rows persists an ordered list of column IDs and directions. The Inspector owns Input A and the sort keys. Applying changed settings to a saved sort creates a branch from the chosen input. Committed sort and grid header sorting use the same comparison rules. Grid header actions affect display order only.

Sort and filter share row-index maps across generated columns with the same backing layout. Numeric projections preserve the logical row and world axes, and downstream operators read values from the mapped rows. CSV export follows the committed shared-row order. Generated values are available in world preview.

Page requests for the same selection reuse one evaluated worker result. A newer page can render while an obsolete reply is still in flight. See the [independent review](STATUS.md#prompt-04-independent-review) for verification and memory measurements.
