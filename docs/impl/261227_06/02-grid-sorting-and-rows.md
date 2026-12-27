# Set 06 · Prompt 02 · Sort by column and edit source rows in the grid

## Objective

Make column-header sorting and row entry work where the user is already looking. Keep sort state local and use the shared typed command for a row commit.

## Prerequisites and reuse

[Prompt 01](01-workspace-shell.md) accepted. Reuse the RevoGrid projection, typed values, stable row and column IDs, and revision-aware editing from Set 05.

## Scope

- Replace **Sort by key** with a single-click and keyboard-operable sort control at each column name. Cycle ascending, descending, and original revision order. Sort one column at a time. Expose sort direction visually and through accessible header state. Leave space for a separate column actions control.
- Compare numbers numerically, text as text (including leading-zero keys), and booleans in a consistent order. Keep null values last in both directions, distinguish empty text from null, and use original row order for ties. Sorting changes grid row order only. Preserve the underlying revision, path, run result, downstream row order, and CSV export order. Retain sorting after a grid edit when the sorted column is still valid and reset it when navigating to another table or revision.
- Keep edit and copy coordinates tied to stable identities. Preserve the Set 05 safeguard that rejects multi-row paste while sorted. Keep single-row paste working and return focus to the same cell identity when a key edit moves its row.
- Replace the detached row form with a **+ New row** affordance at the end of the grid. Open an inline draft, focus the key cell, and let users enter a required unique text key and optional typed initial values. Save the complete row in one command and keep validation beside the draft. Allow explicit cancellation and leave the draft unsaved when switching revisions. Extend the shared add-row command compatibly so existing key-only commands still replay.
- Place row removal in a row-header action that identifies the intended row, including when sorted. Use the same source editing policy for row removal and insertion. Source editing includes the imported source and revisions descended from it exclusively through direct table edits. Computed and transformed views direct users to the source lineage for row insertion or removal. Use graph lineage for this check so later prompts can apply the same policy at the command boundary.

## Acceptance

1. Sort by text, numeric, and boolean columns with mouse and keyboard. Check exact display order for negative numbers, zero, null, empty text, ties, and leading-zero keys. Verify the cycle restores original order and that the graph, revision, fixture result, and export remain unchanged.
2. Edit a sorted key and paste into a single sorted row. Verify that both target the intended IDs and that the active cell follows the edited row. Check multi-row sorted paste rejection remains atomic.
3. Add a row with a leading-zero key and typed initial values. Verify one node, revision, and breadcrumb segment. Attempt duplicate and missing keys and a malformed value, cancel a draft, and navigate away from a draft. Verify that only the successful save adds a row or advances the path.
4. Remove a row from a sorted source-edit revision through its header. Verify the intended ID was removed and the parent revision still shows the original rows. Exercise the source-lineage check with the first non-source operator in Prompt 03.

## Completion report

Record the sort comparison rules, row command compatibility, and browser and model evidence in [STATUS.md](STATUS.md).
