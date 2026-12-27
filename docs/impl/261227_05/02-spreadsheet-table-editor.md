# Set 05 · Prompt 02 · Edit table views with spreadsheet interactions

## Objective

Install the RevoGrid spreadsheet in the lower pane for everyday cell and range edits. Keep the breadcrumb at the top and node canvas above the taller spreadsheet pane. Give the grid distinct visual states for the active cell, selected range, and cell being edited.

## Prerequisites and reuse

[Prompt 01](01-table-node-workspace.md) accepted. Reuse the selected materialized view, typed table commands, clipboard parser, and shared DAG. Keep the breadcrumb and node editor connected to the table editor.

Read the [isolated prototype](prototype-revogrid/README.md), [adapter](prototype-revogrid/main.tsx), and [browser cases](prototype-revogrid/tests/spreadsheet.spec.ts). RevoGrid 4.28.3 with `solid-js` and `@solidjs/web` 2.0.6 is the integration baseline. Port the verified adapter behavior into the app's lower pane and retain the probe as independent evidence. Add the exact `@revolist/revogrid` dependency through root Yarn Classic and `yarn.lock` when implementing this prompt. Use the `@revolist/revogrid/loader` entry point and lazy-load it with the spreadsheet so Quick's initial load does not fetch grid code.

## Scope

- Display values as plain grid cells until a user starts editing. Give rows and columns readable headers. Keep row and column management controls accessible without putting form controls in every data cell.
- Click a cell to activate it. Use arrow keys to move by one cell and Tab or Shift+Tab to move between cells horizontally in reading order. Keep the active cell in view as it moves. Stop arrow navigation at the grid edges and let Tab leave the grid at its ends.
- Drag over cells or use Shift+Arrow to select a contiguous rectangular range. Keep the anchor cell and the selected area visibly distinct. A plain click or unmodified arrow key returns to a single active cell.
- Double-click, press F2, or type in the active cell to edit in place. Double-click and F2 open the existing value. Typing starts a replacement value. Enter commits through typed validation and Escape cancels. In edit mode, keep ordinary text movement and clipboard shortcuts available to the cell editor.
- In navigation mode, use Ctrl+C or Cmd+C to copy the selection as tab-separated cells and newline-separated rows. Use Ctrl+V or Cmd+V to paste a rectangular range starting at the active cell. Support both grid-to-grid copy and paste from spreadsheet applications through the plain-text clipboard format.
- On graph or breadcrumb navigation, clear the previous cell focus and range, discard any uncommitted cell edit, and project the selected revision into the same pane. When a valid edit advances the current view, preserve or restore the active cell when it still exists. Preserve existing CSV import and export, typed columns, and row and column management.

## Technical contracts

Keep focus and range selection in presentation state. Use accessible grid, cell, and header semantics, with a visible focus indicator. Give RevoGrid a disposable projection of rows and columns from the selected materialized revision. Keep the project and DAG authoritative. Resolve grid coordinates to the selected revision's stable row and column identities before invoking a command, especially when display order differs from model order. Guard delayed clipboard or editor events against a change of table or revision.

Intercept `beforeedit` to route a cell edit through the shared typed command. Intercept `beforepaste` before RevoGrid parses, clips, or writes the range. Prevent the default write and pass the original plain text through `parseClipboardRange`. Submit the entire rectangle once through the shared table command and refresh the grid from the published output revision. A successful data-changing paste creates exactly one transformation node, one immutable output revision, and one breadcrumb segment. Reject the entire paste if shape, bounds, or typed values are invalid. Use the copy hook with the prototype's quoting rules to round-trip quoted tabs, newlines, quotes, leading-zero text IDs, zero, null, and empty text. Copy, navigation, no-op edits, canceled edits, and rejected edits leave the graph and revision unchanged. Route or disable any other widget write paths so they cannot bypass the command boundary.

## Browser acceptance

Run these cases against the built app with the real lower pane, connected canvas, and breadcrumb. The prototype's passing checks are a baseline for porting, not the application gate.

1. With a table larger than the visible grid area, click a cell and navigate by Arrow, Tab, and Shift+Tab. Verify scroll into view, row wrapping for Tab navigation, arrow behavior at the grid edges, and that Tab and Shift+Tab can leave the grid at its ends. Verify the active cell, grid header semantics, and unchanged node and revision count.
2. Select the same multi-row, multi-column rectangle by mouse drag and by Shift+Arrow. Verify the exact selection and its visible highlight. Click a different cell and verify that selection returns to one cell.
3. Double-click a cell and commit a valid edit with Enter. Verify the updated value and a single new transformation node. Open a cell with F2, change its value, and press Escape. Verify the original value and unchanged revision. Type into an active cell to replace its value, then verify that a rejected typed value produces a diagnostic and leaves the committed value intact.
4. Copy a rectangle using the browser clipboard shortcut and paste it into a different in-bounds location starting at the active cell. Verify the clipboard payload and exact destination values. Paste a separate rectangle from spreadsheet-format clipboard text and verify text IDs and typed values. For each data-changing paste, verify exactly one new graph node, revision, and breadcrumb segment. Select the preceding breadcrumb segment and verify the original values are still available.
5. Paste a rectangle with one invalid typed value and then an out-of-bounds rectangle. Verify the diagnostic, original cell values, and unchanged graph, breadcrumb, and revision after each attempt.
6. Open an in-cell editor on a committed revision, type without committing, and switch to a different revision through the canvas. Verify that the draft value, focus, and range do not leak into the newly displayed output. Switch back through the breadcrumb and verify all values and revision counts. Recheck the default pane order and relative height using Prompt 01's browser gate after replacing the editor.
7. Run the existing CSV, shell, lineage, and fixture regressions. Verify that the built Quick entry does not fetch RevoGrid and that the spreadsheet loads without external requests. Record the production build's cold and total gzip sizes against the existing budgets and distinguish them from the isolated prototype measurements.

## Completion report

Record the change, browser commands and results, and any clipboard environment limitations in the stage STATUS.md.
