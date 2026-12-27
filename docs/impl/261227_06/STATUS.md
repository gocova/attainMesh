# Set 06 status

Prompt 01 is implemented and [independently verified](#prompt-01-independent-review). Prompts 02–05 remain pending. Both [Set 05 workspace](../261227_05/STATUS.md#prompt-01-independent-review) and [spreadsheet](../261227_05/STATUS.md#prompt-02-independent-review) reviews serve as prerequisites. Their open acceptance items and limitations carry forward.

| Prompt | Implementation and acceptance |
|---|---|
| [01 · Workspace shell](01-workspace-shell.md) | Implemented and independently verified in headless Chrome |
| [02 · Grid sorting and source rows](02-grid-sorting-and-rows.md) | Pending |
| [03 · SELECT and FILTER](03-select-and-filter.md) | Pending |
| [04 · Blank and calculated columns](04-add-columns.md) | Pending |
| [05 · GROUP BY and integrated verification](05-group-by.md) | Pending |

For each completed increment, record prerequisite results, reused components, decisions affecting contracts, commands and observed outputs, remaining gates, and the next prompt.

## Prompt 01 implementation plan

- [x] Reuse the shared workspace, project tree, inspector, table editor, CSV assistant and fixture result path. Replace mode navigation with Home, tree and Quick entry points while retaining table revision and program selection.
- [x] Add persistent, accessible side-panel rail toggles and a bounded results dock; preserve editor pane and selection state.
- [x] Move CSV entry to an empty workspace action and table header, sharing a focused, transactional import dialog with cancellation and stale-read protection.
- [x] Inspect the supplied workbench reference and exercise navigation, panel controls, import, focus, results and invalidation in browser regressions. Run relevant Yarn checks and bundle measurement; record actual evidence and remaining gates before stopping at Prompt 01.

Prerequisites: Set 05 prompts 01 and 02 are implemented and independently verified; historical Set 01 and shell acceptance and the limitations recorded in Set 05 remain open. CodeGraph is available and up to date (44 indexed files); the working tree was clean at entry. No subsequent prompt is authorized in this increment.

## Prompt 01 initial progress and evidence

Inspected the supplied workbench reference: its top context, side inspector, canvas and lower data pane informed the shell. Removed the mode bar; the brand returns to Quick, Quick offers an empty table workspace, and the project tree opens tables and program nodes. Side rails retain their toggles when collapsed. The results section starts collapsed and limits expanded content height. The existing CSV preview and mapping now use a native modal, with cancellation invalidating pending reads and import committing through the existing table path. The import icon is currently beside export in the table toolbar. Program-only output remains explicitly unavailable.

- `yarn typecheck`, `yarn test` (28/28), and `yarn build` (86 modules) passed. `yarn measure:bundle` measured 26,764 gzip bytes cold JS and 140,093 bytes across distinct JS, versus 26,791 and 139,884 in the Set 05 review. No runtime or memory benchmark was run.
- `CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' yarn test:browser tests/browser/workspace-shell-06.spec.ts` passed 1/1. It checks lazy Quick and empty workspace, local CSV import and duplicate-key rejection/cancellation, panel toggles and keyboard focus, fixture display, rejected and committed edits, and same-origin requests. The first sandboxed attempt could not bind the preview server; the approved unsandboxed run passed.
- Existing browser regressions still target the removed mode bar and inline import. They have not been migrated or run as a suite. Full acceptance remains open, including program/tree navigation and revision restoration, both panel controls across selection and pane states, import replacement/stale reads and focus trapping, export round trip, dock geometry and scrolling, and narrow viewport behavior. The native dialog's behavior beyond the exercised Chrome case is unverified. The import icon still needs to be moved to the table editor header. Set 05's screen-reader, touch, browser compatibility and large-table limitations and the historical acceptance gates remain open.

The gaps in this initial handoff were addressed in the completion evidence below.

## Prompt 01 completion ledger

- Navigation uses the brand for Home, Quick shortcuts and project-tree entries for the shared workspace. Opening a table restores its selected revision; opening a program selects a node and exposes its inspector and unavailable table output. Both side rails keep their chevrons, action names, expanded state and keyboard focus. Panel toggles retain the grid cell and range selection, graph selection and editor arrangement. A targeted RevoGrid focus-loss guard applies only to rail interactions; normal revision changes still clear selection.
- The table editor header now places Import CSV beside Export CSV, with a tooltip visible on hover and focus. The empty workspace also opens the same native dialog. The dialog traps Tab, restores focus on cancellation and ignores replaced or cancelled delayed reads. Successful imports select a new source and focus its table selector after the lazy grid mounts; a bounded observer avoids stealing focus if the user has moved elsewhere. Types, currency, key validation and CSV serialization use the existing model paths. The results dock starts collapsed, shows compact run/result/diagnostic status and bounds its expanded scrolling beneath the editors.
- `yarn typecheck`, `yarn test` (28/28), `yarn build` (86 modules), and `git diff --check` passed. `CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' yarn test:browser --workers=1` passed 16/16. The migrated shell, workspace, fixture, spreadsheet, lineage and CSV cases cover tree and Home navigation, historical revision restoration, side-panel mouse and keyboard behavior and selected ranges, pane geometry, import and export round trips, typed and empty values, invalid mappings, controlled delayed-read replacement and cancellation, modal focus, fixture invalidation and same-origin traffic. The dock scroll test inserts long diagnostic content in the browser test to exercise its bounded container. Initial runs caught a grid selection loss, a lazy-mount focus race, an outdated selector, and one Chrome context startup timeout; the final serial run passed after corrections.
- `yarn measure:bundle` on the final production build measured **26,772 gzip bytes cold JS** and **140,601 gzip bytes across distinct JS** (per-file gzip level 9), within the 100 KiB and 250 KiB budgets. Against the Set 05 review, cold JS decreased 19 bytes and distinct JS increased 717 bytes. Quick and the empty workspace did not request spreadsheet chunks in the browser checks. No frame-rate, long-session or large-table memory benchmark was run.

Remaining limitations: the browser checks used headless Chrome with clipboard permissions; screen-reader, touch, host clipboard and broader browser behavior remain unverified. Set 05's large-table responsiveness and memory limitations, fixture-only execution, and formal historical Set 01 and shell acceptance remain open. The requested work stops here; Prompt 02 has not started.

## Prompt 01 independent review

- Verified the removal of the mode bar and reuse of the shared draft, revision commands, and RevoGrid 4.28.3 adapter. Opening a program from a table-only layout could previously leave its canvas hidden. Quick and the tree now use the same program-opening action and restore both panes. The tree visibly and programmatically marks the active table or program. The inspector opens on program entry, and export is disabled for program nodes without materialized output. Breadcrumb, grid, and export use the same resolved table revision.
- Opening the CSV dialog from a minimized table restores the pane. Cancellation returns focus to the opener. A successful import commits before closing and focuses the table selector. A loading boundary around the lazy spreadsheet keeps that selector mounted and replaces the document-wide focus observer. Import feedback stays in the dialog, grid feedback stays next to the grid, and the collapsed dock announces status. At narrow widths the two rail controls share a row and are adjacent in the keyboard order.
- Reviewed the migrated tests against the previous workspace, lineage, clipboard, CSV, and fixture cases. The modal's background-inert check replaces the old inline mapping test that changed panes mid-import. The delayed-read checks await completion after replacement and after reopening a cancelled dialog. The browser cases verify an exact historical CSV export and an imported source with leading-zero keys, a typed money column, null, and quoted empty text. The dock overflow test inserts tall content inside the test to exercise scrolling independently of fixture length.
- Found no test-only code in the changed production paths. The delayed file read and long dock content are supplied in Playwright. The RevoGrid selection guard handles actual rail interactions and releases its listeners on unmount. The build includes the pinned grid's MIT notice. Request assertions confirm Quick and the empty workspace skip RevoGrid and the CSV flow uses only the preview origin.
- `yarn typecheck`, `yarn build` (86 modules), and `git diff --check` passed. The seven affected browser specs passed **16/16** on headless Chrome 159.0.8154.113. The local server required execution outside the sandbox. Model and service unit code was unchanged, so the review used the affected browser specs for verification.

```sh
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  yarn test:browser --workers=1 \
  tests/browser/shell.spec.ts tests/browser/workspace-shell-06.spec.ts \
  tests/browser/workspace.spec.ts tests/browser/fixture.spec.ts \
  tests/browser/spreadsheet.spec.ts tests/browser/table-graph.spec.ts tests/browser/table.spec.ts
```

- `yarn measure:bundle` measured **28,974 gzip bytes cold JS** and **142,742 gzip bytes across distinct JS** at per-file gzip level 9. These are 2,202 and 2,141 bytes above the implementation handoff and within the 100 KiB and 250 KiB budgets. The build puts a shared table chunk in the cold path with the grid loading boundary. RevoGrid remains lazy.
- Screen-reader and touch behavior, host clipboard interoperability, other browsers, frame rate, large-table and long-session memory, and historical Set 01 and shell acceptance remain open. Browser execution remains fixture-only. Prompt 02 has not started.
