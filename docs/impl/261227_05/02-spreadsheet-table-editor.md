# Set 05 · Prompt 02 · Edit table views with spreadsheet interactions

## Objective

Make the table editor work like a spreadsheet for everyday cell and range edits. Give the grid distinct visual states for the active cell, selected range, and cell being edited.

## Prerequisites and reuse

[Prompt 01](01-table-node-workspace.md) accepted. Reuse the selected materialized view, typed table commands, clipboard parser, and shared DAG. Keep the breadcrumb and node editor connected to the table editor.

## Scope

- Display values as plain grid cells until a user starts editing. Give rows and columns readable headers. Keep row and column management controls accessible without putting form controls in every data cell.
- Click a cell to activate it. Use arrow keys to move by one cell and Tab or Shift+Tab to move between cells horizontally in reading order. Keep the active cell in view as it moves. Stop arrow navigation at the grid edges and let Tab leave the grid at its ends.
- Drag over cells or use Shift+Arrow to select a contiguous rectangular range. Keep the anchor cell and the selected area visibly distinct. A plain click or unmodified arrow key returns to a single active cell.
- Double-click, press F2, or type in the active cell to edit in place. Double-click and F2 open the existing value. Typing starts a replacement value. Enter commits through typed validation and Escape cancels. In edit mode, keep ordinary text movement and clipboard shortcuts available to the cell editor.
- In navigation mode, use Ctrl+C or Cmd+C to copy the selection as tab-separated cells and newline-separated rows. Use Ctrl+V or Cmd+V to paste a rectangular range starting at the active cell. Support both grid-to-grid copy and paste from spreadsheet applications through the plain-text clipboard format.

## Technical contracts

Keep focus and range selection in presentation state. Use accessible grid, cell, and header semantics, with a visible focus indicator. Resolve edit targets against the active materialized view and its stable row and column identities. Reuse typed validation and preserve text IDs with leading zeroes, zero, null, and empty text. Handle quoted tabs, newlines, and quotes using the shared clipboard format.

Submit a successful data-changing paste as one atomic range command. It creates exactly one transformation node, one immutable output revision, and one breadcrumb segment regardless of the rectangle's size. Reject the entire paste if shape, bounds, or typed values are invalid. Copy, navigation, canceled edits, and rejected edits leave the graph and revision unchanged.

## Browser acceptance

1. With a table larger than the visible grid area, click a cell and navigate by Arrow, Tab, and Shift+Tab. Verify the active cell, scroll into view, arrow behavior at the grid edges, and that Tab can leave the grid. Verify that navigation adds no node or revision.
2. Select the same multi-row, multi-column rectangle by mouse drag and by Shift+Arrow. Verify the exact selection and its visible highlight. Click a different cell and verify that selection returns to one cell.
3. Double-click a cell and commit a valid edit with Enter. Verify the updated value and a single new transformation node. Open a cell with F2, change its value, and press Escape. Verify the original value and unchanged revision. Type into an active cell to replace its value, then verify that a rejected typed value produces a diagnostic and leaves the committed value intact.
4. Copy a rectangle using the browser clipboard shortcut and paste it into a different in-bounds location starting at the active cell. Verify the clipboard payload and exact destination values. Paste a separate rectangle from spreadsheet-format clipboard text and verify text IDs and typed values. For each data-changing paste, verify exactly one new graph node, revision, and breadcrumb segment. Select the preceding breadcrumb segment and verify the original values are still available.
5. Paste a rectangle with one invalid typed value and then an out-of-bounds rectangle. Verify the diagnostic, original cell values, and unchanged graph, breadcrumb, and revision after each attempt.

## Completion report

Record the change, browser commands and results, and any clipboard environment limitations in the stage STATUS.md.
