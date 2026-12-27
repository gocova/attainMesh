# Set 04 progress

## Prompt 01 plan — import, edit and export tables

- [x] Reuse the existing draft, InputTable and fixture boundary; define atomic table commands with stable IDs, revision updates, typed validation and no partial range commits.
- [x] Implement robust local CSV parsing, preview, explicit column types and key mapping, and CSV export/reimport. Preserve zero, null and text identifiers; make mapping visible in Quick.
- [x] Extend the existing Table surface with accessible import, cell/clipboard range editing, rows and columns. Keep presentation state separate and retain fixture labeling and stale-response safeguards.
- [x] Add focused model and browser coverage for import/mapping, edits, duplicate keys, conversion failures, structure changes and round trips. Run Yarn checks, measure bundle impact and document actual results and limitations; stop before Prompt 02.

The user explicitly requested this prompt after Set 01 verification. Set 01's broader acceptance and historical v0.4 shell acceptance remain open; this work does not imply either acceptance. CodeGraph reports 26 indexed files and identifies InputTable's project/draft and fixture dependencies. The existing worktree was clean. Inspected the dark workbench reference: persistent project hierarchy, central workspace and contextual inspector inform the existing shell; this prompt adds table functionality within it, without implementing the depicted graph or generator editor.

## Prompt 01 evidence and completion ledger

**Status** — Executed and independently verified. Formal Set 01 and historical v0.4 shell acceptance remain open. [Prompt 02](02-logical-graph.md) has not started.

- Added `src/model/table.ts` with CSV parsing and export, explicit mapping, text keys, validation and immutable commands for ranges, row and column changes. A committed edit replaces the table and increments the shared draft revision. Invalid conversions, duplicate keys and invalid ranges leave the original table unchanged. Row identities and existing column IDs survive edits, and an imported key remains text with leading zeroes preserved. Empty unquoted fields map to null, quoted empty strings stay text, and numeric zero remains zero. Text, money, ratio and boolean mappings are supported.
- Added a lazy-loaded Table editor with local file preview, mapping and key selection, editable cells, tab/newline clipboard ranges, row and column controls, and CSV download. Quick displays each table's key and typed mapping. A table edit aborts an active fixture request and clears the old result; the existing fixture service remains labeled and rejects non-fixture content. No graph editor or real execution was added.
- The original implementation reported 17 unit and five browser passes, with 16,745 gzip bytes of cold JavaScript and 21,899 across distinct JS chunks. The focused review below records results for the corrected implementation.

### Prompt 01 independent review

- Replaced full-draft remounts with table, row, and column views keyed by stable IDs. A pointer action or Tab can now follow a committed edit without losing its target. Removed value-derived row ARIA names that mirrored legacy selectors. The shell tests now assert values through the labeled editable controls.
- Clipboard ranges now recognize quoted tabs, newlines, doubled quotes and empty text. Ragged, fractional-origin and out-of-bounds ranges are rejected before editing. Multiline editors preserve the content through subsequent edits. Selecting a new file invalidates a pending preview from the previous selection.
- Import mapping accepts a three-letter currency code for money and defaults to USD. Quick displays the chosen currency and key, and imported tables retain the file name without its extension so they can be distinguished. Loading the synthetic sample asks before replacing an imported project or committed edits.
- The original tests use meaningful assertions for CSV parsing, preservation of zero and null, and rejected mutations. The review added regressions for quoted clipboard ranges and currency mapping, and strengthened the browser round trip to assert exact CSV output and remapped values. A fixture browser test verifies that a rejected edit preserves the current result and a committed edit invalidates it. Test clipboard event construction is confined to the browser tests.
- `node --experimental-strip-types --test tests/unit/table.test.mjs` passed 5/5. `CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' yarn test:browser tests/browser/table.spec.ts tests/browser/shell.spec.ts tests/browser/fixture.spec.ts` passed 6/6 on Chrome 159.0.8154.113. These cover the changed table, shell and fixture-result paths. The unrelated core and fixture unit suites were outside the focused run.
- `yarn typecheck`, `yarn build` and `yarn measure:bundle` passed. Cold JS is 47,783 raw / 18,722 gzip bytes, and all distinct JS is 62,265 raw / 24,450 gzip bytes. The lazy Table chunk is 12,830 raw / 4,750 gzip bytes. Compared with Set 01, cold and distinct JS grew by 2,334 and 7,084 gzip bytes. The shell browser check confirms the Table chunk loads only on demand. No large-file latency, memory, or frame-rate benchmark was run.

### Limitations and handoff

- CSV carries values and headers. Reimport requires reapplying type, key, and currency mapping, and assigns new project table and column identities. Export preserves formula-like text verbatim. Clearing a cell or pasting an unquoted empty field sets null. Missing cells and explicit null both export as empty fields.
- Browser clipboard tests dispatch a synthetic paste event. OS clipboard permissions remain unverified. The editor renders all rows, and large-table responsiveness and broader accessibility remain open. Logical revisions, undo/redo, persisted project identity, and graph editing remain downstream work.
