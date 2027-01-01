# Prompt 01 progress · Relax arithmetic and add formula extrema

[Prompt 01 source](01-arithmetic-and-extrema.md) · [Relaxed arithmetic and Inspector usability](README.md)

## Status

Prompt 01 is implemented in the working tree based on `dfc1c6d`. See the [independent review](#independent-review) for corrections, verification, and the performance comparison. The changes are uncommitted and Prompts 02–04 remain pending.

## Implementation plan

### Scope and constraints

- Implement only Prompt 01: relaxed `ratio` / `money` arithmetic for Calculated column formulas and legacy Calculated column commands, plus `MIN(left, right)` and `MAX(left, right)` in Structured and Text editors.
- Preserve the general columnar operator unit behavior in `src/core/columnar.ts` (arbitrary unit strings; its existing `max` delegates to the addition rule). The relaxed matrix is scoped to the Calculated column path.
- Keep existing restrictions for ordering/equality comparisons, range selectors and cutoffs, conditional and range result branches, unary operations, powers, roots, and Boolean logic.
- Keep saved formula and legacy command readability, stable column/variable references, existing valid output metadata, null propagation, divide-by-zero/non-finite/lazy-branch warnings, and payload version 1.
- Generator parameter editing stays in the Inspector through `GeneratorEditor` and `GenerateColumnInspector`; this prompt does not move it into the formula canvas.
- Do not add test-only hooks, fixtures, or environment switches to production code.
- Do not delete files created during this work; do not commit.
- The verification plan omits bundle sizing.
- Performance: resolve formula types before the row loop; reuse the prepared tree for every row/world instead of building per-row indexes or maps; avoid extra allocations in evaluation. Use existing row/world identity paths in preview, simulation, and replay.

### Planned implementation steps

1. Add one Calculated column arithmetic result rule in `src/core/units.ts` covering `add`, `subtract`, `multiply`, `divide`, `min`, and `max`; retain `arithmeticUnit` for the general columnar kernels.
2. Extend `FormulaBinaryOperation` with `min` and `max`; register `MIN`/`MAX` in `formulaOperations`; update formula preparation, evaluation, tracing, validation, formatting, and dependency handling.
3. Route legacy Calculated column validation in `src/model/table.ts` through the same Calculated column arithmetic rule.
4. Route Structured/Text slot expectations, picker/autocomplete filtering, literal choices, paste checks, operator availability, and diagnostics through the same rule in `src/ui/formula-guidance.ts` and `src/ui/calculated-column-inspector.tsx`; add operation help/examples.
5. Extend unit tests for the full numeric matrix, ordered subtraction/division, incompatible currencies, mixed extrema, extrema nulls/div-zero, strict comparisons/cutoffs/branches, fixed values, globals, invariant columns, generated dependencies, legacy path, saved formula reopen, active draw, simulation, and replay.
6. Extend browser tests for `Attainment = [Draw] * [Quota]` then `[Quota] * [Attainment]` in Structured and Text, reopening saved formulas, picker compatibility, and multi-world simulation/replay evidence.
7. Update active docs/ledger with actual commands, outputs, browser evidence, replay evidence, performance evidence, and remaining limitations.

### Verification plan

Run from the repository root with Yarn Classic and local Chromium:

```sh
yarn typecheck
node --experimental-strip-types --test tests/unit/formula.test.mjs tests/unit/calculated-column.test.mjs tests/unit/world-formula.test.mjs tests/unit/formula-guidance.test.mjs tests/unit/formula-canvas.test.mjs tests/unit/formula-integration.test.mjs tests/unit/formula-preview.test.mjs
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' yarn test:browser --workers=1 tests/browser/formula-guidance-07.spec.ts tests/browser/formula-editor-07.spec.ts tests/browser/calculated-column-12.spec.ts tests/browser/world-formula-03.spec.ts tests/browser/expression-preview-03.spec.ts
yarn test
yarn build
git diff --check
```

Record exact counts, outputs, browser/replay scenarios, and any gaps in the completion sections below.

## Checklist

- [x] Shared `calculationUnit` matrix used by formula preparation, legacy Calculated column validation, and editor guidance.
- [x] `MIN` / `MAX` parsing, binding, validation, preparation, evaluation, tracing, canonical formatting, Structured rendering, operator help, and reopening.
- [x] Structured picker, completion, fixed/literal choices, paste, operator availability, and diagnostics derive from the shared rule.
- [x] General columnar `arithmeticUnit` behavior preserved for non-Calculated-column operators.
- [x] Full unit matrix, legacy calculation, saved formula, active draw, simulation, and replay tests.
- [x] Browser Attainment/Amplified journey in Structured and Text plus captured replay.
- [x] Typecheck, all unit tests, build, 51 affected Chromium tests, and diff check passed.
- [x] Active formula contract and this stage ledger updated.
- [x] Generator parameter editing remains in the Inspector (`GeneratorEditor` / `GenerateColumnInspector`).
- [ ] Bundle sizing — intentionally skipped for this stage.
- [ ] Prompts 02–04 — not started.

## Actual changes

### Production code

- **`src/core/units.ts`**
  - Added `CalculationOperation` (`add | subtract | multiply | divide | min | max`) and `calculationUnit(operation, left, right)`.
  - Matrix implemented: arithmetic (`+`, `-`, `*`) combines `ratio` with `ratio` or any money and returns the non-ratio/matching unit; matching money stays money; cross-currency money is rejected. Division returns `ratio` for `ratio/ratio`, `ratio/money`, and matching `money/money`, returns money for `money/ratio`, and rejects cross-currency money. `MIN`/`MAX` require identical units (`ratio/ratio` or matching currency `money/money`).
  - Kept `arithmeticUnit` unchanged for `src/core/columnar.ts`.
- **`src/model/formula-types.ts`**
  - Extended `FormulaBinaryOperation` with `'min' | 'max'`. Payload version remains `1`.
- **`src/core/formula.ts`**
  - Registered `min` (`MIN`, label `Minimum`) and `max` (`MAX`, label `Maximum`) in `formulaOperations.binary`.
  - Formula preparation uses `calculationUnit` for `+`, `-`, `*`, `/` and adds explicit `MIN`/`MAX` validation with numeric checks and located same-unit/currency diagnostics.
  - Evaluation handles `MIN`/`MAX` with the ordinary null and non-finite paths; tracing records their values. Comparisons, ranges, conditionals, unary operations, powers, and roots retain their existing stricter rules.
- **`src/model/table.ts`**
  - Legacy Calculated column validation now calls `calculationUnit` instead of `arithmeticUnit`, so legacy money × money works when currencies match and cross-currency operations still fail with the existing unit error.
- **`src/ui/formula-guidance.ts`**
  - `ArithmeticExpectation` uses `CalculationOperation`; `matchesArithmetic`, `allowedValueText`, `focusGuidance`, and `columnPlaceholder` use `calculationUnit`.
  - Guidance now offers ratios and matching-currency money for a money sibling, ratios and any-currency money for the four arithmetic operators with a ratio sibling, and matching units only for `MIN`/`MAX`.
  - Added `MIN`/`MAX` operation examples and diagnostics/help text updates.
- **`src/ui/calculated-column-inspector.tsx`**
  - Slot compatibility (`matchesExpectation`) uses `calculationUnit`; Structured picker/autocomplete, literal filtering, paste checks, operator availability, guidance, and diagnostics all share it.
  - Formula help lists `MIN` and `MAX`.

### Tests

- **`tests/unit/formula.test.mjs`**
  - Added parser/round-trip/arity coverage for `MIN` and `MAX`.
  - Added the complete `R`/`M(X)` matrix with exact types and values, ordered subtraction and division, cross-currency rejections, mixed extrema rejections, fixed values, numeric globals, invariant columns, null propagation, skipped-right-operand behavior, division-by-zero warning, and retained stricter comparison/conditional/range cutoff/branch rules.
  - Updated the previous USD+ratio rejection to the accepted behavior.
- **`tests/unit/calculated-column.test.mjs`**
  - Extended legacy calculation expectations to same-currency money × money, ratio/money arithmetic, and ratio/money division.
  - Added legacy-vs-saved-formula payload tests for money × money and `MIN`, including replay equality.
- **`tests/unit/world-formula.test.mjs`**
  - Extended world formula coverage with `ratio / money`, `MIN`/`MAX` ratio and money outputs, and the `Attainment` → `Amplified = quota × attainment` chain.
  - Updated compatibility metadata tests for relaxed money products and mixture rejections.
  - Added an active-draw, 4-world simulation (batch size 2 and 1), and replay test across two distinct worlds with exact values, nulls, types, and `division-by-zero` warning attribution.
- **`tests/unit/formula-guidance.test.mjs`**
  - Added guidance assertions for money sibling, ratio sibling, `MIN`/`MAX` slot text, operation examples, and updated incompatible-currency/extrema corrections.
- **`tests/unit/formula-canvas.test.mjs`**
  - Added nested `MIN(MAX(...), ...)` Structured formatting assertion.
- **`tests/browser/world-formula-03.spec.ts`**
  - Added the end-to-end `Attainment = [Draw] * [Quota]`, `Amplified = [Quota] * [Attainment]` journey, Text reopen, nested `MIN(MAX(...))` Text/Structured round-trip, and captured simulation/replay.
- **`tests/browser/formula-guidance-07.spec.ts`, `formula-canvas-03.spec.ts`, `formula-keyboard-07.spec.ts`, `expression-preview-03.spec.ts`**
  - Updated expectations that assumed ratio/money and money/money arithmetic were rejected, and added `MIN`/`MAX` operator-chooser assertions.
- **`tests/browser/formula-helpers.ts`**
  - Added `MIN` and `MAX` operation labels.
- **`tests/fixtures/operator-conformance.mjs`**
  - Replaced the now-valid world formula invalid case with `MIN([draw], MONEY(1, "USD"))`.

### Documentation

- **`docs/impl/261230_12/formula-contract.md`**
  - Updated the operation/type table to the new Calculated column `calculationUnit` matrix and `MIN`/`MAX`, noting that general columnar operators retain `arithmeticUnit`.

## Implementation run reported by the implementer

Environment: Node `v26.7.0`, Yarn `1.22.22`, local Chromium.

### Exact commands and observed results

```sh
yarn typecheck
```
Observed: `tsc --noEmit` succeeded (`Done in 3.13s`).

```sh
yarn test
```
Observed: `tests 270`, `pass 270`, `fail 0`, `cancelled 0`, `skipped 0`, `duration_ms 2597.8105`.

```sh
yarn build
```
Observed: Vite production build succeeded (`✓ built in 190ms`, `Done in 0.55s`).

```sh
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' yarn test:browser --workers=1 \
  tests/browser/formula-guidance-07.spec.ts tests/browser/formula-editor-07.spec.ts \
  tests/browser/calculated-column-12.spec.ts tests/browser/world-formula-03.spec.ts \
  tests/browser/expression-preview-03.spec.ts tests/browser/formula-canvas-03.spec.ts \
  tests/browser/formula-keyboard-07.spec.ts tests/browser/formula-preview-16.spec.ts \
  tests/browser/active-draw-03.spec.ts tests/browser/world-preview-0e.spec.ts \
  tests/browser/add-columns-06.spec.ts tests/browser/operator-inspector-0a.spec.ts \
  tests/browser/group-by-06.spec.ts
```
Observed: `51 passed (1.1m)`.

```sh
git diff --check
```
Observed: no output, exit status `0`.

### Behavior verification summary

- The full numeric matrix is asserted in `formula.test.mjs::calculated arithmetic covers the ratio and money matrix with MIN and MAX` and `world-formula.test.mjs::relaxed attainment formulas match active draw, sized simulation and captured replay across worlds`.
- Legacy money × money validation and replay are asserted in `calculated-column.test.mjs::relaxed legacy money arithmetic matches saved formula payloads and replays`.
- Strict comparisons, equality, conditional branch types, and range cutoffs/results still reject mixed ratio/money and cross-currency operands in `formula.test.mjs`.
- General columnar operator tests, including `MAX preserves units, broadcasts across worlds and propagates nulls`, remain green in the full `yarn test` run.

## Browser and replay evidence

### Browser journey (Structured and Text)

`tests/browser/world-formula-03.spec.ts::chains generated Attainment money into Quota * Attainment in Structured and Text and replays worlds` passed. It verifies in Chromium:

1. A generated `Draw` ratio column (`0.25`–`0.75` uniform) is created on a table with USD `Quota`, `Quota 2`, EUR `Euro`, ratio `Denom`, and a null quota row.
2. Creating `Attainment` with `[Draw] * [Quota]` in Structured mode shows `money (USD)` and exact preview values; Apply writes exact grid values including the null row.
3. Creating `Amplified` with `[Quota] * [Attainment]` in Structured mode is accepted (money × money, same currency), shows `money (USD)`, and writes exact grid values.
4. Reopening the saved `Amplified` calculation in Text mode shows `[Quota] * [Attainment]` with no formula diagnostics and the same preview type/values.
5. Editing that Text draft to nested `MIN(MAX([Quota], [Attainment]), [Quota 2])` produces no diagnostics, shows `money (USD)` with exact preview values including nulls, and switching back to Structured displays `MIN((MAX([Quota], [Attainment])), [Quota 2])` without changing the saved draft.
6. Running 3 worlds with batch size 2, opening World replay, confirming the last world (index 2) reports `From completed batch`, clicking `Replay world` reports `From world replay` with identical output, then selecting World index 0 replays a different world output containing `null`.

### Replay evidence in affected browser suites

The same 51-test run also passed the existing captured-replay journeys:

- `formula-preview-16.spec.ts::formula-aware world preview renders, reuses pages, and replays after a global edit`
- `world-formula-03.spec.ts::generated draws are formula inputs in the picker, live preview and regular table` (redraw plus captured replay after an authoring edit)
- `world-preview-0e.spec.ts::sort rows authors a stable revision and replays generated values in committed order`
- `world-preview-0e.spec.ts::a variable edit switches to the draft and the captured table still replays`
- `world-preview-0e.spec.ts::a tiled run preserves sorted summaries and replay across batch sizes`
- `active-draw-03.spec.ts` (active draw in the regular table and scoped redraw)

### Unit simulation/replay evidence

`tests/unit/world-formula.test.mjs::relaxed attainment formulas match active draw, sized simulation and captured replay across worlds` verifies:

- Active draw snapshot row values equal the reference world-0 recalculation for `Attainment`, `Amplified`, `RatioOut` (USD because money ÷ ratio), and `RatioShare` (ratio because ratio ÷ money), including the null quota row.
- A 4-world simulation with batch size 2 and a rerun with batch size 1 produce the same final-world summary.
- Replay of worlds 0 and 1 matches the direct value summaries, including null rows. The direct executor references attribute the `division-by-zero` warning to `ratioOut`.
- Generated columns remain ratio columns; the derived `Attainment` and `Amplified` columns are money USD and world-varying.

## Performance reported by the implementer

The Calculated column type/unit check runs once in `prepareFormula` before the row loop. No per-row index, map, or allocation was added to evaluation; every row/world reuses the prepared `EvalNode` tree and existing row/world buffers. The new `MIN`/`MAX` branch is a direct arithmetic comparison in the prepared tree.

### Existing world-formula benchmark

```sh
node --experimental-strip-types scripts/benchmark-world-formula-stage2.mjs
```

Observed:

```json
{"command":"scripts/benchmark-world-formula-stage2.mjs","node":"v26.7.0","rows":10000,"worlds":8,"trials":5,"warmup":1,"executeMedianMs":22.38741699999997,"executeMinMs":21.916750000000008,"executeMaxMs":23.517667000000017,"peakBytes":2160000,"worldColumns":["draw","value","perUnit"],"verifiedRowWorldPairs":80000}
```

### New relaxed attainment/extrema workload

An inline Node benchmark (no repository file created) built 10,000 rows × 8 worlds with `Attainment = Draw * Quota`, `Amplified = Quota * Attainment`, `Share = Attainment / Quota`, and `Floor = MIN(Quota, Amplified)`. It ran one warm-up and five measured trials, verified all 80,000 row/world pairs, and observed:

```json
{"rows":10000,"worlds":8,"trials":5,"warmup":1,"executeMedianMs":32.246375,"executeMinMs":30.79670900000002,"executeMaxMs":32.458290999999974,"peakBytes":3600000,"verifiedRowWorldPairs":80000}
```

This is an absolute measurement of the new (previously rejected) expression family; it has no pre-change baseline because the formula was invalid before this prompt. No new persistent per-row index was needed because type inference is already resolved before execution; the runtime work stays proportional to rows × worlds × nodes.

## Remaining limitations

- The implementation run reported 270 Node tests and 51 targeted Chromium tests. The independent review uses affected tests only.
- The new relaxed workload has no direct pre-prompt baseline because the formula was rejected before this change. The inline workload is an implementer-reported absolute measurement.
- Generator parameter editing remains in the Inspector through `GeneratorEditor` and `GenerateColumnInspector`.
- Prompts 02 (explicit `CONVERT` and grouped choices), 03 (Group by min/max), and 04 (Inspector resize) remain unimplemented.

## Independent review

The shared arithmetic rule agrees with the prompt in both operand orders. Formula and legacy calculation tests assert exact values and output units. The strict comparison, cutoff and branch rules and the general columnar arithmetic stay intact. Production changes contain no test-only hooks, fixture branches, or environment switches.

- Text autocomplete previously offered every matching name, including incompatible currencies in a typed arithmetic operand. It now uses the same compatibility predicate as Structured pickers when the surrounding arithmetic slot can be resolved. When an incomplete formula leaves the slot undetermined, name completion remains available.
- The Structured guidance now mentions ratio columns alongside same-currency money. Extrema can be wrapped from the keyboard with `MIN` and `MAX`. Wrap availability checks the candidate with normal formula preparation and the parent slot's expected type.
- The incoming browser journey filled formulas through Text and then switched editors. The revised journey builds both Attainment and Amplified with Structured pickers and the operation chooser, asserts exact grid and preview values, reopens Amplified in Text, and verifies filtered completions and the nested extrema round trip. Clipboard coverage checks a pasted extremum's value tag and canonical copy text.
- The incoming world test compared worker summaries and checked warnings on single-world references. The strengthened test compares actual batched execution with two distinct checked single-world executions for exact values, nulls, stable row keys, units and warning attribution. Worker replay and completed-run summaries expose values and row counts, so warning and unit parity are verified at execution level, before summarization.
- The formula contract now states ordered division explicitly and lists extrema in the call syntax. Tests replacing old arithmetic rejections retain negative cases for cross-currency money and mixed extrema.

### Affected checks

Node v26.7.0, Yarn 1.22.22, and local Chrome. Typecheck, production build, and the diff check passed. The affected suites passed 129 Node tests and 51 Chromium tests (1.1 minutes). The initial Chromium run caught a test interaction where the completion popup intercepted an editor click. The test now closes the popup before replacing the draft.

```sh
yarn typecheck
yarn build
node --experimental-strip-types --test tests/unit/{active-draw,calculated-column,columnar,formula-canvas,formula-guidance,formula-integration,formula-preview,formula-values,formula,operator-conformance,table-graph,world-formula}.test.mjs
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' yarn test:browser --workers=1 \
  tests/browser/{formula-keyboard-07,world-formula-03,formula-guidance-07,formula-editor-07,calculated-column-12,expression-preview-03,formula-canvas-03,formula-preview-16,active-draw-03,world-preview-0e,add-columns-06,operator-inspector-0a,group-by-06}.spec.ts
git diff --check
```

### Comparative performance

| Workload and metric | Frozen cumulative baseline | Pre-prompt `dfc1c6d` | Reviewed working tree |
| --- | ---: | ---: | ---: |
| World-formula execution, median (range of process medians) | — | 21.51 ms (21.09–21.90) | 21.31 ms (21.21–21.56) |
| World-formula tracked peak backing | — | 2,160,000 B | 2,160,000 B |
| Fixture A warm handler, median (range of process medians) | 15.39 ms (14.88–16.49) | 16.15 ms (15.37–16.27) | 16.30 ms (15.57–16.42) |
| Fixture A peak charged backing | 1,329,408 B | 9,042 B | 9,042 B |

For the existing 10,000-row × 8-world formula benchmark, alternate `scripts/benchmark-world-formula-stage2.mjs` between a `git archive dfc1c6d src scripts` extraction and the working tree. The review ran three fresh processes per build with the default warmup and five trials per process. Each warmup verified all 80,000 row/world pairs. One working-tree trial took 68.01 ms and its process median stayed within the baseline range.

For Fixture A (64 rows, 1,537 worlds, batch size 768), use the [existing reproduction procedure](../261230_16-memory_perf/04-progress.md#reproduce) for `A-primary` and the oracle from `21249a5`. Include `dfc1c6d` alongside the frozen cumulative baseline `aef1523` and the working tree. The review used three fresh processes per build, reversed build order in the second round, and set `ARENA_BENCH_RUNS=5`. All nine runs matched the oracle and replay.

The reviewed code retains the existing **147.0× reduction in Fixture A's charged peak backing** against the cumulative baseline. Measured warm timings overlap. The 100× full-path speed and whole-browser memory targets remain open. This review measured executor backing and handler timing and did not repeat the previous whole-browser footprint study.
