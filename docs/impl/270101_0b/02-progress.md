# Prompt 02 progress · Simplify Text and Undo

[Prompt](02-text-and-undo.md) · [Prompt set](README.md) · [Stage ledger](STATUS.md)

## Status

Prompt 02 is implemented and verified in the working tree against Prompt 01 commit `f113584`. Changes are uncommitted. Prompt 03 has not been started.

## Plan (saved before changes)

### Scope and constraints

- Implement the Text and Undo interaction in `src/ui/calculated-column-inspector.tsx` and the lazy CodeMirror bridge `src/ui/formula-text-mode.tsx`, starting from Prompt 01 commit `f113584`.
- Keep the existing lazy CodeMirror session, local-vs-draft history distinction, saved-column boundary, final Inspector Apply/Cancel behavior, and formula payload contract.
- Use CodeGraph for symbol discovery first (`codegraph status`: 185 files, 3,940 nodes, 20,857 edges, up to date). Re-read source for behavior claims.
- Use Yarn: `yarn typecheck`, affected `yarn test` files, `yarn build`, affected `yarn test:browser` suites, and `git diff --check`.
- **Skip bundle sizing** per the task instruction; record that choice.
- Preserve unrelated work. Do not add test-only properties/hooks to production code. Do not delete files. Do not commit. Do not start Prompt 03.
- Generator parameter editing remains in the Inspector through `GeneratorEditor` and `GenerateColumnInspector`; no move into the formula canvas is recommended or made.

### Planned production changes

1. **Single pencil control** (`src/ui/calculated-column-inspector.tsx`, `src/ui/style.css`)
   - Replace the Structured, Text, and Edit formula text toolbar buttons with one focusable pencil button whose accessible name is `Edit formula text`; in Text mode the same position becomes `Done`.
   - Keep `Mod+E` routed through the same enter/validate path. Update help and keyboard hints.
   - Add `Discard text changes` to the Formula actions menu only when the current text differs from the entry text; it restores the entry state and a useful focused selection without adding draft history.
   - Remove the separate Apply text / Cancel text action bar.

2. **Done / Mod+E validation and error focus**
   - Keep one validation/commit path: valid changed text commits to the Inspector draft as one undoable change and returns to guided editing; unchanged text returns without a history entry; invalid text stays editable with diagnostics and does not overwrite the committed tree.
   - Make the diagnostic/error region focusable and move focus there on invalid Done / Mod+E / final Apply while keeping the editor usable.
   - Preserve selection/span handoff (including repeated references), nearest-ancestor selection recovery, focus restoration, and unfinished-input blocking with its existing focus handoff.

3. **One context-aware Undo and matching Redo**
   - Extend `FormulaTextModeHandle` in `src/ui/formula-text-mode.tsx` with local `undo()`, `redo()`, and history-state notifications based on CodeMirror `undoDepth`/`redoDepth`.
   - Keep one visible Undo in a stable toolbar position: in Text it calls local CodeMirror undo and is disabled when local history is empty; in guided editing it calls draft undo and is disabled when the draft stack is empty.
   - Route Formula actions menu Redo and keyboard `Mod+Z` / `Mod+Shift+Z` / `Mod+Y` to the active surface's history only. Text history never crosses into guided history, and guided history never changes the saved column.

4. **Preserve behavior**
   - Keep local caret/selection/paste/completion, lazy-load failure recovery, last-committed preview during local text edits, final Inspector Apply validation-and-save, final Cancel discarding the whole draft, and repeated-reference span mapping unchanged except where the new controls require it.

### Planned tests and verification

- Update `tests/browser/formula-helpers.ts` and affected Text mode journeys to use the pencil / Done / Formula actions > Discard text changes flow (no Structured/Text/Apply text/Cancel text buttons).
- Extend `tests/browser/formula-editor-unified-07.spec.ts` and/or add focused Prompt 02 browser coverage for: pencil and Done by keyboard/pointer/touch, invalid Done/Mod+E diagnostics focus, discard and unchanged exits add no history, local Undo/Redo isolation, whole-session Undo after Done, repeated-reference span handoff, final Apply/Cancel in Text, and incomplete-input handoff.
- Run affected unit files (including `formula-values`, `formula-canvas`, `formula-guidance` if touched), `yarn typecheck`, `yarn build`, affected Chromium suites including captured replay, and `git diff --check`.
- Record exact commands, observed results, browser/replay evidence, performance evidence, and remaining limitations in this progress file and the stage ledger, then update the implementation tracker.

## Implementation log

- **`src/ui/formula-text-mode.tsx`**
  - Imported CodeMirror `undo`, `redo`, `undoDepth`, and `redoDepth`.
  - Added `FormulaTextHistoryState` and `FormulaTextModeHandle.undo()` / `redo()`.
  - Added `onHistoryChange`, notifying only when the two history booleans change (O(1) depth checks instead of scanning history or repeatedly updating Solid state).
  - Kept `Mod+E`, CodeMirror `historyKeymap`, completion, selection, diagnostics and update handling unchanged.

- **`src/ui/calculated-column-inspector.tsx`**
  - Replaced the `Structured`, `Text`, and `Edit formula text` toolbar buttons with one pencil button (`✎`) whose accessible name is `Edit formula text`; in Text mode the same position becomes `Done` with `aria-label="Done"`.
  - Added `Discard text changes` to the Formula actions menu only while `editorMode() === 'text'` and `textDraft() !== textEntry()?.text`. Discard restores the entry text, diagnostics, structured selection, and focus without recording draft history.
  - Removed the separate `Apply text` / `Cancel text` session bar.
  - Kept one visible `Undo` in the toolbar: it calls local CodeMirror `undo()` in Text (disabled while `undoDepth` is zero) and draft `undoDraft()` in guided editing (disabled while the draft stack is empty).
  - Routed overflow `Redo` and `Mod+Z` / `Mod+Shift+Z` / `Mod+Y` keyboard shortcuts to the active surface's history. Text history never calls draft undo/redo, and draft history never touches the saved column.
  - Made `Done`, `Mod+E`, and final Inspector Apply use the same validation/commit path. Invalid text keeps the session and CodeMirror editable, focuses the `Formula diagnostics` alert (or the focused error paragraph fallback), and leaves the last committed tree and preview intact.
  - Valid changed text commits as one draft undo entry; unchanged or discarded sessions add none.
  - Fixed selection restoration after Done/Discard by returning the restored selection explicitly and updating expanded ancestor paths functionally. Repeated references retain their path-based selection.
  - Final Inspector Apply validates open text before checking the column name and saves once; final Cancel keeps discarding the whole Inspector draft.
  - Kept the incomplete-input block (`Complete the unfinished inputs before switching to Text.`) and its `Go to unfinished input` focus handoff.

- **`src/ui/style.css`**
  - Added pencil/Done sizing and active styling, and visible focus outlines for focusable diagnostic and canvas-error regions.

- **Tests**
  - Added `tests/browser/formula-text-undo-0b.spec.ts` (3 Chromium journeys): single pencil/Done and validation, empty local history per session, local Undo/Redo isolation, Discard and unchanged exits adding no history, one draft undo entry per changed Done session, invalid Done/Mod+E diagnostic focus, repeated-reference selection restore, incomplete-input handoff, and touch activation of pencil/Done.
  - Updated `tests/browser/formula-helpers.ts` and affected formula journeys for the pencil/`Done`/`Discard text changes` flow and diagnostic focus on invalid text. Updated affected cases in `formula-editor-unified-07`, `formula-keyboard-07`, `calculated-column-12`, `formula-guidance-07`, and `world-formula-03`.

## Verification

Environment: Node `v26.7.0`, Yarn `1.22.22`, local Chrome `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`.

### Exact commands and observed results

```sh
yarn typecheck
```

Observed: `tsc --noEmit` completed successfully (`Done in 2.50s`).

```sh
yarn build
```

Observed: Vite production build succeeded (`✓ built in 197ms`), emitting the lazy `assets/formula-text-mode-DUXgVBDP.js` chunk. Bundle sizing (`yarn measure:bundle`) was intentionally skipped per the task instruction.

```sh
yarn test
```

Observed: `tests 277`, `pass 277`, `fail 0`, `duration_ms 2509.95825` (includes the existing formula canvas, guidance, values, preview, simulation, worker and replay suites).

```sh
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  yarn test:browser --config /private/tmp/attainmesh-270101-0b-final.config.mjs --workers=1 \
  tests/browser/formula-text-undo-0b.spec.ts \
  tests/browser/formula-editor-unified-07.spec.ts \
  tests/browser/formula-keyboard-07.spec.ts \
  tests/browser/formula-guidance-07.spec.ts \
  tests/browser/formula-canvas-03.spec.ts \
  tests/browser/calculated-column-12.spec.ts \
  tests/browser/expression-preview-03.spec.ts \
  tests/browser/world-formula-03.spec.ts \
  tests/browser/formula-preview-16.spec.ts \
  tests/browser/active-draw-03.spec.ts \
  tests/browser/add-columns-06.spec.ts \
  tests/browser/group-by-06.spec.ts \
  tests/browser/workspace-shell-06.spec.ts \
  tests/browser/operator-inspector-0a.spec.ts \
  tests/browser/formula-editor-07.spec.ts
```

Observed: `63 passed (1.4m)`. The temporary config uses the existing `http://127.0.0.1:4188` preview server because another server occupies the default `4180` port.

```sh
git diff --check
```

Observed: no output, exit status `0`.

Lazy-chunk manifest check:

```sh
node -e "const m=require('./dist/.vite/manifest.json'); for (const [k,v] of Object.entries(m)) { if (k.includes('inspector') || k.includes('formula-text-mode')) console.log(k, JSON.stringify({isEntry:v.isEntry, isDynamicEntry:v.isDynamicEntry, imports:v.imports, dynamicImports:v.dynamicImports, file:v.file})); }"
```

Observed: `src/ui/formula-text-mode.tsx` is `isDynamicEntry: true` (`assets/formula-text-mode-DUXgVBDP.js`), imported through `dynamicImports` from `src/ui/inspector.tsx`; it is absent from the static entry imports.

## Browser and replay evidence

- **New Prompt 02 journeys** — 3 tests in `formula-text-undo-0b.spec.ts` passed: one pencil/Done control and validation, empty local history in new sessions, local Undo/Redo isolation, Discard and unchanged exits adding no draft history, whole-session Undo after Done, invalid Done/Mod+E focusing the diagnostic, repeated-reference selection restoration, incomplete-input focus handoff, and emulated touch activation.
- **Affected formula journeys** — all passed: `formula-editor-unified-07` (9), `formula-keyboard-07` (3), `formula-guidance-07` (6), `formula-canvas-03` (4), `calculated-column-12` (5), `expression-preview-03` (6), `world-formula-03` (3), `formula-preview-16` (2), `active-draw-03` (4), `add-columns-06` (3), `group-by-06` (3), `workspace-shell-06` (4), `operator-inspector-0a` (3), and `formula-editor-07` (5).
- **Captured replay evidence** — `formula-preview-16.spec.ts` passed formula-aware world preview/replay after a global edit and retention of the captured CONVERT rate after the draft global changes. `world-formula-03.spec.ts` passed generated draws and chained/converted money formulas across replayed worlds. `active-draw-03.spec.ts` passed active-draw display and retention. `expression-preview-03.spec.ts` passed active draw, skipped conditional/range branches, folding, and warning isolation.
- **Lazy-load evidence** — `formula-keyboard-07.spec.ts` confirms CodeMirror is not requested before the first Text activation and its chunk is requested afterward; its failure case aborts the lazy chunk and confirms guided editing remains usable. The production manifest check above confirms the chunk is not statically imported by the entry.

## Performance evidence

- Prompt 02 adds no per-row or per-draw scans. The visible Undo/Redo state comes from CodeMirror's O(1) `undoDepth`/`redoDepth` checks and only notifies the Inspector when a boolean changes; the Inspector likewise returns the previous Solid state object when history availability is unchanged, avoiding redundant renders/allocations. Existing structural-path layout indexes, `WeakMap` type/evaluation caches, and indexed preview-row lookup remain in place.
- Smoke run: `PREVIEW_BENCH_CASE=P-primary yarn exec -- node --experimental-strip-types scripts/benchmark-formula-preview-stage3.mjs`
  Observed: Node `v26.7.0`, 10,000 rows, 1,000 worlds, `coldMs 28.6327`, `warmMs.median 0.3808`, `pageDrawBytes 900`, `fullDrawBytes 90000`. This confirms the existing preview path remains intact; it is not a comparative UI-speed benchmark and no 100× speed or total-memory claim is made for Prompt 02.

## Remaining limitations

- `yarn measure:bundle` and bundle-size comparison were skipped as requested; only the successful build and lazy-chunk manifest were checked.
- Touch behavior used Chromium emulation; no physical device, Safari, VoiceOver/NVDA or other assistive-technology session was run.
- Generator parameter editing remains in the Inspector through `GeneratorEditor` and `GenerateColumnInspector`; this prompt does not move it.
- Prompt 03 (shared Inspector headers) and Prompt 04 (JSON operator rail styling) remain pending.

## Completion checklist

- [x] Plan saved before source changes and CodeGraph used for discovery.
- [x] Replace Structured/Text/Edit formula text with one pencil and Done control; keep Mod+E and Discard text changes menu.
- [x] Route local text Undo/Redo and guided draft Undo/Redo to the active surface only; keep one visible Undo.
- [x] Preserve validation, diagnostics focus, selection/span handoff, preview retention, final Apply/Cancel and lazy-load recovery.
- [x] Run typecheck, affected unit tests, build, affected Chromium suites including replay, and diff checks; record results and limitations.

## Independent review

The single pencil and **Done** control follow Prompt 02. The shared input and operation pickers, canvas scope selection, collapsed structure, source tags, selected-row previews, and contextual function examples carry forward from Prompt 01. The production diff contains no test hooks, test dependencies, or fixture paths. The formula help retains its examples and conversion-rate explanation. User-facing copy talks about editing, validating, and saving formulas.

The review corrected several problems. The column name keeps its native Undo while a formula text session is open. Paste through **Formula actions** now enters local text history as a CodeMirror edit and restores the text caret. A pending clipboard read belongs to the session that requested it. Both displayed Redo shortcuts work inside the editor, including on platforms where CodeMirror's defaults only bind one. The pencil and **Done** reserve the same width so the visible Undo control stays put. Returning to guided editing restores focus to a selected range cutoff as well as a value or operation.

Final **Apply** now reuses the text validation path and saves the validated formula directly. This avoids duplicate preparation and keeps a failed save from committing the local text session to guided history. **Done** still records one guided history entry for a changed session. This distinction is reflected in the [interaction specification](formula-interaction.md#text-and-undo).

Tests assert native column-name Undo, undoable local paste, unchanged preview, the two Redo shortcuts, stable Undo placement, exact nested selection, and final Cancel directly from edited text. Existing journeys continue to assert saved values, actionable validation, completion, clipboard behavior, lazy loading and captured replay. The review removed a glyph-specific assertion in favor of checking the accessible button label and its behavior.

### Comparative preview evidence

Ran five fresh processes per build in repeated frozen baseline, Prompt 01 parent, and reviewed-tree order. Each ran the same P-primary workload with 10,000 rows, 1,000 worlds, 100 rows per page and eight warm requests per process on Node v26.7.0. Every Prompt 01 and Prompt 02 process matched the frozen serialized cold and warm page replies.

| Build | Warm request median across process medians | Draw backing for serving a page |
| --- | ---: | ---: |
| Frozen `aef1523` | 8.8284 ms (8.3901–9.0856) | 90,000 B full draw |
| Prompt 01 `f113584` | 0.2523 ms (0.2486–0.2976) | 900 B page draw |
| Reviewed Prompt 02 | 0.3160 ms (0.2564–0.3336) | 900 B page draw |

Against the frozen baseline, the reviewed tree was 27.9× faster for this interval and used 100× less draw backing. The parent and reviewed runs overlap, and their medians differ. The measured preview code is identical in these two builds, and the Node harness does not load the Inspector or CodeMirror. These figures reproduce the existing draw-backing reduction and do not establish a Prompt 02 speed gain, a 100× elapsed result, or any change in total browser memory. See the [historical performance review](../261230_16-memory_perf/current-performance-review.md).

```sh
benchmark_dir=$(mktemp -d)
mkdir "$benchmark_dir/frozen" "$benchmark_dir/parent"
git archive aef1523 src | tar -x -C "$benchmark_dir/frozen"
git archive f113584 src | tar -x -C "$benchmark_dir/parent"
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
yarn exec -- node --experimental-strip-types --test tests/unit/formula-{canvas,guidance,values,preview}.test.mjs
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  yarn test:browser --config /private/tmp/attainmesh-270101-0b-final.config.mjs \
  --output /private/tmp/attain-0b-02-review --workers=2 \
  'formula-text-undo-0b|formula-editor(-unified)?-07|formula-keyboard-07|formula-guidance-07|formula-canvas-03|calculated-column-12|world-formula-03|formula-preview-16|expression-preview-03'
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  yarn test:browser --config /private/tmp/attainmesh-270101-0b-final.config.mjs \
  --output /private/tmp/attain-0b-02-review-focus --workers=1 \
  tests/browser/calculated-column-12.spec.ts tests/browser/formula-text-undo-0b.spec.ts \
  --grep 'creates a range switch|uses one pencil'
git diff --check
```

Typecheck and build passed. All 23 focused unit tests and 47 Chromium cases passed. Both browser journeys passed again after adding exact cutoff-focus and direct keyboard activation assertions. The production manifest lists `formula-text-mode-DgaXbRmI.js` as a dynamic-only import, and the browser cases exercise the initial lazy request and the failure path. Touch was emulated in Chromium. These checks leave physical touch, Safari, assistive technology, and bundle-size comparison open.
