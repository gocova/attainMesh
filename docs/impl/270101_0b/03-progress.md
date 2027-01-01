# Prompt 03 progress · Align editable Inspector headers

[Prompt](03-inspector-headers.md) · [Prompt set](README.md) · [Stage ledger](STATUS.md)

## Status

Prompt 03 is implemented and verified in the working tree against Prompt 02 commit `fc7cfce`. Prompt 04 has not been started and no commit has been made.

## Plan (saved before changes)

### Scope and constraints

- Apply the shared sticky **Cancel | Title | Apply** header contract from the [Operator editor addendum](../261227_0A/OPERATOR-EDITOR-ADDENDUM.md#inspector-authoring-requirement) to every editable Inspector draft while preserving each editor's form name, title, validation focus, pending/saved state, submit path, and discard path.
- Start from commit `fc7cfce` (Prompt 02). CodeGraph status before source reads: 185 files, 3,940 nodes, 20,857 edges, up to date. Re-read source for behavior claims.
- Use Yarn: `yarn typecheck`, affected `yarn test` files, `yarn build`, affected `yarn test:browser` suites, and `git diff --check`.
- **Skip bundle sizing** per the task instruction.
- Preserve unrelated work. Do not add test-only properties/hooks to production code. Do not delete files. Do not commit. Do not start Prompt 04.
- Generator parameter editing remains in the Inspector through `GeneratorEditor` and `GenerateColumnInspector`; this is the existing and recommended authoring location and is not moved into the formula canvas.
- Use existing indexes/maps and avoid introducing per-row rescans; keep the existing preview-row index and formula layout caches.

### Inspector inventory before changes

| Draft / branch | Current Apply path | Current Cancel/discard path | Current header |
| --- | --- | --- | --- |
| Add row / Remove row (`RowCommandEditor`, `inspector.tsx`) | `OperatorInspectorHeader` apply button validates/saves row command, sets status message | `props.cancel` | Shared `OperatorInspectorHeader` already |
| Generic table JSON commands (`TableCommandEditor`, `inspector.tsx`) | Header apply parses JSON, checks command kind, saves, sets status/error | `props.cancel` | Shared `OperatorInspectorHeader` already |
| Pending table input picker (before input is chosen, `inspector.tsx`) | Header Apply disabled; input revision select changes pending operator input | `picker().cancel` | Shared `OperatorInspectorHeader` already |
| Filter (`FilterInspector`) | Header `Apply filter` submits form; disabled until preview command valid; saves or shows error | Cancel restores local fields (or calls supplied cancel) and finishes handoff | Shared `OperatorInspectorHeader` already |
| Group by (`GroupInspector`) | Header `Apply grouping`; disabled while preview invalid; saves or shows message | `props.cancel` | Shared `OperatorInspectorHeader` already |
| Graph operator (`OperatorInspector`) | Header `Apply operator`; disabled until name and all bindings are present; validates JSON, name, bindings then saves | `props.cancel` | Shared `OperatorInspectorHeader` already |
| Pending operator before input chosen (`operatorSettings`, `OperatorInspector`) | Same OperatorInspector header; Apply stays disabled until input bindings are selected | `props.cancel` / `cancelOperator` | Shared `OperatorInspectorHeader` already |
| Table transforms (`SortEditor`, `TransformEditor` for resize/join, `ConcatInspector`) | Header `Apply` (or `Apply grouping` for Group by); submit validates and saves; join also has secondary `Apply as branch` | `close()` returns to saved view or calls cancel | Shared `OperatorInspectorHeader` already |
| Saved table-transform view (`TableTransformInspector` fallback) | `Edit settings` opens the editor | Not an editable draft | No header while read-only |
| Calculated column (`CalculatedColumnInspector`) | Final bottom `.prompt-actions` submit button calls local `apply()`; validates incomplete slots, prepared expression, column name, then `settings.save` | Bottom Cancel calls `props.cancel`; Escape also clears selection or cancels | **Missing** shared header; old heading + bottom action row |
| Generate column (`GenerateColumnInspector`) | Final bottom `.prompt-actions` submit calls `settings.save`; validates pending source bindings, sets message on failure | Bottom Cancel calls `settings.cancel`; secondary `Generate new draw` stays distinct | **Missing** shared header; old heading + bottom action row |
| Standalone Generator asset (`GeneratorEditor`) | `Save generator` button validates distribution/name and calls `props.commit({kind:'save-generator'})`; asset-for-node assignment is already an immediate command | `Reset asset draft` restores label/distribution; selecting an asset for a bound node is immediate | **Missing** shared header; `h2` asset label + bottom action row |
| Generator variable bindings (`VariableBindings` in `GeneratorEditor`) | `Apply variable bindings` saves the local binding draft through `props.commit({kind:'variable-bindings'})` and clears the draft | `Cancel variable changes` clears the local draft | **Missing** shared header; `h3` + conditional action row |
| Generator source override (`SourceEditor` in `GeneratorEditor`) | `Save source override` validates and calls `props.commit({kind:'source-override'})`; `Inherit all` resets draft fields; `Reset source draft` restores saved fields | `Reset source draft` restores saved fields; preview source select itself is an immediate control | **Missing** shared header; no heading |
| Generator preview source / asset assignment | Immediate assignments (`assign-generator`, preview source selection) and preview controls | Not drafts; stays in current workflow | No draft header by design |
| Read-only Inspector branches (`pendingCellBatch` instruction, `node` fallback view, pending cell batch) | None | None; leave current workflow | No draft header by design |

### Planned changes

1. **Calculated column**
   - Import and render `OperatorInspectorHeader` as the first child of the existing `form` with title `Calculated column`, Cancel wired to `props.cancel`, and `submit` wired to the existing form submit / `apply()` validation with `disabled={!canApply()}`.
   - Remove the old top heading and bottom `.prompt-actions` row; keep the same form `aria-label="Calculated column settings"`, name/error focus, incomplete-slot handling, and `Mod+E`/Text local actions.

2. **Generate column**
   - Add `OperatorInspectorHeader` with title `Generate column`, Cancel to `settings.cancel`, and submit Apply through the existing form `onSubmit` handler.
   - Remove the old bottom Cancel/Apply row; keep `Generate new draw`, draw status, input/name/distribution fields, validation message, and preview in place.

3. **Standalone Generator settings**
   - Give the asset draft, the variable-binding draft, and the source-override draft each a shared header that clearly identifies that draft, while preserving independent commit boundaries.
   - Asset draft: header title = asset label; Apply = `save-generator` with existing validation/disabled state (`applyLabel` preserves `Save generator`); Cancel = reset asset draft. Keep immediate asset-assignment select and preview controls.
   - Variable-binding draft: header title identifies project variable bindings; Apply saves only the binding draft via `variable-bindings` (`applyLabel` preserves `Apply variable bindings`), disabled until a binding draft exists; Cancel discards only that binding draft.
   - Source-override draft: header title identifies the active source override scope; Apply saves only that override via `source-override` (`applyLabel` preserves `Save source override`), disabled while resolution is invalid; Cancel restores the saved source fields. Keep `Inherit all` as a distinct secondary draft edit.
   - Ensure applying or canceling one draft does not apply/discard another draft or immediate assignment.

4. **Shared header CSS and accessibility**
   - Ensure `.transform-header` remains sticky and behaves across the Inspector's editable views, including narrow and stacked layouts and long titles/diagnostics, without overlap.
   - Keep the three-part focus order and existing accessible labels.

5. **Tests and evidence**
   - Add browser coverage for the three-part sticky header in Calculated column, Generate column, Generator asset/variable-binding/source-override drafts, and already-migrated editors (Filter/Group/Operator/Table transform) at desktop and narrow/stacked widths, including keyboard focus order while scrolling.
   - Verify Apply, failed validation, Cancel, reopening, independent generator draft boundaries, formula Text/Undo locality, and generated-column redraw/branch behavior.
   - Update affected existing specs where old bottom action rows or reset buttons moved into the shared header.
   - Record exact commands/results, browser/replay evidence, performance notes, and limitations in this file, `STATUS.md`, and `docs/implementation-tracker.md`.

## Implementation log

- **`src/ui/calculated-column-inspector.tsx`**
  - Added the shared `OperatorInspectorHeader` at the top of the Calculated column form with title `Calculated column`, Cancel wired to `props.cancel`, and a submit Apply button disabled by the existing `canApply()` rule.
  - Removed the old heading and bottom Cancel/Apply `.prompt-actions` row. The form keeps `aria-label="Calculated column settings"`, name validation focus, incomplete-slot handoff, Text-mode local actions/Undo, and saved-form reopening behavior.

- **`src/ui/generated-column-inspector.tsx`**
  - Added the shared `OperatorInspectorHeader` with title `Generate column`, Cancel wired to `settings.cancel`, and submit Apply through the existing form validation/save path.
  - Removed the old heading and bottom Cancel/Apply row. Kept the secondary `Generate new draw` button, draw status, inputs, validation message, preview, and existing form `aria-label="Generate column settings"`.

- **`src/ui/generator-editor.tsx`**
  - Added a shared header for the asset draft (title = asset label; Apply = `save-generator`, accessible label `Save generator`; Cancel = reset asset draft), replacing the old `Save generator` / `Reset asset draft` row.
  - Added a shared header for the variable-binding draft (title `Project variable bindings`; Apply = `variable-bindings`, accessible label `Apply variable bindings`, disabled until a local draft exists; Cancel discards only that draft).
  - Added a shared header for each source-override draft (title `Source override · <source label>`; Apply = `source-override`, accessible label `Save source override`; Cancel restores the saved override fields). Kept `Inherit all` as a separate draft edit.
  - Replaced computed-initial signals with plain local signals for the asset label/distribution and source-override fields. In Solid 2, `createSignal(() => props...)` is a reactive computed, so a commit from another draft could reset an independent draft; plain signals preserve each draft across unrelated commits. Immediate asset assignment and Preview source controls remain immediate.

- **`src/ui/style.css`**
  - Added `.generator-draft` grid spacing for the independent generator draft sections while reusing the existing sticky `.transform-header` styles.

- **`tests/browser/inspector-headers-0b.spec.ts`** (new, 3 Chromium journeys)
  - Verifies the shared three-part header, button order, disabled/enabled Apply, sticky behavior while scrolling, desktop/narrow/stacked layout without title/button overlap, keyboard order, and failed validation in Calculated column and Generate column.
  - Verifies independent asset, variable-binding, and source-override headers and commit boundaries in Generator settings: applying bindings leaves the asset draft, canceling one draft leaves another, and source override cancellation/apply preserve the pending asset draft.
  - Verifies Filter, Group by, program operator, and table-transform headers remain sticky with their original labels and Cancel/Apply paths.

- **`tests/browser/generators-07.spec.ts`**
  - Updated the two old `Reset asset draft` button clicks to use the asset header Cancel button.

## Verification

Environment: Node `v26.7.0`, Yarn `1.22.22`, local Chrome `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`.

### Exact commands and observed results

```sh
yarn typecheck
```

Observed: `tsc --noEmit` completed successfully (`Done in 2.51s`).

```sh
yarn build
```

Observed: Vite production build succeeded (`✓ built in 244ms`), emitting the lazy `assets/formula-text-mode-DgaXbRmI.js` chunk. Bundle sizing (`yarn measure:bundle`) was intentionally skipped per the task instruction.

```sh
yarn test
```

Observed: `tests 277`, `pass 277`, `fail 0`, `duration_ms 2246.362`.

```sh
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  yarn test:browser --config /private/tmp/attainmesh-270101-0b-final.config.mjs --workers=1 \
  tests/browser/inspector-headers-0b.spec.ts \
  tests/browser/calculated-column-12.spec.ts \
  tests/browser/formula-editor-unified-07.spec.ts \
  tests/browser/generators-07.spec.ts \
  tests/browser/world-formula-03.spec.ts \
  tests/browser/operator-inspector-0a.spec.ts \
  tests/browser/group-by-06.spec.ts \
  tests/browser/table-transforms.spec.ts \
  tests/browser/workspace-shell-06.spec.ts \
  tests/browser/generated-column-0e.spec.ts \
  tests/browser/variables-0e.spec.ts \
  tests/browser/simulation-07.spec.ts \
  tests/browser/concat-0e.spec.ts
```

Observed: `50 passed (1.1m)`.

```sh
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  yarn test:browser --config /private/tmp/attainmesh-270101-0b-final.config.mjs --workers=1 \
  tests/browser/formula-text-undo-0b.spec.ts \
  tests/browser/formula-keyboard-07.spec.ts \
  tests/browser/formula-guidance-07.spec.ts \
  tests/browser/formula-canvas-03.spec.ts \
  tests/browser/formula-editor-07.spec.ts \
  tests/browser/expression-preview-03.spec.ts \
  tests/browser/formula-preview-16.spec.ts \
  tests/browser/active-draw-03.spec.ts \
  tests/browser/add-columns-06.spec.ts \
  tests/browser/fixed-broadcast-16.spec.ts
```

Observed: `38 passed (48.3s)`.

```sh
git diff --check
```

Observed: no output, exit status `0`.

The browser config uses `http://127.0.0.1:4188` because an existing process occupies the default `4180` port.

## Browser and replay evidence

- **Header inventory coverage** — `inspector-headers-0b.spec.ts` passed all 3 journeys. It checked calculated-column and generate-column headers at 1280×620 and 800×620, including scroll-sticky position, non-overlapping Cancel/title/Apply boxes, keyboard order, failed Generate column validation (`nonempty`), and Cancel closing. It also checked the Filter, Group by, Multiply operator, and Sort rows headers remain sticky with their original submit/cancel paths.
- **Generator draft boundaries** — The new Generator settings journey passed: asset and binding headers were simultaneously available; applying bindings preserved the pending asset name; binding Cancel restored the saved binding while preserving the asset draft; source override Cancel restored its fields while preserving the pending asset draft; source override Apply reported `Source override saved.`
- **Affected regression and replay suites** — all 88 Chromium tests across the two commands above passed. This includes:
  - `calculated-column-12.spec.ts` (saved calc expression and Text/Structured conversion flows),
  - `formula-editor-unified-07.spec.ts` and `formula-text-undo-0b.spec.ts` (formula Text actions, local history, selection and final Apply/Cancel),
  - `generators-07.spec.ts` and `variables-0e.spec.ts` (standalone generator assets, bindings, saved results),
  - `generated-column-0e.spec.ts`, `formula-canvas-03.spec.ts`, `world-formula-03.spec.ts`, `formula-preview-16.spec.ts`, `active-draw-03.spec.ts` and `fixed-broadcast-16.spec.ts` (Generate column save/reopen, redraw, generated replay and formula-aware replay),
  - `table-transforms.spec.ts`, `group-by-06.spec.ts`, `operator-inspector-0a.spec.ts`, `concat-0e.spec.ts`, `workspace-shell-06.spec.ts` and `simulation-07.spec.ts`.
- **Lazy CodeMirror** — the manifest still reports `src/ui/formula-text-mode.tsx` as `isDynamicEntry: true` (`assets/formula-text-mode-DgaXbRmI.js`), dynamically imported by the Inspector, not statically from the entry.
- **Local formula actions** — `formula-text-undo-0b.spec.ts` and `formula-keyboard-07.spec.ts` passed, including local text Undo/Redo, Discard text changes, repeated-reference selection, completion, lazy-load failure recovery, and final Inspector Apply.

## Performance evidence

- The shared header is a single small component reused across drafts. `GeneratorEditor` now holds asset and source-override drafts in plain signals instead of Solid computed signals, so committing an unrelated draft does not re-evaluate or reset them. No per-row loop or new list scan was added; existing preview-row lookup and formula layout caches remain untouched.
- Smoke run: `PREVIEW_BENCH_CASE=P-primary yarn exec -- node --experimental-strip-types scripts/benchmark-formula-preview-stage3.mjs`
  - Observed: Node `v26.7.0`, 10,000 rows, 1,000 worlds, `coldMs 16.2917`, `warmMs.median 0.5731`, `pageDrawBytes 900`, `fullDrawBytes 90000`.
  - This is a sanity run of the existing preview path, not a comparative Header speed benchmark. No 100× speed or total-memory claim is made for Prompt 03.

## Remaining limitations

- `yarn measure:bundle` and bundle-size comparison were skipped as requested.
- Narrow/stacked layout was verified in Chromium viewport emulation (1280×620 and 800×620); no physical device, Safari, or screen-reader session was run.
- When a bound Generator has project variables, the asset header and variable-binding header are both present as separate independent drafts; the source-override header replaces the asset header while a preview source is active, while the pending asset draft is preserved and restored when returning to Asset defaults.
- Immediate generator actions (`Asset for …`, `Preview source`, `Generate new draw`) remain immediate controls without Apply, as specified.
- Generator parameter editing remains in the Inspector through `GeneratorEditor` and `GenerateColumnInspector`; Prompt 04 (JSON operator rail styling) remains pending.

## Completion checklist

- [x] Inventory recorded and plan saved before source changes; CodeGraph used for discovery.
- [x] Shared Cancel | Title | Apply header applied to Calculated column, Generate column, and all editable Generator settings drafts.
- [x] Independent generator drafts preserve separate commit/cancel boundaries, including plain-signal isolation from unrelated commits.
- [x] Existing shared headers and alternate entry points preserved; JSON parameter editing and immediate assignment/preview workflows retained.
- [x] Typecheck, unit tests, build, affected Chromium suites (including replay), and diff checks passed; bundle sizing skipped and limitations recorded.

## Independent review

The existing Inspector routes and shared submit paths match the inventory above. Calculated column and Generate column each have one final Apply and Cancel. Generator settings keeps the asset, bindings, and selected source override as separate drafts. The plain local signals are a useful correction for independent drafts. Review confirmed an unsaved asset name survives a binding or override save, an unsaved source override survives a binding save, and a pending binding survives source Cancel, source Apply, and asset Apply. Formula Text, Undo, operation examples, conversion guidance, and preview remain in the formula editor.

The review corrected four gaps in the migration.

- Restored the Calculated column icon in the shared title and reused the matching icon for Generate column.
- Generate column now focuses the missing output-name field, associates the message with that field, and focuses a nearby alert for other Apply failures. Moving Apply to the header no longer leaves the user searching below the form for validation feedback.
- Generator settings now gives each draft a named section and keeps save feedback with the draft that produced it. Canceling or editing a different draft leaves that feedback alone. After an asset save, the name field displays the trimmed label that was saved.
- Standalone Generator settings now uses the same stacked-height limit as the other editable Inspectors, with its own scroll area. The browser test verifies that a long title and its Apply button remain reachable while scrolling. The [shared header contract](../261227_0A/OPERATOR-EDITOR-ADDENDUM.md#inspector-authoring-requirement) records these behaviors.

The production diff contains no test hooks, test dependencies, or fixture-specific branches. New copy uses the names of user controls and drafts. The assertions exercise focused validation, separate feedback and persistence, reachable sticky actions, and saved output. The unchanged-editor check verifies the original Cancel controls. Existing authoring cases cover successful submission, so that check does not claim to submit those forms itself.

### Comparative preview evidence

Ran P-primary on Node v26.7.0 with 10,000 rows, 1,000 worlds, a 100-row page and eight warm requests per process. Five fresh processes per build ran in repeated frozen baseline, Prompt 02 parent, and reviewed-tree order. Every parent and reviewed process matched the frozen serialized cold and warm page replies.

| Build | Warm request median across process medians | Draw backing for serving a page |
| --- | ---: | ---: |
| Frozen `aef1523` | 9.3936 ms (8.5842–13.5342) | 90,000 B full draw |
| Prompt 02 `fc7cfce` | 0.2520 ms (0.2493–0.2890) | 900 B page draw |
| Reviewed Prompt 03 | 0.3204 ms (0.3153–0.3234) | 900 B page draw |

Against the frozen baseline the reviewed tree was 29.3× faster for warm requests and used 100× less page draw backing. Prompt 02 already had the same backing. The Node harness does not exercise the Inspector, and the measured worker source is identical in Prompt 02 and Prompt 03. The wall-clock samples differ, so the comparison cannot establish a header speed gain or regression. It also does not establish a 100× elapsed gain or a reduction in total browser memory. See the [historical performance review](../261230_16-memory_perf/current-performance-review.md).

```sh
benchmark_dir=$(mktemp -d)
mkdir "$benchmark_dir/frozen" "$benchmark_dir/parent"
git archive aef1523 src | tar -x -C "$benchmark_dir/frozen"
git archive fc7cfce src | tar -x -C "$benchmark_dir/parent"
for sample in 1 2 3 4 5; do
  PREVIEW_BENCH_ROOT="$benchmark_dir/frozen" PREVIEW_BENCH_ORACLE_OUT="$benchmark_dir/p.json" \
    node --experimental-strip-types scripts/benchmark-formula-preview-stage3.mjs
  PREVIEW_BENCH_ROOT="$benchmark_dir/parent" PREVIEW_BENCH_ORACLE_IN="$benchmark_dir/p.json" \
    node --experimental-strip-types scripts/benchmark-formula-preview-stage3.mjs
  PREVIEW_BENCH_ORACLE_IN="$benchmark_dir/p.json" \
    node --experimental-strip-types scripts/benchmark-formula-preview-stage3.mjs
done
```

### Review checks

```sh
yarn typecheck
yarn build
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  yarn test:browser --config /private/tmp/attainmesh-270101-0b-final.config.mjs \
  --output /private/tmp/attain-0b-03-review --workers=2 \
  'inspector-headers-0b|calculated-column-12|formula-text-undo-0b|generators-07|generated-column-0e|world-formula-03|active-draw-03|operator-inspector-0a|group-by-06|table-transforms' \
  --grep-invert 'browser benchmark|empty generated table|redrawing keeps the virtualized|materialized columns do not expose'
git diff --check
```

Typecheck, production build and all 31 selected Chromium cases passed. The review used browser integration tests for the changed header and draft interactions. No model or worker implementation changed. The production manifest still lists CodeMirror as a dynamic-only import. Viewport and touch coverage used Chromium emulation. Bundle sizing, physical-device, Safari and assistive-technology checks remain outside this run.
