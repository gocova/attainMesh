# Workspace interaction addendum

This addendum extends [the table and node workspace](01-table-node-workspace.md) and [the spreadsheet editor](02-spreadsheet-table-editor.md). It covers node placement, canvas panning, and scrolling through tables larger than the visible grid.

## Node placement and canvas panning

- Drag a program node, a pending operator, or a table revision node to move it independently. Table lineage edges follow their endpoints during the drag.
- Drag the empty canvas to pan horizontally and vertically. The nodes, lineage edges, and canvas background move together. The operator toolbar and pane controls stay accessible.
- Clicking or activating a node with the keyboard still selects it. A node drag preserves the current selection, so moving a revision node keeps the current table output visible.
- **Reset layout** restores the default node positions and canvas view. Node offsets and pan live in the open workspace. These gestures only update the view and create no project revisions.

## Spreadsheet scrolling

- Scroll horizontally to reach more columns or vertically to reach more rows. Column headers stay at the top and move horizontally with their columns. Row numbers stay along the left and move vertically with their rows.
- The grid uses RevoGrid's synchronized scrollbars and header bands. The grid now fills the available space in the table pane, including when maximized. Its default minimum height previously pushed the horizontal scrollbar below the shorter grid container.
- The lower pane gives more space to the grid by removing duplicate headings and moving the explanation of empty CSV fields into the import dialog. Revision navigation and the existing cell editing, selection, and clipboard controls remain available.

## Verification

- The [table graph browser test](../../../tests/browser/table-graph.spec.ts) drags a revision node and a program node, checks that the lineage edge follows its endpoint, pans the canvas, and verifies layout reset and node selection.
- The [spreadsheet browser test](../../../tests/browser/spreadsheet.spec.ts) scrolls a 35-row, 12-column table in both directions. It checks that the header bands stay aligned and that the horizontal scrollbar fits inside the stacked table pane.
- `yarn typecheck` and `yarn build` passed. `yarn test` passed all 65 unit tests. The production-preview browser suite passed all 36 tests using local Chrome with one worker. The new interaction checks use mouse input.
