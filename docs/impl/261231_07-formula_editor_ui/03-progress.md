# Prompt 03 progress · Add just-in-time guidance and accessibility

[Prompt 03 source](03-inline-guidance-and-accessibility.md) · [Formula editor UI](README.md)

## Status

Implemented and verified in the working tree against base commit `b83dd9b`
(`feat(table): add keyboard-first formula editing and lazy text mode`). The changes
are uncommitted. No subsequent prompt has been started.

## Plan (saved before changes)

### Scope and constraints

- Add focused-token guidance, a teaching operator chooser, richer plain-language
  diagnostics, an on-demand help affordance, and accessibility/focus/layout
  improvements to the Calculated column Inspector and lazy Text mode.
- Preserve the Prompt 01 compact canvas and Prompt 02 keyboard/Text mode behavior,
  shared drafts, history, preview values, active-draw behavior, and saved payload
  format.
- Do not change `src/core/formula.ts` or `src/model/formula-types.ts`; reuse the
  existing operation metadata, type inference, compatible-column/global filters, and
  parse/bind/prepare diagnostics.
- Do not change generated-column operators, generator parameters, simulation, or
  captured replay. Generator parameter editing stays in the Inspector through
  `GeneratorEditor` and `GenerateColumnInspector`.
- Do not add test-only hooks, fixtures, or mode switches to production code. Do not
  delete files. Do not commit.
- Run `yarn measure:bundle` because this stage's acceptance explicitly requires exact
  bundle sizes, even though the generic task wrapper said to skip bundle sizing; the
  conflict is recorded here and exact numbers are reported below.

### Planned implementation steps

1. Add a human-readable expectation descriptor and focused-token guidance showing
   allowed input, inferred type/currency, and preview value.
2. Add a searchable teaching operator chooser with examples and disabled
   incompatible operations with reasons.
3. Add an enriched UI-side diagnostic formatter with offending reference/value,
   concrete correction, and character span.
4. Add a single on-demand keyboard/formula help affordance with key map, reference
   syntax, operator examples, and current-row debugging explanation.
5. Improve focus restoration, focus-visible styling, status/alert announcements, and
   narrow/deep layout handling.
6. Add Prompt 03 browser and unit coverage, update affected tests, and run typecheck,
   unit tests, build, bundle measurement, affected Chromium suites, and diff checks.

## Actual changes

### Production code

- **`src/ui/formula-guidance.ts`** (new)
  - Defines shared `Expectation` / `ArithmeticExpectation` types, `describeType`,
    `allowedValueText`, `focusGuidance`, `columnPlaceholder`, `requirementText`,
    `operationExample`, and `formatFormulaDiagnostic`.
  - `focusGuidance` produces the smallest useful context for a focused slot, e.g.
    `Pick a money (USD) column or enter a number.`, `Pick a ratio column or enter a
    number.`, `Pick a Boolean column or enter TRUE or FALSE.`
  - `operationExample` covers all 19 unary/binary operations with short examples.
  - `formatFormulaDiagnostic` keeps the core diagnostic message and appends:
    - offending references/values with their inferred types (for example
      `[Quota] is money (USD) and MONEY(1, "EUR") is money (EUR)`),
    - a concrete correction for known parse/bind/prepare messages,
    - the existing character span when the diagnostic has one.
- **`src/ui/calculated-column-inspector.tsx`**
  - Focused-token guidance (`role="status"`) now appears in place when a token,
    operator, or cutoff is focused, showing the expectation, current type, and the
    selected-row preview value (read from the existing evaluation trace maps rather
    than re-evaluating). Empty-canvas guidance appears when no tree exists.
  - Type-aware placeholders added for column pickers, numeric inputs, currency,
    text, and completion filters.
  - `OperatorRow` now renders a searchable teaching menu (`aria-label="Search
    operations"`) instead of a native operation select. Every option shows its
    symbol/keyword, plain-language name, and example. Candidate operations are
    validated against the current operands and slot expectation; incompatible
    operations are rendered disabled with their reason (for example `requires a
    Boolean result`) and cannot be selected. Selecting an option returns focus to
    the operator token.
  - Diagnostics are enriched through `formatFormulaDiagnostic` at the offending
    token row, the top calculation alert, and the Text mode diagnostics list. Text
    mode tracks the expression node for each prepare diagnostic; parse/bind
    diagnostics use the offending source slice when available. Per-row diagnostic
    text now uses `role="alert"`. Range cutoff issues keep their existing first
    message and add a correction line naming cutoff/selector types or values.
  - Added the single `?` help button (`aria-label="Formula help"`,
    `aria-expanded`, `aria-controls="formula-help-panel"`) and a dismissible
    non-modal help dialog with:
    - the complete keyboard map (arrows, Tab/Shift+Tab, Enter, Escape, Backspace/
      Delete, `[`/`{`, digits, operator symbols and keywords, Mod+E, Mod+Z/
      Mod+Shift+Z/Mod+Y, Mod+C/Mod+V),
    - `[Column]` / `{Global}` syntax, escaping, `COLUMN_ID`/`GLOBAL_ID`,
    - plain-language names, symbols, and examples for all operations,
    - the current preview-row/value-tag/skipped/warning/debugging explanation.
    - `Escape` or the Close button dismisses it and returns focus to the formula line.
  - Focus restoration:
    - chevron expansion focuses the originating composite token without opening its
      editor, and root expansion focuses the formula line;
    - completion choose/close focuses the row token;
    - operator selection focuses the operator token;
    - Escape clears a focused editor and returns focus to the formula line;
    - applied native select/replacement/wrap edits return focus to the token.
  - Added explicit guidance and `role="status"`/`role="alert"` semantics for loading,
    errors, clipboard messages, diagnostics, and active-token context.
  - Kept the reviewed Prompt 01/02 preview-position O(1) lookup, structural path
    addressing, bounded undo history, and CodeMirror lazy loading.
- **`src/ui/formula-text-mode.tsx`**
  - Added an empty-editor CodeMirror placeholder with a symbolic example; all
    CodeMirror code remains in the lazy chunk.
- **`src/ui/style.css`**
  - Added styles for focused guidance, the help button/panel, the teaching operator
    chooser (groups, disabled reasons, examples), correction text, and explicit
    `:focus-visible` rules for tokens, chevrons, mode/help/overflow buttons, and
    operator options.

### Tests

- Added **`tests/browser/formula-guidance-07.spec.ts`** (4 Chromium journeys):
  - type-aware focused guidance, preview value, searchable operator chooser,
    Boolean-slot disabled reason, incompatible reference diagnostics with
    offending values and correction, compatible column completion, incompatible
    global exclusion, and currency correction;
  - help open/close via keyboard, complete shortcut/reference/operator/debugging
    content, Escape and Close focus restoration, and retained hint after close;
  - nested If / else editing: keyboard chevron expansion and focus,
    arrow navigation, focused-token copy, paste into a selected token, preview row
    change, whole-formula copy with no token focused, and final Apply;
  - narrow Inspector width (1000 px), long column label, deep nesting, no horizontal
    overflow, token/rail non-overlap and vertical alignment, and reachable controls.
- Added **`tests/unit/formula-guidance.test.mjs`** (4 Node tests) covering expectation
  wording, operator examples, enriched parse diagnostics, incompatible-currency
  diagnostics, and Boolean output inference.
- Updated existing formula specs for the teaching operator chooser and enriched
  alert wording:
  - `formula-helpers.ts` now provides `chooseOperation` for the searchable menu.
  - `formula-editor-07.spec.ts`, `formula-canvas-03.spec.ts`,
    `calculated-column-12.spec.ts`, `add-columns-06.spec.ts`,
    `group-by-06.spec.ts`, and `world-formula-03.spec.ts` were updated where the
    new chooser correctly disables operand-incompatible transitions.
  - `expression-preview-03.spec.ts` now asserts the enriched diagnostic on the
    offending operand and the `role="alert"` diagnostic region.

## Verification

Environment: Node `v26.7.0`, Yarn `1.22.22`, local Chromium.

### Exact commands and observed results

```sh
yarn typecheck
```
Observed: `tsc --noEmit` completed successfully (`Done in 2.01s`).

```sh
yarn test
```
Observed: `tests 266`, `pass 266`, `fail 0`, `cancelled 0`, `skipped 0`,
`duration_ms 1833.460958`.

```sh
yarn build
```
Observed: Vite production build completed successfully (`✓ built in 216ms`), emitting
the lazy `assets/formula-text-mode-DqNZXYQ8.js` chunk.

```sh
yarn measure:bundle
```
Observed: `Cold JS gzip: 129200 bytes. All distinct JS gzip: 406379 bytes.`

The lazy chunk row was:

```text
assets/formula-text-mode-DqNZXYQ8.js  rawBytes 328069  gzipBytes 104494  cold false
```

```sh
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  yarn test:browser --workers=1 \
  tests/browser/formula-guidance-07.spec.ts \
  tests/browser/formula-editor-07.spec.ts \
  tests/browser/formula-keyboard-07.spec.ts \
  tests/browser/formula-canvas-03.spec.ts \
  tests/browser/expression-preview-03.spec.ts \
  tests/browser/calculated-column-12.spec.ts \
  tests/browser/add-columns-06.spec.ts \
  tests/browser/group-by-06.spec.ts \
  tests/browser/world-formula-03.spec.ts \
  tests/browser/formula-preview-16.spec.ts \
  tests/browser/active-draw-03.spec.ts \
  tests/browser/operator-inspector-0a.spec.ts \
  tests/browser/world-preview-0e.spec.ts
```
Observed: `49 passed (57.3s)`.

```sh
git diff --check HEAD
```
Observed: no output, exit status `0`.

### Browser and replay evidence

The 49 Chromium tests include:

- **Prompt 03 new journeys** — `formula-guidance-07.spec.ts` (4 tests): focused
  guidance/placeholders, searchable teaching chooser and disabled reasons, enriched
  per-operand diagnostics, help accessibility, nested If / else with keyboard focus restoration and clipboard, narrow/deep layout audit.
- **Prompt 01/02 canvas** — `formula-editor-07.spec.ts` (5 tests),
  `formula-canvas-03.spec.ts` (4 tests), and `formula-keyboard-07.spec.ts` (3
  tests).
- **Expression preview and diagnostics** — `expression-preview-03.spec.ts` (6
  tests).
- **Inspector authoring and integration** — `calculated-column-12.spec.ts` (4
  tests), `add-columns-06.spec.ts` (3 tests), and `group-by-06.spec.ts` (2 tests).
- **Captured replay** — all passed:
  - `formula-preview-16.spec.ts::formula-aware world preview renders, reuses pages,
    and replays after a global edit`
  - `world-formula-03.spec.ts::generated draws are formula inputs in the picker,
    live preview and regular table` (generated redraw and captured replay after
    edits)
  - `world-preview-0e.spec.ts::sort rows authors a stable revision and replays
    generated values in committed order`
  - `world-preview-0e.spec.ts::a variable edit switches to the draft and the
    captured table still replays`
  - `world-preview-0e.spec.ts::a tiled run preserves sorted summaries and replay
    across batch sizes`
- **Other affected chains** — `active-draw-03.spec.ts` (4 tests) and
  `operator-inspector-0a.spec.ts` (3 tests) passed.

### Bundle evidence (Prompt 03)

Pre-change baseline (`yarn measure:bundle` on `b83dd9b`):

```text
Cold JS gzip: 129200 bytes. All distinct JS gzip: 401096 bytes.
```

Post-change:

```text
Cold JS gzip: 129200 bytes. All distinct JS gzip: 406379 bytes.
```

Cold JS gzip is byte-identical to the baseline. The increase in all distinct JS is in
the non-cold `inspector-*` chunk (guidance, help, and teaching chooser code), not in
the cold entry. CodeMirror remains isolated in lazy
`formula-text-mode-DqNZXYQ8.js` (`cold: false`).

## Performance evidence

- Cold JS gzip was **129200 bytes** before and **129200 bytes** after (exact match).
- Operator compatibility is computed in a memoized list over the 19 static operation
  definitions; search filtering is also memoized and only runs while an operator row
  is selected.
- Guidance reads the existing `inferType` WeakMap cache and existing preview trace
  `Map`/`Set` lookups; it does not evaluate the table or rebuild traces.
- The reviewed Prompt 01 constant-time preview row lookup (picker position with
  stable-key fallback) was retained; no new per-row index allocation was introduced.
- Undo history remains capped at 100 snapshots.

## Remaining limitations

- Only the 49 affected Chromium tests and the 266 Node tests were run; the entire
  Playwright suite was not run.
- Text mode diagnostics are UI-enriched from existing core messages. Known messages
  get concrete corrections; an unrecognized future core message still shows the raw
  message, offending value/type where available, and character span.
- The help dialog is intentionally non-modal and does not trap focus; Escape and the
  Close button dismiss it and return focus to the formula line.
- In Text mode there is no per-slot focus context, so completion offers all visible
  columns/globals; structured mode filters completion by the focused slot and
  expectation.
- Generator parameter editing remains in the Inspector through `GeneratorEditor` and
  `GenerateColumnInspector`; it was not moved into the formula canvas.


## Independent review

The review fixed two diagnostic regressions: Text mode now keeps each diagnostic
associated with the invalid draft tree, and unit mismatch advice no longer incorrectly
suggests that multiplication of matching money units is valid. A new browser test
checks the former; a unit test checks the latter. The Boolean inference unit test was
renamed to reflect what it actually verifies. The production changes contain no
test-only hooks or behavior.

The chooser intentionally disables operations incompatible with the current operands,
so some edits need different operands first or Text mode. Existing tests that switched
to Text mode no longer cover their former structured-editing path; the new chooser
tests cover enabled and disabled operations, but do not replace that whole journey.

Review verification (after fixes):

- `yarn typecheck` — passed; `yarn build` — passed.
- `node --experimental-strip-types --test tests/unit/formula-guidance.test.mjs` — 5 passed.
- `CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' yarn test:browser --workers=1 tests/browser/formula-guidance-07.spec.ts tests/browser/formula-keyboard-07.spec.ts` — 8 passed. After clarifying the keyboard coverage description, the guidance suite was rerun: 5 passed.
- The preview row is changed with Playwright `selectOption`, not keyboard input.
  Simulated native select keyboard input did not change the selection in this macOS
  Chromium run; a full keyboard-only preview-row journey remains unverified.
- The prior implementation's full unit, browser, and bundle results above were not
  independently rerun in this review. No new performance benchmark was run. The
  latest prior Fixture A evidence in Prompt 02 reports a 147.0× reduction in tracked
  peak backing, while the 100× elapsed target remains open; it does not establish a
  100× end-to-end speed or whole-browser memory improvement for Prompt 03.
