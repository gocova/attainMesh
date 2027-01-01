# Prompt 02 progress · Add explicit currency conversion and group formula choices

[Prompt 02 source](02-convert-and-operator-choices.md) · [Relaxed arithmetic and Inspector usability](README.md)

## Status

Prompt 02 is implemented in the working tree against `ebb6afb`. Prompts 03–04 remain pending. The [independent review](#independent-review) records the corrections, affected checks, and comparative performance.

## Plan (saved before changes)

### Scope and constraints

- Add `CONVERT(amount, rate, "EUR")` to the formula engine and both Structured and Text editors.
- `amount` must infer as money; `rate` must infer as ratio; the target is a fixed three-uppercase-letter currency code on the conversion node.
- Preserve Prompt 01 arithmetic/extrema rules, all existing formula limits, ID-based references, payload version 1 compatibility, null propagation, warnings, lazy branches, active-draw behavior, and world preview/simulation/replay behavior.
- Group every Structured-mode operation choice by one shared purpose mapping using `Arithmetic`, `Numeric functions`, `Currency`, `Comparisons`, and `Logic`. Keep search, keyboard navigation, focus restoration, disabled reasons, and accessible group names.
- If Text mode presents function/operation suggestions, use the same category mapping; do not create a separate category list.
- Keep general columnar operator unit behavior unchanged.
- Generator parameter editing remains in the Inspector through `GeneratorEditor` and `GenerateColumnInspector`.
- Do not add test-only production code or delete files created by this work.
- Skip bundle sizing for this stage.
- Use indexes or row-index maps only where applicable; `CONVERT` type checking is resolved once during preparation and evaluation reuses the prepared tree without per-row allocation.

### Planned implementation steps

1. Extend the formula AST with a conversion node carrying `amount`, `rate`, and `currency`; extend all expression traversal helpers, dependency gathering, canonical equality, payload validation, limits, formatting, and tracing.
2. Add parser/binder support for `CONVERT(amount, rate, "EUR")` with arity, quoted-currency, invalid-currency, and dynamic-target diagnostics carrying argument spans.
3. Add preparation type checking (`amount` money, `rate` ratio, output money in target currency) and evaluation: null amount/rate propagation, strictly positive finite rate check with `numeric-domain`, non-finite product check with `non-finite`, lazy branch behavior, and trace values.
4. Add shared operation categories and operation metadata for all unary/binary operations plus `CONVERT`; group the Structured searchable operator chooser, wrap/insert menu, and operation help.
5. Add Structured editing for conversion amount, rate (Column/Global/Fixed choices through the existing leaf editor), fixed target currency input, source-to-target direction, inferred output currency, nested conversion paths, copy/paste, and reopen.
6. Add Text mode support and structured/text round trips; if function suggestions are added or exposed, group them with the same category mapping.
7. Add unit and browser coverage for fixed/global/column rates, nested conversion, invalid arguments, null amount/rate, zero/negative rates, overflow, lazy branches, converted EUR plus EUR vs USD, generated/world-varying rates, stable row identity after sort/filter, active draw, preview, simulation, captured replay across two worlds and batch sizes, and captured global-rate replay after draft changes.
8. Update active docs and this progress ledger with exact commands, outputs, browser/replay evidence, performance evidence, and limitations.

### Verification plan

```sh
yarn typecheck
yarn test
yarn build
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' yarn test:browser --workers=1 \
  tests/browser/formula-guidance-07.spec.ts tests/browser/formula-editor-07.spec.ts \
  tests/browser/calculated-column-12.spec.ts tests/browser/world-formula-03.spec.ts \
  tests/browser/expression-preview-03.spec.ts tests/browser/formula-canvas-03.spec.ts \
  tests/browser/formula-keyboard-07.spec.ts tests/browser/formula-preview-16.spec.ts \
  tests/browser/active-draw-03.spec.ts tests/browser/world-preview-0e.spec.ts
git diff --check
```

## Checklist

- [x] Conversion AST, parser, binder, validation, canonical formatting/equality, dependencies, and payload compatibility.
- [x] Conversion preparation and evaluation with null/warning/lazy/tracing semantics.
- [x] Shared operation category mapping and grouped Structured operator choices, wrap/insert menu, and help.
- [x] Structured conversion editor with money amount, ratio rate, target currency, direction, inferred type, nested navigation, copy/paste, and reopen.
- [x] Text mode conversion authoring, completion/diagnostics, and round-trip with draft preservation.
- [x] Unit tests for conversion and grouping.
- [x] Browser tests for conversion and grouped choices.
- [x] Browser and replay evidence across two worlds and batch sizes, including captured global-rate replay after draft edit.
- [x] Typecheck, full unit suite, build, affected Chromium suites, and diff check passed.
- [x] Docs and stage ledger updated.
- [x] Generator parameter editing remains in the Inspector (`GeneratorEditor` / `GenerateColumnInspector`).
- [ ] Bundle sizing — intentionally skipped for this stage.
- [ ] Prompts 03–04 — not started.

## Actual changes

### Production code

- **`src/model/formula-types.ts`**
  - Added `FormulaConvert { kind: 'convert'; amount; rate; currency }` and included it in `FormulaExpression`. Payload version remains `1`.
- **`src/core/formula.ts`**
  - Added raw conversion nodes and `CONVERT(amount, rate, "EUR")` parsing. Arity errors, missing/non-literal target, and invalid currency codes produce spans and specific messages.
  - Binding, payload validation (`kind`, `amount`, `rate`, `currency` only, valid three-letter uppercase target), canonical equality, dependency gathering, node/depth limits, and canonical formatting all handle conversions.
  - Preparation requires a money amount and a ratio rate and outputs money in the target currency. Evaluation multiplies the amount by the rate once, skips the rate for a null amount, reports `numeric-domain` for zero and negative rates, and uses the existing `non-finite` warning path for invalid column reads and overflow. The trace records the conversion and its evaluated children.
- **`src/ui/formula-operation-groups.ts`** (new)
  - One shared category map: `Arithmetic`, `Numeric functions`, `Currency`, `Comparisons`, `Logic`.
  - Shared operation items include all unary/binary operations plus `CONVERT` (label `Convert currency`, category `Currency`) and a `groupFormulaOperations` helper that omits empty groups.
- **`src/ui/formula-guidance.ts`**
  - Added the any-money expectation (`'money'`), `CONVERT` operation example, conversion traversal for diagnostics, conversion-specific corrections, and the shared operation-name type.
- **`src/ui/formula-canvas.ts`**
  - Structured formatting renders `CONVERT(amount, rate, "EUR")`; `isCompositeFormula`, node paths (`amount`, `rate`), containment, and immutable replacement traverse conversions.
- **`src/ui/calculated-column-inspector.tsx`**
  - Added `defaultConvert` and `candidateForOperation`, allowing conversion to be inserted, replaced, wrapped, and switched to/from unary/binary operations.
  - Structured conversion group shows a live source-to-target direction and inferred output currency (for example `USD → EUR · Output: money (EUR)`), a money Amount slot, the `CONVERT` operation row, a ratio Rate slot (column, global, or fixed choices through the existing leaf editor), and a fixed target currency input with validation.
  - Searchable operator chooser is grouped by category with accessible group names; wrap/insert and help lists use the same groups. Empty groups disappear under search; invalid operations remain listed disabled with reasons.
  - Restored operator focus when choosing `CONVERT` changes the node shape.
- **`src/ui/style.css`**
  - Added conversion direction and operation group styles.

### Tests

- **`tests/unit/formula.test.mjs`**: added `CONVERT` coverage for fixed/global/column rates, nested conversions, EUR addition, payload/equality/dependencies, invalid target and amount/rate diagnostics, null propagation, skipped rate reads, zero/negative-rate and overflow warnings, lazy branches, and percentage globals.
- **`tests/unit/calculated-column.test.mjs`**: added saved `CONVERT` payload persistence, target currency metadata, replay equality, and invalid amount/rate/target rejection.
- **`tests/unit/world-formula.test.mjs`**: added generated ratio-rate `CONVERT`, invariant global-rate `CONVERT`, EUR composition (`addedEur`), sorted stable row keys, selected-row trace equality, active-draw equality, table preview, simulation at 4 worlds with batch sizes 2 and 1, captured replay across worlds 0 and 1, `numeric-domain` warning attribution, and null rows.
- **`tests/unit/formula-guidance.test.mjs`**: added any-money expectation text, `CONVERT` example, category coverage/order/omission of empty groups.
- **`tests/unit/formula-canvas.test.mjs`**: added conversion formatting, composite status, path resolution, containment, and immutable replacement.
- **`tests/browser/calculated-column-12.spec.ts`**: added fixed/global/column rate authoring and application in Structured and Text, structured/text mode switch mid-draft, target-direction display, EUR+EUR success, USD+EUR failure, saved formula reopen, and Text copy/paste of `CONVERT([quota], 0.5, "EUR")`.
- **`tests/browser/formula-guidance-07.spec.ts`**: added grouped operation test with all five accessible group names, search pruning empty groups, disabled reasons, keyboard selection, operator focus, conversion direction, target currency validation, and Apply blocking.
- **`tests/browser/world-formula-03.spec.ts`**: added generated ratio-rate conversion, preview/grid assertions including nulls, Text reopen, and 3-world simulation/replay comparison across world index 2 (completed batch) and world index 0 (fresh replay).
- **`tests/browser/formula-preview-16.spec.ts`**: added captured global-rate `CONVERT` replay after changing the draft Factor from `0.5` to `1`, proving the captured run keeps `0.5`.
- **`tests/browser/formula-helpers.ts`**: added the `CONVERT` operation label.

### Documentation

- **`docs/impl/261230_12/formula-contract.md`**: documented the Convert node, `CONVERT` type rule, warning behavior, and canonical syntax.
- **`docs/implementation-tracker.md`**: added the Set `270101_03` Prompt 02 completion entry.
- **`docs/impl/270101_03-relaxed_arithmetic/02-progress.md`**: this plan, checklist, verification, browser/replay, performance, and limitations record.

## Implementation run

Environment: Node `v26.7.0`, Yarn `1.22.22`, local Chromium.

### Exact commands and observed results

```sh
yarn typecheck
```
Observed: `tsc --noEmit` succeeded (`Done in 2.76s`).

```sh
yarn test
```
Observed: `tests 275`, `pass 275`, `fail 0`, `cancelled 0`, `skipped 0`, `duration_ms 2198.013167`.

```sh
yarn build
```
Observed: Vite production build succeeded (`✓ built in 291ms`, `Done in 0.56s`).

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
Observed: `55 passed (1.2m)`.

```sh
git diff --check
```
Observed: no output, exit status `0`.

### Behavior verification summary

- `CONVERT` requires money amount and ratio rate; ratio amount and text/boolean/money rates are rejected with operand-specific diagnostics; dynamic/invalid targets have source spans.
- Output type is money in the target currency for every valid input schema.
- Zero/negative rates produce null with `numeric-domain`; overflow produces null with `non-finite`; null amount/rate propagates; skipped branches do not warn.
- Adding converted EUR to EUR succeeds; adding USD quota directly to EUR fails with `incompatible units or currencies`.
- The operation chooser, Wrap menu, and help share the category map. Slot validation and reference completion use type expectations. Text completion offers column and global references.
- General columnar operator behavior remains covered by the full `yarn test` run (including `MAX preserves units, broadcasts across worlds and propagates nulls` and operator conformance).

## Browser and replay evidence

### Structured and Text editor evidence

`tests/browser/calculated-column-12.spec.ts::authors fixed, global and column rate conversions in Structured and Text and applies them` passed:

- Fixed rate: replaced `[quota] * [score]` with `CONVERT` via the grouped searchable chooser, set the rate to fixed `0.5` through Structured controls, previewed `money (EUR)` with exact values, and applied to the grid.
- Global rate: authored `CONVERT([quota], {global_ratio}, "EUR")` in Text mode, switched back to Structured mid-draft, verified direction/output/type and preview values, and applied.
- Column rate: authored `CONVERT([quota], [score], "EUR")` in Structured and applied.
- Reopened the saved fixed-rate calculation in Text, copied and pasted the formula (`CONVERT([quota], 0.5, "EUR")`), verified EUR+EUR succeeds and direct USD+EUR fails with Apply disabled.

`tests/browser/formula-guidance-07.spec.ts::groups operation choices by purpose with accessible names, search pruning, disabled reasons, and keyboard selection` passed:

- All five categories render as accessible named groups.
- Searching `Convert` leaves only the Currency group and one enabled option with the canonical example.
- Keyboard Enter selects `CONVERT`, focuses the `CONVERT · Operation` token, and displays `USD → EUR · Output: money (EUR)`.
- Invalid target `US` marks the input invalid and disables Apply; `GBP` updates the direction to `USD → GBP · Output: money (GBP)`.
- Searching `Square` keeps the disabled reason `Square requires a ratio operand.`.

### World preview, simulation, and replay evidence

`tests/browser/world-formula-03.spec.ts::converts money with a generated ratio rate and replays worlds` passed:

- Created generated ratio `Draw`; authored `Converted = CONVERT([Quota], [Draw], "EUR")` and `Added EUR = CONVERT([Quota], [Draw], "EUR") + MONEY(10, "EUR")`.
- Verified preview and grid values, including the null quota row, and reopened `Added EUR` in Text mode with preserved `EUR` target.
- Ran 3 worlds at batch size 2; World replay world index 2 produced `From completed batch`; `Replay world` matched it exactly; world index 0 replayed a distinct world output containing `null`.

`tests/browser/formula-preview-16.spec.ts::captured global rate replay keeps the original CONVERT rate after the draft global changes` passed:

- Ran 4 worlds at batch size 2 with `CONVERT([Expected] * MONEY(100, "USD"), {Factor}, "EUR")` at `Factor = 0.5`; completed preview showed `100, 200, 300` for the first three rows.
- Changed draft `Factor` to `1`; draft preview recalculated to `200, 400, 600`.
- `Replay captured table` still produced `100, 200, 300`, proving the captured rate is preserved.

Additional replay suites in the same 55-test run passed: `formula-preview-16` (completed-run world preview/replay), `world-preview-0e` (captured table after variable edit and tiled batch-size replay), `active-draw-03` (active draw and redraw), `world-formula-03` (Attainment money chain replay), and all formula editor/guidance/keyboard/canvas/expression-preview suites.

### Unit simulation/replay evidence

`tests/unit/world-formula.test.mjs::CONVERT with a generated ratio rate matches trace, active draw, simulation and captured replay` verifies:

- Sorted row order is `row-2, row-1, row-0`; active-draw snapshot equals world-0 checked recalculation and the selected-row `evaluateFormulaForRow` trace, including its amount/rate trace entries.
- `converted` is money `EUR` and world-varying, `convertedUsd` is money `USD` and invariant with `formulaVariables` binding `share`, `convertedByDenom` is money `JPY` with one `numeric-domain` warning row, and `addedEur` is money `EUR` and world-varying.
- A 4-world simulation (batch size 2) and batch size 1 run agree on the final-world summary.
- For worlds 0 and 1, table-preview pages, simulation replays, and direct checked execution agree on values, nulls, and warning count/message.

## Performance

`CONVERT` type/currency checks happen once during `prepareFormula`; evaluation walks the prepared `EvalNode` tree and uses direct numeric multiplication. No per-row index, map, or allocation was introduced. Existing stable row/world identities and prepared-tree reuse cover preview, simulation, and replay.

### Inline `CONVERT` benchmark

10,000 rows × 8 worlds with `Draw` uniform, `Converted = CONVERT([Quota], [Draw], "EUR")`, `Global converted = CONVERT([Quota], {share}, "GBP")`, and `Added = Converted + MONEY(10, "EUR")`; one warm-up and five measured trials, verifying all 80,000 row/world pairs:

```json
{"rows":10000,"worlds":8,"trials":5,"warmup":1,"executeMedianMs":22.093250000000012,"executeMinMs":21.005832999999996,"executeMaxMs":25.783874999999966,"peakBytes":2160000,"verifiedRowWorldPairs":80000}
```

### Existing world-formula benchmark

```sh
node --experimental-strip-types scripts/benchmark-world-formula-stage2.mjs
```

Observed:

```json
{"command":"scripts/benchmark-world-formula-stage2.mjs","node":"v26.7.0","rows":10000,"worlds":8,"trials":5,"warmup":1,"executeMedianMs":24.936125000000004,"executeMinMs":23.676125000000013,"executeMaxMs":25.29608299999998,"peakBytes":2160000,"worldColumns":["draw","value","perUnit"],"verifiedRowWorldPairs":80000}
```

## Remaining limitations

- Bundle sizing was skipped as instructed.
- Only the 55 affected Chromium tests were run; the full Playwright suite was not run. All 275 Node tests passed.
- Text mode has no function/operation suggestion list in this repository, so the shared categories are applied to the Structured searchable chooser, wrap/insert menu, and help list; no Text suggestion surface existed to group.
- Conditional and Range remain separate modes rather than items in the operation chooser; the `Logic` group contains `NOT`, `AND`, and `OR`, with no separate Decision group needed in the current lists.
- Generator parameter editing remains in the Inspector through `GeneratorEditor` and `GenerateColumnInspector`.
- Prompts 03 (Group by minimum/maximum) and 04 (Inspector resize) remain unimplemented.
- Nothing was committed.

## Independent review

- The conversion contract is implemented in both editors. Fixed, percentage-global, and column rates round-trip through saved payloads. The formula contract records multiplier direction, stored fractions, nulls, and warning attribution. Invalid numeric column input still goes through the existing `non-finite` guard. The `numeric-domain` warning applies to finite zero or negative rates.
- The incoming keyboard wrap shared the operation replacement implementation and could drop operands when wrapping a composite expression. Wrapping now preserves the entire selected expression. Enter and Arrow Down follow the displayed group order, operator focus stays inside the active canvas after a shape change, and the Wrap menu explains disabled choices. An invalid target clears the direction display until corrected.
- Text reference completion filters a resolvable conversion amount to money and its rate to ratio. Text still offers column and global references. The shared operation categories appear in the Structured chooser, Wrap menu, and formula help. Conditional and Range are separate mode tabs.
- The original browser case mixed which rate sources it authored in each mode. The revised case applies every source in both modes, selects the Structured global through its Rate control, and checks saved Text, currency, exact grid values, and nulls. The world test compares exact batched values with preview and captured replay for two distinct worlds, with stable row keys, currency metadata, and attributed warning parity before worker summarization.
- The production diff contains no test-only code. Browser fixtures and probes live under `tests/`. Generator parameter editing remains in the Inspector.

### Affected checks

Node v26.7.0, Yarn 1.22.22, and local Chromium. Typecheck, production build, the diff check, 82 affected Node tests, and 47 affected Chromium tests passed. Chromium exercised the built app through the local Vite preview server.

```sh
yarn typecheck
yarn build
node --experimental-strip-types --test tests/unit/{active-draw,calculated-column,formula-canvas,formula-guidance,formula-integration,formula-preview,formula-values,formula,table-graph,world-formula}.test.mjs
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' yarn test:browser --workers=1 \
  tests/browser/{calculated-column-12,formula-guidance-07,formula-editor-07,formula-preview-16,world-formula-03,expression-preview-03,formula-canvas-03,formula-keyboard-07,active-draw-03,world-preview-0e}.spec.ts
git diff --check
```

### Comparative performance

| Workload and metric | Frozen baseline `aef1523` | Pre-prompt `ebb6afb` | Reviewed working tree |
| --- | ---: | ---: | ---: |
| Existing world-formula executor median (range of process medians) | — | 21.74 ms (21.38–21.86) | 21.74 ms (21.25–21.88) |
| Existing world-formula tracked peak backing | — | 2,160,000 B | 2,160,000 B |
| Equivalent `CONVERT` workload median (range of process medians) | — | — | 20.14 ms (20.07–20.58) |
| Equivalent `CONVERT` workload tracked peak backing | — | — | 2,160,000 B |
| Fixture A warm handler median (range of process medians) | 15.05 ms (14.79–15.34) | 15.38 ms (15.14–15.64) | 15.60 ms (15.09–16.03) |
| Fixture A peak charged backing | 1,329,408 B | 9,042 B | 9,042 B |

Run `node --experimental-strip-types scripts/benchmark-world-formula-stage2.mjs` from the working tree and an extraction of `git archive ebb6afb src scripts`. For the conversion comparison, copy the script temporarily, replace the `value` expression with `{ kind: 'convert', amount: column('quota'), rate: column('draw'), currency: 'EUR' }`, and expect `EUR` for both `value` and `perUnit`. The generated rate stays in the positive range, so the existing value oracle also checks conversion. Each warmup checked 80,000 row/world pairs. Each build ran in three fresh processes with five measured trials per process. Build order reversed in round two. One conversion trial took 68.43 ms.

For Fixture A, use the [A-primary reproduction procedure](../261230_16-memory_perf/04-progress.md#reproduce) with the oracle from `21249a5`, including `ebb6afb` alongside `aef1523` and the working tree. The three processes per build each used `ARENA_BENCH_RUNS=5` and batch size 768. All nine comparison processes matched the oracle and captured replay.

Fixture A retains the existing **147.0× reduction in peak charged backing** against `aef1523`. Warm handler timings overlap, and the world-formula control is unchanged at the reported precision. The **100× full-path speed and whole-browser memory targets remain open**. These checks measure executor time, worker handler time, and tracked backing. Whole-browser footprint and bundle size were outside the review measurements.
