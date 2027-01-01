# Prompt 01 progress · Implement a unified formula editing flow

[Prompt 01 source](01-unified-formula-editor.md) · [Prompt set](README.md)

## Status

Prompt 01 was implemented and independently reviewed in the working tree against
base `b4c9a55` (`docs(formula): specify a unified formula editing flow`). The
changes are uncommitted. See the [independent review](#independent-review) for
corrections and the affected-test run.

## Plan (saved before changes)

### Scope and constraints

- Implement the unified calculated-column formula editing flow in the existing
  `CalculatedColumnInspector`, keeping the typed formula tree, preview and saved
  command contract.
- Start from CodeGraph symbol discovery (`codegraph status`: 184 files, 3,851
  nodes, 19,994 edges, up to date). Re-read source for behavior claims.
- Use Yarn Classic (`yarn typecheck`, `yarn test`, `yarn build`, affected
  Playwright suites). **Skip bundle sizing** per the task request, even though the
  prompt's acceptance list mentions `yarn measure:bundle`; record this conflict.
- Preserve unrelated working-tree changes. Do not add test-only properties or
  hooks to production code. Do not delete files. Do not commit.
- Generator parameter editing remains in the Inspector through `GeneratorEditor`
  and `GenerateColumnInspector`; it is not moved into the formula canvas.
- Record browser, replay, performance and limitation evidence in this stage
  ledger.

### Architecture

1. **Editor-only draft and incomplete slots** (`formula-canvas.ts` and inspector)
   - Add an editor-only expression union with `{ kind: 'slot' }` placeholders.
     Slots never enter the persisted/formatted/compiled payload. Convert only a
     complete draft to `FormulaExpression` for preparation, preview and save.
   - Introduce path helpers that traverse drafts, find incomplete slots, expand
     ancestors, map selections and replace nodes immutably. Cache path/type
     lookups instead of recomputing over the tree for each rendered row.
   - Start new calculations with an unfinished root slot rather than fabricating
     a default column/literal. Preserve incomplete drafts per root mode in the
     inspector session; cancel discards them.
   - Preview complete subtrees independently only when they are valid in
     isolation. Incomplete nodes and their ancestors show awaiting; root save is
     blocked; preview never presents the last valid tree as current.

2. **Path-aware symbolic canvas and selection model**
   - Build one single-pass token/layout representation from the draft tree with
     explicit grouping, `[column]`/`{global}` notation and indexed path ranges
     (including outer parenthesis blocks, call delimiters, operators and range
     cutoffs). Do not infer identity from DOM text.
   - Render the complete canvas from this layout. Keep hover preview separate
     from committed selection; pointer/touch click selects its own target.
     Focus is distinct; Enter/Space commits. Arrow traversal walks visible
     expression boundaries in order.
   - Selecting a nested path reveals all composite ancestors while preserving
     deliberately opened branches. Collapsed nodes continue to summarize their
     whole subtree and keep right-edge values/chevrons.

3. **Value-first leaf editor and source tag**
   - Replace the simultaneous Replace/Wrap dropdowns in `LeafEditor` with direct
     editing for the current source (column, fixed value of every supported type
     and currency, or global).
   - Add a labeled, colored source tag after leaf values in the structure only.
     Activating it changes between Column, Fixed value and Global with keyboard
     and focus restoration. Hide/disable sources with zero compatible options
     and explain why; keep incompatible existing references visible.
   - Remove the selectable empty column/global prompt. Empty slots show a
     prominent focusable ellipsis with an accessible name/type context and
     explicit Column, Fixed value, Global and Build a calculation actions.
     Populated leaves use explicit Replace with a calculation wording where
     applicable and keep changes undoable.

4. **Structural Apply operation and remove/unwrap**
   - Add one visible **Apply operation** action for the selected leaf, composite
     or root. Its chooser reuses operation metadata/type rules, filters
     compatible choices, shows before/after previews and unfinished additional
     inputs as placeholders rather than fabricated defaults.
   - Wrapping stays a single undoable tree replacement. Unary wraps select the
     new parent; binary/convert wraps expand the new parent and select/focus the
     unfinished required input while the parent remains selectable.
   - Add explicit remove/unwrap controls. Unambiguous unary/convert removal is a
     direct action; binary removal requires choosing the retained child with a
     preview rather than silently discarding a branch.

5. **Text session transaction and selection restoration**
   - Make Text mode a local CodeMirror editing session with explicit Apply text
     and Cancel text controls distinct from the inspector footer.
   - Text typing and text undo/redo affect only the local draft; diagnostics
     stay local; invalid text cannot overwrite the last valid structured tree.
   - Apply/Mod+E validates and commits valid text into the shared draft as one
     undoable change. Cancel restores the entry tree/selection and returns to
     Structured. Final inspector Apply commits valid text first or focuses its
     errors; final Cancel discards the whole draft.
   - Block entering Text while structured slots are incomplete with a focused
     explanation and a way back to the first unfinished slot.
   - Carry a reliably mapped selected span into CodeMirror; restore a valid
     nearest ancestor or root selection after applying text edits, never a stale
     path. Keep lazy loading/failure recovery and CodeMirror out of cold path.

6. **Validation, documentation and tests**
   - Move the `Enter a column name` error next to and programmatically associated
     with the name field, preserving final Apply focus/validation.
   - Preserve shared draft undo/redo, keyboard shortcuts, clipboard, help,
     preview row picker and active-draw behavior.
   - Add/update unit coverage for layout/path indexes, incomplete drafts and
     text/session helpers; update and extend affected Playwright journeys.
   - Run `yarn typecheck`, `yarn test`, `yarn build`, affected Chromium suites
     (including captured replay) and `git diff --check`. Do not run bundle sizing.
   - Record actual changed behavior, exact verification results, browser/replay
     evidence, performance reasoning/measurements, remaining limitations and open
     device/accessibility checks here and update the active docs/ledger.

## Implementation

### Production code

- **`src/ui/formula-canvas.ts`**
  - Added editor-only `FormulaSlot` / `EditorExpression` union with
    `isSlot`, `containsSlot`, `toFormulaExpression`, `firstSlotPath`,
    `ancestorPaths` and `nearestExistingPath`. Slots render as
    `…` for display only and never convert to `FormulaExpression`.
  - Added `buildFormulaLayout`, a single tree pass that builds the complete
    structured token stream with exact character ranges for every
    value path (including outer parentheses), operator path and range cutoff.
    Duplicate references keep distinct path ranges; function/call delimiters and
    grouping delimiters target their represented expressions.
  - Existing formatting, path lookup, containment and immutable replacement
    helpers now operate on draft trees.

- **`src/ui/calculated-column-inspector.tsx`**
  - New calculations start with an unfinished root slot instead of fabricating
    default columns/literals. Incomplete drafts are stored per mode in the
    inspector session and survive mode switches; cancellation discards them.
  - Validation evaluates complete subforests for diagnostics while the root is
    incomplete. Preview uses the committed root trace only for complete roots;
    incomplete nodes and ancestors show `Awaiting input`, while independent
    complete siblings can still preview (for example `[Revenue]` keeps `100` in
    `[Revenue] + …`). Save, copy and text transition are blocked while slots
    remain for the whole formula. Complete selected parts can still be copied.
    Only complete formulas reach evaluation or save.
  - Path-aware canvas rendering (`FormulaLayoutView`) highlights the full
    selected range/grouping block, renders hover preview separately from
    selection/focus, supports direct pointer/touch target selection, arrow
    traversal over visible canvas tokens, and Enter/Space commit. Canvas
    background/tag and display keyboard commit select the root; the root action
    bar exposes **Apply operation** for composite roots.
  - `selectPart` expands all composite ancestors of a selected nested node
    without closing other opened branches. Structure tokens, operation buttons
    and cutoffs stay synchronized with the canvas selection/highlight.
  - Replaced leaf Replace/Wrap dropdowns with direct source editing. Added the
    structure-only labeled/color source tag with a keyboard/touch menu
    (`Column`, `Fixed value`, `Global`), focus restoration, disabled zero-option
    states and current-source editing for every fixed type/currency. Existing
    incompatible references remain visible with diagnostics. Removed the
    selectable empty column/global prompt.
  - Added the empty-slot editor with a prominent focusable `…` button,
    descriptive accessible name/type context, explicit Column / Fixed value /
    Global source actions and separate **Build a calculation**. Populated leaves
    expose **Apply operation** and explicit **Replace with a calculation**
    wording. Source changes are undoable.
  - Added the visible selected-node **Apply operation** chooser for leaves,
    composites and root, reusable for editing existing operations, with
    compatibility filtering, before/after text previews, additional-input
    guidance and no fabricated right operand. Wraps are one undoable change;
    unary wraps select the new parent, binary/convert wraps expand the parent,
    select/focus the unfinished input and keep the parent selectable. Added
    explicit **Remove operation** (unary/convert) and previewed **Keep left/right
    operand** retained-child controls for binaries; removed silent binary branch
    deletion on Backspace.
  - Undo snapshots now include selection and restore a useful valid selection
    (including after wrapping and after a committed text session). Visible
    Undo is available in Structured mode alongside existing shortcuts/overflow
    history, and undo remains separate from unwrap.
  - Text mode is now a local transaction: explicit **Apply text** / **Cancel
    text** controls, local CodeMirror history/undo/redo, local diagnostics,
    invalid text preserved without overwriting the shared tree, canonical text
    entry with reliable selected-span handoff, Mod+E validation, nearest/root
    selection restoration and one shared undo step per committed session. Final
    inspector Apply commits valid text first (or focuses text errors); final
    Cancel discards the whole draft. Inclusive incomplete-slot blocking shows a
    focused explanation and **Go to unfinished input**. Added the explicit
    **Edit formula text** control near the full canvas. Scrollable/lazy CodeMirror
    remains lazy and failure recovery is preserved.
  - Indexed display references and token ranges. Cached complete subtree
    results against the selected row and active draw. Complete roots reuse the
    root trace for parts already evaluated, and the row picker retains its
    indexed position lookup.
  - Moved `Enter a column name.` next to the name field with `aria-invalid`,
    `aria-describedby` and `#column-name-error`, while retaining final Apply
    focus/validation.

- **`src/ui/formula-text-mode.tsx`**
  - Added CodeMirror `history()` with local undo/redo keymap and `select()`
    handle for span handoff. Each session owns its editor history. Completion
    accepts keyboard input as soon as choices are visible. CodeMirror remains
    in the lazy `formula-text-mode` chunk.

- **`src/ui/style.css`**
  - Added styles for path-aware canvas tokens, exact selection vs dashed hover
    preview, slots/ellipsis, colored text source tags/menus, selected actions,
    before/after chooser lines, text-session controls and touch-sized targets;
    wrapped the editor mode controls to prevent narrow-width overflow.

### Tests

- Added **`tests/browser/formula-editor-unified-07.spec.ts`** (7 Chromium
  journeys): value-first empty/source editing (all fixed types/currencies,
  source menu keyboard focus, incompatible references and no-compatible states);
  building from an empty slot, Apply operation (leaf/root), unfinished input
  focus/expansion, explicit retained-child remove, unary remove and undo/redo;
  local Text transaction/Apply/Cancel/local undo/span handoff/final Apply;
  name-field validation association; path-aware canvas selection, hover vs
  selection, delimiters/function call selection, arrow traversal and ancestor
  opening; touch direct taps without hover; incomplete draft mode preservation
  and Text/save blocking.
- Extended **`tests/unit/formula-canvas.test.mjs`** with layout/path-range,
  slot, duplicate-reference, call delimiter, cutoff and nearest-path checks.
- Updated affected formula suites and helpers (formula-editor-07,
  formula-keyboard-07, formula-guidance-07, formula-canvas-03,
  calculated-column-12, world-formula-03, add-columns-06 and formula-helpers)
  for the new source editor, explicit Apply operation/unwrap, local Text
  transaction and empty initial state.

## Independent review

- Source changes now open a picker with the current value intact. Choosing a
  new value commits the change, Escape cancels, and changing a numeric fixed
  value between ratio and money retains its amount. **Replace with a
  calculation** starts with empty inputs and can be undone. **Apply operation**
  wraps the current expression. Changing an operation to one that would drop
  a filled input requires an explicit retained-child choice. The chooser keeps
  operation names, examples, and type-specific guidance.
- **Apply text** ends the local session and returns to Structured with one
  shared undo entry. Reopening Text starts with fresh local history. Text
  diagnostics and preview stay separate until Apply, and final inspector Apply
  focuses invalid text without committing it. Selection spans follow paths
  through the canonical text, including repeated references. History restores
  selection and expansion. Source cancellation, preview focus, and error
  messages use the visible controls.
- Subtree previews now refresh when the row position, draw provider or draw
  status changes. Indexed display references preserve duplicate and escaped name
  spelling while avoiding a full reference-list scan per displayed token.
- Reviewed the production diff for test hooks, fixture-specific behavior and
  internal terminology in visible copy. Test setup lives in Playwright helpers.
  Tightened browser assertions around expansion and added coverage for source
  cancellation, repeated-reference span handoff, a fresh Text history and
  deliberate branch removal. Existing numeric results, diagnostics, label
  guidance, replay and persistence assertions remain exercised.

### Verification for the review

- `yarn typecheck`, `yarn build`, and `git diff --check` passed. The build
  manifest places the CodeMirror chunk behind a dynamic import, outside the
  static entry imports. Browser coverage exercises lazy load and load failure.
  The prior instruction to skip bundle sizing was retained.
- `node --experimental-strip-types --test tests/unit/formula-{canvas,guidance,values,preview}.test.mjs`
  passed 23 tests.
The last two-worker run reached 53 passing tests. The remaining test timed
out while Playwright created its browser context, before the test body ran.
All 54 affected Chromium tests passed with one worker.

```sh
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  yarn test:browser --workers=1 \
  tests/browser/{formula-editor-unified-07,formula-editor-07,formula-keyboard-07,formula-guidance-07,formula-canvas-03,calculated-column-12,expression-preview-03,add-columns-06,world-formula-03,formula-preview-16,group-by-06,workspace-shell-06,operator-inspector-0a}.spec.ts
```

## Original implementation verification

The following results are from the initial implementation, before the review fixes.

Environment: Node `v26.7.0`, Yarn `1.22.22`, local Chrome
`/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`. CodeGraph index
was up to date (`184` files, `3,851` nodes, `19,994` edges) before source reads.

### Exact commands and observed results

```sh
yarn typecheck
```

Observed: `tsc --noEmit` completed successfully (`Done in 2.08s`).

```sh
yarn test
```

Observed: `tests 277`, `pass 277`, `fail 0`, `cancelled 0`, `skipped 0`,
`duration_ms 1585.848042` (includes the new path-aware layout unit case).

```sh
yarn build
```

Observed: Vite production build completed successfully (`✓ built in 163ms`),
emitting the lazy `assets/formula-text-mode-DRLLJMFw.js` chunk separately from
the cold entry. `yarn measure:bundle` was intentionally **not run** per the task
instruction to skip bundle sizing.

```sh
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  yarn test:browser --workers=1
```

Observed: `119 passed (2.3m)` across all Chromium suites. A focused stability
rerun of the completion transaction passed `9 passed` with
`--repeat-each=3` on `tests/browser/formula-keyboard-07.spec.ts`.

```sh
git diff --check
```

Observed: no output, exit status `0`.

A final cleanup removed one unused memo and one unused data attribute
(no behavior change) and reran `yarn typecheck` (2.17s), `yarn test` (277
passed, `duration_ms 1580.856542`), `yarn build` (`✓ built in 178ms`),
`tests/browser/formula-editor-unified-07.spec.ts` (7 passed) and
`git diff --check` (clean). The full 119-test Chromium run above was immediately
before that behavior-neutral cleanup.

### Browser and replay evidence

- **New unified-flow journeys** — 7 tests in
  `formula-editor-unified-07.spec.ts` passed, covering every acceptance area
  exercised above including touch and hover distinction.
- **Prompt-relevant existing suites** — all passed: `formula-editor-07`
  (5), `formula-keyboard-07` (3), `formula-guidance-07` (5),
  `formula-canvas-03` (4), `calculated-column-12` (5), `expression-preview-03`
  (6), `add-columns-06` (3), `world-formula-03` (3), `formula-preview-16` (2),
  `group-by-06` (3), `workspace-shell-06` (4), `operator-inspector-0a` (3),
  `active-draw-03` (4), `world-preview-0e` (10) and `generators-07` (2).
- **Captured replay and active draw** — passed in
  `formula-preview-16.spec.ts` (formula-aware world preview/replay after global
  edit; captured global CONVERT rate retained after draft global change),
  `world-formula-03.spec.ts` (generated draws in picker/preview/table, chained
  money formulas and CONVERT replay across worlds), `world-preview-0e.spec.ts`
  (sort/captured replay, variable-edit draft switch, tiled batch parity),
  `active-draw-03.spec.ts` (redraw and active-draw retention) and
  `formula-keyboard-07.spec.ts` (final Apply and lazy CodeMirror fallback).
- **Full-suite run** — all 119 Chromium tests passed after the final CSS and
  text-session stabilization changes; no browser spec was skipped.

## Performance evidence

- One pass through the formula builds indexed expression, operation and cutoff
  ranges. Selection and hover reuse those ranges. The preview-row position test
  still verifies that unrelated rows are not read.
- The review ran
  `PREVIEW_BENCH_CASE=P-primary node --experimental-strip-types scripts/benchmark-formula-preview-stage3.mjs`
  as a smoke measurement on Node v26.7.0. The 10,000-row, 1,000-world fixture
  reported 900 bytes of page draw backing and 90,000 bytes for the full draw,
  with a 0.365 ms median for eight warm page requests. The run used no frozen
  oracle or baseline process. Affected preview tests separately verified page
  output, warnings and replay parity.
- The [prior performance review](../261230_16-memory_perf/current-performance-review.md)
  measured 100× less page draw backing and 28.5× faster warm page handling for
  Fixture P. Simulation and replay engine code are outside this diff. A
  100× speed or total-memory gain for Prompt 01 remains unverified.

## Remaining limitations

- `yarn measure:bundle` and exact cold/lazy bundle-size comparison were skipped
  per the task instruction; only the successful build and separate lazy chunk
  emission were observed.
- No real iPad, Safari, VoiceOver/NVDA or other assistive-technology session was
  performed. Touch and narrow-width checks use Chromium touch emulation and
  Playwright viewport emulation; emulation is not a substitute for device
  verification.
- Range cutoff editing retains its existing fixed/global source controls and
  interval validation rather than converting cutoff slots into generic
  expression slots or offering unsupported wrapping on cutoffs.
- Text mode preview and the shared tree remain at the last committed structured
  draft until **Apply text** (or Mod+E/final Apply) succeeds; invalid or
  uncommitted local text is never persisted or sent through the parser as a
  saved command.
- Switching from an incomplete expression draft to `If / else` or `Range switch`
  seeds that mode from the last valid structured tree when one exists (or empty
  slots when none exists); switching back restores the preserved incomplete
  expression draft. A binary root can be selected by its canvas background/tag
  or keyboard commit; clicking its operator selects that operation for editing.
- Prompt 02 is outside this change.
- Generator parameter editing remains in the Inspector through `GeneratorEditor`
  and `GenerateColumnInspector`; it was not moved into the formula canvas.

## Next prompt

Prompt 02 in `docs/impl/270101_07-formula_editor_improvements/` is not started.
