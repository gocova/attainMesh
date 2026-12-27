# Set 06 · Prompt 01 · Simplify workspace navigation, import, and results

## Objective

Remove the mode bar and give navigation, CSV import, and results a clear home around the existing breadcrumb, node canvas, and table editor.

## Prerequisites and reuse

Review both [Set 05 gates](../261227_05/STATUS.md) and record their disposition. Reuse the shared workspace selection and editor layout, project tree, inspector, CSV preview and mapping, and fixture result handling in `src/ui`.

## Scope

- Remove the mode bar and its styles. Use the brand or a Home control to open Quick. Open tables and programs from the project tree and keep Quick's sample and project shortcuts as entry points to the same workspace. Opening a table restores its last valid revision and reveals the spreadsheet. Opening a program reveals its graph and retains access to inspection. A selected program node with no materialized table still shows an explicit unavailable state.
- Give the left project tree and right inspector chevrons that point in the direction the panel will move. Keep each toggle in the same rail when collapsed so it can reopen the panel. Provide action labels, visible keyboard focus, and expanded state. Preserve the selected item and workspace layout across toggles. Retain the Set 05 editor pane controls and default stacked layout with the taller spreadsheet.
- Put an **Import CSV** icon button next to **Export CSV** in the table editor header, with a visible tooltip and accessible name. Make the import assistant reachable before a project or table exists with a labeled empty-state action. Quick must still provide a route to that empty table workspace after removal of the mode bar.
- Open the same focused dialog from either import entry point. Let users choose a local CSV, review the preview and column mapping, set types and currency where applicable, and choose the unique text key. Commit only through **Import table**. A successful import creates and selects the new source in the tree, breadcrumb, canvas, and spreadsheet. File replacement, cancellation, and stale file reads leave the project intact until a valid commit. Keep focus within the dialog while it is open and restore it on close to the trigger or the new table when appropriate.
- Put **Results & diagnostics** in a dock at the bottom of the central workspace. Start collapsed with an accessible expand control and a compact status for active runs, available results, or diagnostics. Expand within the layout with bounded, scrollable content so the breadcrumb and current editors stay available. Keep edit validation near the relevant grid control or dialog. Preserve fixture labeling and the current run-result identity and invalidation behavior.

## Browser acceptance

1. Start in Quick, load the sample, open a table and a program from the tree, and return Home. Verify that each entry point opens the right selection and pane in the shared workspace. Reopen a table with an earlier revision selected and check that its breadcrumb and grid are restored.
2. Collapse and reopen both side panels with mouse and keyboard. Verify the controls remain visible and focused appropriately, while grid selection, graph selection, and the editor pane arrangement are retained.
3. Open the import assistant through the empty state and the header icon. Exercise focus, invalid mapping, cancellation during preview, and a valid import with leading-zero keys, typed values, null, and quoted empty text. Verify one new source, the selected output, and a matching CSV export. Export is available for the selected materialized table.
4. Show the fixture result and open and close the dock with the editors visible. Verify the dock never covers the breadcrumb or either editor and its content can scroll when needed. Check a rejected edit near its control and verify the fixture result remains current. Check that a committed edit invalidates the stale result.
5. Run the shell, workspace, fixture, spreadsheet, and CSV regressions. Verify that the production Quick entry still skips RevoGrid and the CSV flow stays local.

## Completion report

Record the navigation and focus behavior, browser commands and results, and any remaining gates in [STATUS.md](STATUS.md).
