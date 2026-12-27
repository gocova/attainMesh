# RevoGrid spreadsheet prototype

This standalone probe uses RevoGrid 4.28.3, SolidJS and `@solidjs/web` 2.0.6, and the app's Vite and Solid plugin versions. It imports the existing clipboard parser and table revision commands. The production app has no dependency on this directory.

RevoGrid displays a copy of the selected materialized rows. The probe cancels RevoGrid's default writes and submits cell edits and raw clipboard text to the existing transactional table commands. This lets the model validate the entire rectangle before RevoGrid can trim it to the grid bounds. A successful command publishes the new revision back to the grid. The adapter also provides F2, Tab movement in reading order, and explicit focus handoff at each end of the grid. It quotes clipboard text when needed to preserve tabs, newlines, quotes, and the distinction between empty text and null.

From this directory, run `npm ci --ignore-scripts` and `npm test`. The tests build the probe and start a local preview on port 4185. Use `npx playwright install chromium` to install Playwright Chromium or set `CHROME_BIN` to an existing Chromium executable. For manual exploration, run `npm run dev` and open `http://127.0.0.1:4185`. The probe needs the Vite server, so opening `index.html` directly from disk will not load it.

The production build, strict TypeScript check of the adapter, and all five Playwright tests passed on Chrome 159.0.8154.113. The browser tests cover:

- Arrow navigation and scrolling, Tab and Shift+Tab across rows, and focus leaving the grid at either end.
- Mouse drag and Shift+Arrow selecting the same visible rectangle, with plain click and Arrow returning to a single cell.
- Double-click, F2, and typing to edit. Enter commits a valid value once, Escape cancels, and an invalid value leaves the graph unchanged. Text selection and the clipboard still work inside the cell editor.
- Real clipboard shortcuts for rectangular copy and paste. Every successful 2×2 paste adds one node, one revision, and one breadcrumb segment. Invalid money and out-of-bounds pastes preserve the complete graph and cell values.
- Switching among the source and two committed revisions through the breadcrumb. The grid shows the selected snapshot, clears the old focus and selection, and discards any open uncommitted edit without changing the graph.

The isolated build emitted 16 JavaScript files totaling 126,444 bytes with per-file gzip at level 9, including the probe and its shared imports. This is separate from the production app's bundle. The probe checks grid semantics and keyboard behavior in Chromium. Screen-reader testing, other browsers, and integration with the real node canvas remain outside this verification. [Set 05 Prompt 02](../02-spreadsheet-table-editor.md) still applies to the integrated app.
