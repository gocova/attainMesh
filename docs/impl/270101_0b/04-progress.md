# Prompt 04 progress · Distinguish JSON editors in the toolbar rail

[Prompt](04-json-operator-rail.md) · [Prompt set](README.md) · [Stage ledger](STATUS.md)

## Status

Prompt 04 is implemented and verified in the working tree against Prompt 03 commit `00eeddf`. Changes are uncommitted.

## Plan (saved before changes)

### Scope and constraints

- Apply one darker background only to toolbar-rail buttons whose new-draft workflow exposes editable JSON parameters.
- Keep every operator's current Inspector, input selection, Apply/Cancel flow, icon art, group colors, labels, rail dimensions, grouping, scrolling and shortcuts.
- Ground classification in shared catalog metadata used by the actual editors rather than a separate styling allowlist.
- Start from Prompt 03 commit `00eeddf`. CodeGraph status before source reads: 185 files, 3,940 nodes, 20,857 edges, up to date.
- Use Yarn: `yarn typecheck`, affected `yarn test` files, `yarn build`, affected `yarn test:browser` suites, and `git diff --check`.
- **Skip bundle sizing** per the task instruction.
- Preserve unrelated work. Do not add test-only properties/hooks to production code. Do not delete files. Do not commit.
- Generator parameter editing remains in the Inspector through `GeneratorEditor` and `GenerateColumnInspector`; no move is made or recommended.

### Complete rail audit (42 catalog entries)

Legend: **JSON** means the new-draft flow exposes an editable JSON field; **Standard** means it does not.

| Rail entry | Label | New-draft destination | JSON field source | Classification |
| --- | --- | --- | --- | --- |
| `source` | Numeric source | `OperatorInspector` | `Parameters (JSON)` via default `{column:''}` | **JSON** |
| `constant` | Constant | `OperatorInspector` | `Parameters (JSON)` via default `{constant:{value:0,unit:'ratio'}}` | **JSON** |
| `table.column` | Project column | `OperatorInspector` | `Parameters (JSON)` via default `{column:''}` | **JSON** |
| `table.source` | Table source | `OperatorInspector` | No default params in new draft; no JSON field | Standard |
| `table.view` | Table view | `OperatorInspector` | No default params in new draft; no JSON field | Standard |
| `publish` | Publish | `OperatorInspector` | `Parameters (JSON)` explicitly exposed for `publish` | **JSON** |
| `add` | Add | `OperatorInspector` | No JSON field for new draft | Standard |
| `subtract` | Subtract | `OperatorInspector` | No JSON field for new draft | Standard |
| `multiply` | Multiply | `OperatorInspector` | No JSON field for new draft | Standard |
| `divide` | Divide | `OperatorInspector` | No JSON field for new draft | Standard |
| `max` | Max | `OperatorInspector` | No JSON field for new draft | Standard |
| `gt` | Gt | `OperatorInspector` | No JSON field for new draft | Standard |
| `gte` | Gte | `OperatorInspector` | No JSON field for new draft | Standard |
| `lt` | Lt | `OperatorInspector` | No JSON field for new draft | Standard |
| `lte` | Lte | `OperatorInspector` | No JSON field for new draft | Standard |
| `eq` | Eq | `OperatorInspector` | No JSON field for new draft | Standard |
| `select` | Conditional select | `OperatorInspector` | No JSON field for new draft | Standard |
| `generator.draw` | Generator draw | `OperatorInspector` | Typed generator/stream controls; no JSON field for new draft | Standard |
| `allocate` | Allocate | `OperatorInspector` | `Parameters (JSON)` via default `{relationship:...}` | **JSON** |
| `group.sum` | Grouped sum | `OperatorInspector` | `Parameters (JSON)` via default `{relationship:...}` | **JSON** |
| `allocate.table` | Allocate from table | `OperatorInspector` | `Parameters (JSON)` via default `{tableRelationship:...}` | **JSON** |
| `group.sum.table` | Grouped sum from table | `OperatorInspector` | `Parameters (JSON)` via default `{tableRelationship:...}` | **JSON** |
| `lookup` | Lookup | `OperatorInspector` | `Parameters (JSON)` via default `{lookup:...}` | **JSON** |
| `table.lookup` | Table lookup | `OperatorInspector` | `Parameters (JSON)` via default `{tableLookup:...}` | **JSON** |
| `consume` | Consume | `OperatorInspector` | `Parameters (JSON)` via default `{publicationName,publicationScope}` | **JSON** |
| `table.resize` | Resize Table | `TableTransformInspector` → `TransformEditor` | Typed controls only | Standard |
| `table.join` | Join Tables | `TableTransformInspector` → `TransformEditor` | Typed controls only | Standard |
| `table.concat` | Concat | `TableTransformInspector` → `ConcatInspector` | Typed controls only | Standard |
| `table.range` | Edit range | `Inspector` → `TableCommandEditor` | `Table parameters (JSON)` textarea | **JSON** |
| `table.edit-cells` | Edit cells | Grid cell-batch edit mode (`pendingCellBatch`) | No Inspector JSON editor | Standard |
| `table.add-row` | Add row | `RowCommandEditor` (after input selection if needed) | Typed row inputs only | Standard |
| `table.remove-row` | Remove row | `RowCommandEditor` (after input selection if needed) | Typed row selector only | Standard |
| `table.select` | Select columns | `Inspector` → `TableCommandEditor` | `Table parameters (JSON)` textarea | **JSON** |
| `table.filter` | Filter | `FilterInspector` | Typed column/comparison/value controls | Standard |
| `table.sort-rows` | Sort rows | `TableTransformInspector` → `SortEditor` | Typed controls only | Standard |
| `table.group-by` | Group by | `GroupInspector` | Typed grouping controls only | Standard |
| `table.add-column` | Add column | `Inspector` → `TableCommandEditor` | `Table parameters (JSON)` textarea | **JSON** |
| `table.calculate-column` | Calculated column | `CalculatedColumnInspector` | Typed formula/guide controls only | Standard |
| `table.generate-column` | Generate column | `GenerateColumnInspector` | Typed distribution/binding controls only | Standard |
| `table.rename-column` | Rename column | `Inspector` → `TableCommandEditor` | `Table parameters (JSON)` textarea | **JSON** |
| `table.remove-column` | Remove column | `Inspector` → `TableCommandEditor` | `Table parameters (JSON)` textarea | **JSON** |
| `table.change-type` | Change type | `Inspector` → `TableCommandEditor` | `Table parameters (JSON)` textarea | **JSON** |

**Totals:** 17 JSON entries (11 program JSON + 6 table-command JSON), 25 standard entries.

### Planned changes

1. **Shared catalog metadata (`src/ui/operator-catalog.ts`)**
   - Move the program default parameter map from `operator-inspector.tsx` into the shared catalog as exported metadata.
   - Export `programOperationUsesJsonParameters`, `tableCommandUsesJsonParameters`, `operatorUsesJsonParameters`, and `tableCommandEditorMode` so the rail and actual editor routing/visibility share the same decisions.
   - Add `usesJsonParameters` to every `operatorCatalog` item from `operatorUsesJsonParameters(operation)`.
2. **Editors use shared metadata**
   - `src/ui/operator-inspector.tsx` imports the shared defaults and uses `programOperationUsesJsonParameters` for its `Parameters (JSON)` visibility (plus saved-node params as before).
   - `src/ui/inspector.tsx` uses the shared table-command mode to route table commands and wraps `TableCommandEditor`'s JSON textarea in `tableCommandUsesJsonParameters`.
3. **Rail presentation (`src/ui/operator-icons.tsx`, `src/ui/style.css`)**
   - `OperatorToolbar` reads `item.usesJsonParameters`; JSON buttons get class `operator-button-json`, a darker background with distinct hover, while retaining `aria-label="Add …"` and icon markup.
   - Add hover/AT explanation `Uses JSON parameters` via `title` and `aria-description` without replacing the accessible action name.
   - Keep disabled opacity, focus outline, grid size, rail scrolling, grouping and button routing unchanged.
4. **Tests and evidence**
   - Add a catalog unit test verifying the classification for all 42 entries and the program/table helper decisions, including all examples.
   - Add browser coverage in the rail spec verifying the darker background versus standard buttons, title/aria-description, unchanged accessible names, program JSON (`constant`) and table JSON (`table.select` / `table.range`), typed controls (`add`, `table.calculate-column`, `table.filter`, `table.generate-column`, `table.join`), Apply/Cancel persistence, disabled semantics, and an input-selection handoff (for example `table.add-row` after a non-source revision).
   - Run affected existing suites: `operator-inspector-0a.spec.ts`, `workspace-shell-06.spec.ts`, `table-transforms.spec.ts`, `generated-column-0e.spec.ts`, `calculated-column-12.spec.ts`, formula/rail-related suites, and unit tests.
   - Record exact commands/results, browser/replay evidence, performance notes and limitations here, in `STATUS.md`, and in the tracker.

## Implementation log

- **`src/ui/operator-catalog.ts`**
  - Moved program default parameters into shared `programParameterDefaults`.
  - Added `programOperationUsesJsonParameters`, `tableCommandEditorMode`, `tableCommandUsesJsonParameters`, and `operatorUsesJsonParameters`.
  - Added `usesJsonParameters` to every rail catalog item, computed once from the new-draft authoring surface.
  - Classification result: 17 JSON entries (`source`, `constant`, `table.column`, `publish`, `allocate`, `group.sum`, `allocate.table`, `group.sum.table`, `lookup`, `table.lookup`, `consume`, `table.range`, `table.select`, `table.add-column`, `table.rename-column`, `table.remove-column`, `table.change-type`) and 25 standard entries.
  - Mixed editors that combine typed controls (node name, input bindings, output type) with the editable `Parameters (JSON)` field are included in the 17 JSON entries. Calculated column, Generate column, Filter, Group by, transforms, arithmetic, comparisons, conditional select, `generator.draw`, `table.source`, `table.view`, and `table.edit-cells` are standard.

- **`src/ui/operator-inspector.tsx`**
  - Imports the shared `programParameterDefaults` and uses `programOperationUsesJsonParameters(props.operation)` for the `Parameters (JSON)` field visibility (while retaining saved-node parameter fallback). Removed the local duplicate settings map.

- **`src/ui/inspector.tsx`**
  - Uses shared `tableCommandEditorMode` to route Filter and Add/Remove row table commands, keeping `TableCommandEditor` as the JSON editor fallback for the remaining table commands.
  - Preserved all existing Apply/Cancel and JSON parsing behavior.

- **`src/ui/operator-icons.tsx`**
  - `OperatorToolbar` reads `item.usesJsonParameters` and sets `operator-button-json`, a descriptive `title` (`<label> · Uses JSON parameters`), and `aria-description="Uses JSON parameters"` while keeping the existing `aria-label="Add …"`, icon markup, disabled state, and click routing.

- **`src/ui/style.css`**
  - Added darker `.operator-button-json` background (`#d6e4f2`) and a darker hover (`#c6d8ec`) while retaining existing standard backgrounds, focus outlines, and disabled opacity.

- **Tests**
  - Added `tests/unit/operator-catalog.test.mjs` (2 tests) asserting all 42 rail classifications, helper behavior, and the starting examples.
  - Added `tests/browser/operator-rail-json-0b.spec.ts` (4 Chromium journeys) covering the rail metadata for all entries, darker colors and unchanged dimensions/names, program JSON validation/apply, table JSON Cancel/Apply, standard styling for typed examples including Calculated column and Filter, and the input-selection handoff for Add row after a Group by revision.

## Verification

Environment: Node `v26.7.0`, Yarn `1.22.22`, local Chrome `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`.

### Exact commands and observed results

```sh
yarn typecheck
```

Observed: `tsc --noEmit` completed successfully (`Done in 2.10s`).

```sh
yarn build
```

Observed: Vite production build succeeded (`✓ built in 173ms`), with the existing lazy `assets/formula-text-mode-DgaXbRmI.js` entry preserved. Bundle sizing (`yarn measure:bundle`) was intentionally skipped per the task instruction.

```sh
yarn test
```

Observed: `tests 279`, `pass 279`, `fail 0`, `duration_ms 1669.452`.

```sh
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  yarn test:browser --config /private/tmp/attainmesh-270101-0b-final.config.mjs --workers=1 \
  tests/browser/operator-rail-json-0b.spec.ts \
  tests/browser/operator-inspector-0a.spec.ts \
  tests/browser/inspector-headers-0b.spec.ts \
  tests/browser/workspace-shell-06.spec.ts \
  tests/browser/table-transforms.spec.ts \
  tests/browser/formula-editor-unified-07.spec.ts \
  tests/browser/formula-text-undo-0b.spec.ts \
  tests/browser/calculated-column-12.spec.ts \
  tests/browser/generated-column-0e.spec.ts \
  tests/browser/world-formula-03.spec.ts \
  tests/browser/formula-canvas-03.spec.ts \
  tests/browser/expression-preview-03.spec.ts \
  tests/browser/formula-preview-16.spec.ts \
  tests/browser/active-draw-03.spec.ts \
  tests/browser/formula-keyboard-07.spec.ts \
  tests/browser/formula-guidance-07.spec.ts \
  tests/browser/formula-editor-07.spec.ts \
  tests/browser/generators-07.spec.ts \
  tests/browser/variables-0e.spec.ts \
  tests/browser/simulation-07.spec.ts \
  tests/browser/concat-0e.spec.ts \
  tests/browser/group-by-06.spec.ts \
  tests/browser/add-columns-06.spec.ts \
  tests/browser/fixed-broadcast-16.spec.ts
```

Observed: `92 passed (1.8m)`.

```sh
git diff --check
```

Observed: no output, exit status `0`.

The browser config uses `http://127.0.0.1:4188` because an existing process occupies the default `4180` port.

## Browser and replay evidence

- **New rail coverage** — `operator-rail-json-0b.spec.ts` passed all 4 journeys:
  - Every one of the 42 rail buttons has the expected `operator-button-json` class, `title`, and `aria-description`; the JSON background is measurably darker than the standard background, hover changes it, dimensions match, and the accessible action name remains `Add …`.
  - Program JSON edits (`Add constant`) still show `Parameters (JSON)`, report failed finite-value validation, and Apply saves the node.
  - Table JSON edits (`Add select columns`) still show the JSON textarea; Cancel discards the pending command, and reopening + Apply commits the selected column revision.
  - Typed examples (`Add multiply`, `Add filter`, `Add calculated column`, `Add generate column`, `Add join tables`) keep the standard background and expose no JSON field in their new-draft flows.
  - `Add add row` after a grouped revision shows the pending input-selection header with disabled Apply, then the typed Row editor after revision selection, with standard styling.
- **Existing rail/Inspector coverage** — `operator-inspector-0a.spec.ts` (3), `inspector-headers-0b.spec.ts` (3), `workspace-shell-06.spec.ts` (4), `table-transforms.spec.ts` (5), and `formula-editor-unified-07.spec.ts` (9) all passed.
- **Captured replay and generated execution** — all passed inside the 92-test run: `world-formula-03.spec.ts` (3), `formula-preview-16.spec.ts` (2), `active-draw-03.spec.ts` (4), `expression-preview-03.spec.ts` (6), `generated-column-0e.spec.ts` (3), `concat-0e.spec.ts` (5), `simulation-07.spec.ts` (3), and `fixed-broadcast-16.spec.ts` (1).
- **Formula Text/Undo locality** — `formula-text-undo-0b.spec.ts` (4), `formula-keyboard-07.spec.ts` (3), and `calculated-column-12.spec.ts` (5) all passed.

## Performance evidence

- Classification is computed once when `operator-catalog.ts` builds its catalog; `OperatorToolbar` only reads the cached `item.usesJsonParameters` boolean per render. `operatorDetails` continues to use the existing `operatorsByName` `Map`. No per-row scan or new lookup structure is introduced.
- Smoke run: `PREVIEW_BENCH_CASE=P-primary yarn exec -- node --experimental-strip-types scripts/benchmark-formula-preview-stage3.mjs`
  - Observed: Node `v26.7.0`, 10,000 rows, 1,000 worlds, `coldMs 17.5219`, `warmMs.median 0.6856`, `pageDrawBytes 900`, `fullDrawBytes 90000`.
  - This is a preview-path sanity run, not a comparative measurement of toolbar styling; no 100× speed or memory claim is made for Prompt 04.

## Remaining limitations

- `yarn measure:bundle` and bundle-size comparison were skipped as requested.
- The darker styling was verified in Chromium with computed colors, hover, focus, and disabled/standard comparisons; no physical device or screen-reader session was run.
- Classification follows the rail's new-draft flow as required. Saved program nodes can still expose `Parameters (JSON)` conditionally when saved params exist; that behavior uses the same `OperatorInspector` JSON field and is unchanged.
- Immediate assignments, preview controls, generator parameter editing in the Inspector, read-only views, and grid-local cell editing remain on their existing workflows.
- All changes are uncommitted in the working tree.

## Independent review

The inventory above matches the 42 actual creation routes, including the six table-command JSON routes and the 11 program JSON routes. The darker background stays specific to those 17 entries. The widget keeps each existing action name, icon, dimensions, and route, including through input selection. The tooltip and accessible description explain the difference. Function examples, parameter help, reference lists, and formula Text and Undo remain available in their existing editors.

The incoming split between program defaults and field visibility introduced a compatibility regression. An existing program node using table-command defaults could lose its JSON field if it had no nonempty saved parameters. The review restored a single defaults lookup for the program Inspector. It supplies older table-command defaults as well as the empty JSON object for Publish. The rail still consults the table creation route first, so new Add row and Calculated column entries keep their typed editors and standard background. The original plan also described a new guard on the TableCommandEditor textarea that the implementation did not add. The shared table editor mode selects typed Filter and row editors, and the existing JSON fallback preserves legacy command shapes such as removal by multiple row IDs.

The keyboard outline now uses a darker color across the rail. Browser assertions check actual keyboard focus and the contrast of the outline against the button, and check icon contrast on the JSON background and its darker hover state. The registry journey now verifies the editable field at each opened destination. The rail tests also cover JSON after an input-selection handoff, a disabled action on grouped data, fixed button dimensions, accessible descriptions, and the program and table save and cancel paths. The catalog tests pin the audited membership and exercise the legacy-default distinction. No test hooks, fixture paths, or test dependencies appear in the production diff. User-facing text uses the editor's existing JSON terminology.

### Comparative preview evidence

The incoming smoke run reported a full-draw to page-draw size comparison. It did not claim a 100× elapsed or total-memory result. The independent review ran the P-primary fixture on Node v26.7.0 with 10,000 rows, 1,000 worlds, 100 rows per page and eight warm requests per process. Five fresh processes per build ran in rotating order. Every serialized cold and warm page reply matched the frozen oracle.

| Build | Warm request median across process medians | Draw backing for serving a page |
| --- | ---: | ---: |
| Frozen `aef1523` | 8.2035 ms (7.8115–8.6589) | 90,000 B full draw |
| Prompt 03 `00eeddf` | 0.2404 ms (0.2365–0.2737) | 900 B page draw |
| Reviewed Prompt 04 | 0.3040 ms (0.2786–0.3194) | 900 B page draw |

Against the frozen baseline the reviewed tree had 27.0× faster warm requests and used 100× less page draw backing. Prompt 03 already had the same backing. Although the absolute timings differed, the benchmark imports the same worker preview code in both builds and never loads the toolbar. It provides no basis for attributing a speed change to the styling or claiming a 100× reduction in total browser memory. See the [historical performance review](../261230_16-memory_perf/current-performance-review.md).

```zsh
benchmark_dir=$(mktemp -d)
mkdir "$benchmark_dir/frozen" "$benchmark_dir/parent"
git archive aef1523 src | tar -x -C "$benchmark_dir/frozen"
git archive 00eeddf src | tar -x -C "$benchmark_dir/parent"
PREVIEW_BENCH_ROOT="$benchmark_dir/frozen" PREVIEW_BENCH_ORACLE_OUT="$benchmark_dir/p.json" \
  node --experimental-strip-types scripts/benchmark-formula-preview-stage3.mjs
for sample in 1 2 3 4 5; do
  case $((sample % 3)) in
    1) order=(frozen parent current) ;;
    2) order=(parent current frozen) ;;
    0) order=(current frozen parent) ;;
  esac
  for variant in "${order[@]}"; do
    if [ "$variant" = current ]; then
      PREVIEW_BENCH_ORACLE_IN="$benchmark_dir/p.json" \
        node --experimental-strip-types scripts/benchmark-formula-preview-stage3.mjs
    else
      PREVIEW_BENCH_ROOT="$benchmark_dir/$variant" PREVIEW_BENCH_ORACLE_IN="$benchmark_dir/p.json" \
        node --experimental-strip-types scripts/benchmark-formula-preview-stage3.mjs
    fi
  done
done
```

### Review checks

```sh
yarn typecheck
yarn build
yarn exec -- node --experimental-strip-types --test tests/unit/operator-catalog.test.mjs
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  yarn test:browser --config /private/tmp/attainmesh-270101-0b-final.config.mjs \
  --output /private/tmp/attain-0b-04-review --workers=2 \
  'operator-rail-json-0b|operator-inspector-0a|workspace-shell-06|table-transforms' \
  --grep-invert 'import dialog traps|expanded results stay|a new sort|join and resize keep'
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  yarn test:browser --config /private/tmp/attainmesh-270101-0b-final.config.mjs \
  --output /private/tmp/attain-0b-04-review-registry --workers=1 \
  tests/browser/operator-inspector-0a.spec.ts --grep 'covers the registry'
git diff --check
```

Typecheck, build and the two focused unit cases passed. Eleven Chromium cases passed in the suite run. The expanded registry test initially used a label locator that missed a populated textarea. It passed when rerun with the textbox's accessible name and explicit input selection where required. All 12 cases passed across the suite run and rerun, including the registry journey's captured replay. The review checked legacy defaults at the unit level. This workspace does not currently expose project import to open a saved legacy fixture through the browser. Bundle sizing and screen-reader checks were outside this run.

## Program Inspector marker

The rail now marks the 25 operators that open the Program Inspector with a short bar at the leading edge. Add shows the bar, Constant shows both the bar and the darker JSON background, Select columns shows the darker background, and Filter shows neither cue. The tooltip and accessible description state the applicable destination and JSON availability. The route used to create a draft also supplies the Program Inspector classification. This includes program operators with table-prefixed names such as Table source, Table view and Table lookup.

The catalog tests verify the 25 Program Inspector entries and the 11 that also expose JSON. The browser checks compare both cues at desktop and narrow widths, exercise the registry's actual Inspector destinations, and verify that Add exposes **Program kind** after choosing **New program**.

```sh
yarn typecheck
yarn build
yarn exec -- node --experimental-strip-types --test tests/unit/operator-catalog.test.mjs
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  yarn test:browser --config /private/tmp/attainmesh-270101-0b-final.config.mjs \
  --output /private/tmp/attain-0b-program-rail --workers=2 \
  'operator-rail-json-0b|operator-inspector-0a|workspace-shell-06|table-transforms' \
  --grep-invert 'import dialog traps|expanded results stay|a new sort|join and resize keep'
git diff --check
```

Typecheck, build, three catalog tests, and all 12 selected Chromium cases passed.
