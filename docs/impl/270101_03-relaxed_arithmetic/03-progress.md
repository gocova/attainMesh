# Prompt 03 progress · Add Group by minimum and maximum

[Prompt 03 source](03-group-by-extrema.md) · [Relaxed arithmetic and Inspector usability](README.md)

## Status

Implemented and independently reviewed in the working tree against Prompt 02 commit `a9952a7`. Prompt 04 remains pending. The original implementation report is preserved below, followed by the [independent review](#independent-review).

## Plan (saved before changes)

### Scope and constraints

- Add `min` and `max` aggregation operations to the Group by command contract, schema inference, grouped evaluation, and preview/replay paths.
- Expose Minimum and Maximum in both Group by entry points:
  - the Inspector group editor in `src/ui/group-inspector.tsx`;
  - the inline table Group by editor in `src/ui/table.tsx`.
- Reuse shared operation labels and numeric-measure eligibility between both editors.
- Each extremum consumes one ratio or money column and preserves its type and currency.
- Skip null values inside each group; emit null for an all-null group.
- Initialize a minimum/maximum from the group’s first non-null value so positive-only minima and negative-only maxima are correct; compute in the existing single pass without sorting or accumulating group input values.
- Keep existing Row count, Sum, and Average results, grouping keys/order, stable aggregation IDs, preview/export behavior, and the current world-varying Group by eligibility boundary.
- Preserve Prompt 01/02 work, existing payload readability, and all unrelated behavior.
- Generator parameter editing remains in the Inspector through `GeneratorEditor` and `GenerateColumnInspector`.
- Keep test code outside production and preserve the files created for this prompt. Skip bundle sizing and leave the changes uncommitted.

### Planned implementation steps

1. Define a shared aggregate operation type (`count | sum | average | min | max`) and update `TableCommand` plus any command equality/cloning paths.
2. Update `describeTableCommand` validation and schema inference so `min`/`max` require a numeric column and preserve ratio/money type and currency.
3. Extend the single-pass grouped evaluation bucket state with per-aggregate extrema initialized from the first non-null value, skipping nulls and returning null for all-null groups.
4. Add shared Group by labels and numeric measure eligibility for an UI module used by both `group-inspector.tsx` and `table.tsx`; add Minimum and Maximum options to both function selectors.
5. Extend `tests/unit/group-by.test.mjs` with multiple groups, ratio and money measures, nulls, all-null groups, positive-only minima, negative-only maxima, ties, empty input, invalid measure reference/type, mixed aggregates in one command, export and lineage replay.
6. Extend `tests/browser/group-by-06.spec.ts` to author Minimum and Maximum in both entry points, preview/apply/reopen/edit, verify committed and exported values, and confirm existing aggregations still open and recalculate.
7. Run typecheck, full unit tests, build, affected browser suites, and diff check; record exact outputs and any gaps in this ledger.

### Verification plan

```sh
yarn typecheck
yarn test
yarn build
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' yarn test:browser --workers=1 \
  tests/browser/group-by-06.spec.ts tests/browser/operator-inspector-0a.spec.ts \
  tests/browser/calculated-column-12.spec.ts tests/browser/world-formula-03.spec.ts \
  tests/browser/formula-guidance-07.spec.ts tests/browser/formula-preview-16.spec.ts \
  tests/browser/active-draw-03.spec.ts tests/browser/world-preview-0e.spec.ts
git diff --check
```

## Checklist

- [x] Shared aggregate operation contract includes `min` and `max`.
- [x] Schema inference preserves ratio/money type and currency for extrema.
- [x] Single-pass evaluation skips nulls, handles all-null groups, positive-only minima, negative-only maxima, and ties.
- [x] Both Group by editors use shared labels and measure eligibility.
- [x] Inspector editor previews, applies, reopens, and edits Minimum/Maximum.
- [x] Inline table editor previews, applies, reopens, and edits Minimum/Maximum.
- [x] Existing Row count, Sum, and Average behavior preserved.
- [x] Unit tests extended.
- [x] Browser tests extended with preview/apply/export/reopen/edit evidence.
- [x] Typecheck, full unit tests, build, affected Chromium suites, and diff check passed.
- [x] Docs and stage ledger updated.
- [x] Generator parameter editing remains in the Inspector (`GeneratorEditor` / `GenerateColumnInspector`).
- [ ] Bundle sizing — intentionally skipped for this stage.
- [ ] Prompt 04 — not started.

## Initial implementation

### Production code

- **`src/model/table.ts`**
  - Added and exported:
    - `GroupByAggregateOperation = 'count' | 'sum' | 'average' | 'min' | 'max'`
    - `GroupByAggregate`
    - `GroupByCommand`
  - `TableCommand` now uses `GroupByCommand`.
  - `describeTableCommand` accepts `min`/`max`, requires a ratio or money measure, and emits ratio or money/currency output using the existing schema branch.
  - `applyTableCommand` grouped execution keeps the existing `Map` bucket index and single pass. Each aggregate bucket retains an `extreme` value: the first non-null group value initializes it, later values compare without sorting or collecting group values, nulls are skipped, and `count === 0` emits null. Sum/Average accumulation and overflow scaling are unchanged.
- **`src/ui/group-by-options.ts`** (new)
  - Shared `groupByOperationOptions` labels (`Row count`, `Sum`, `Average`, `Minimum`, `Maximum`).
  - Shared `groupByMeasureColumns` filter for ratio/money measures.
- **`src/ui/group-inspector.tsx`**
  - Uses the shared aggregate types, shared operation labels, and shared numeric-measure eligibility.
- **`src/ui/table.tsx`**
  - Uses the shared operation labels and numeric-measure eligibility in the inline Group by editor.

### Tests

- **`tests/unit/group-by.test.mjs`**
  - Added hand-calculated coverage for multiple groups with ratio and money measures, nulls, all-null groups, all-positive minima, all-negative maxima, ties, zero values, stable group order, output type/currency, export CSV, lineage replay, empty input, invalid measure references/types, invalid operations, and the existing world-varying table boundary.
- **`tests/browser/group-by-06.spec.ts`**
  - Added a browser journey that authors `Rows`, `Ratio minimum`, `Ratio maximum`, `Money minimum`, and `Money maximum` in the Inspector; checks preview, committed grid values, and exported CSV; reopens the Inspector grouping and adds `Ratio average`; then reopens the inline table editor, changes `Ratio average` to `Ratio minimum` (`Ratio floor`), checks inline preview, applies, verifies grid values, and exports again.
- **`tests/fixtures/operator-conformance.mjs`**
  - Extended the `table.group-by` conformance fixture to include Minimum and Maximum and verify output schema and values.

### Documentation

- **`docs/impl/OPERATOR-LIFECYCLE-261227.md`**
  - Updated the `table.group-by` contract to include Minimum/Maximum, unit/currency preservation, null skipping, all-null groups, first-value initialization, and single-pass execution.
- **`docs/implementation-tracker.md`**
  - Added the Set `270101_03` Prompt 03 completion entry.
- **`docs/impl/270101_03-relaxed_arithmetic/03-progress.md`**
  - This plan, checklist, verification, browser/replay evidence, performance, and limitations record.

## Initial verification report

Environment: Node `v26.7.0`, Yarn `1.22.22`, local Chromium.

### Exact commands and observed results

```sh
yarn typecheck
```
Observed: `tsc --noEmit` succeeded (`Done in 2.31s`).

```sh
yarn test
```
Observed: `tests 276`, `pass 276`, `fail 0`, `cancelled 0`, `skipped 0`, `duration_ms 2106.494667`.

```sh
yarn build
```
Observed: Vite production build succeeded (`✓ built in 184ms`, `Done in 0.46s`).

```sh
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' yarn test:browser --workers=1 \
  tests/browser/group-by-06.spec.ts tests/browser/operator-inspector-0a.spec.ts \
  tests/browser/formula-guidance-07.spec.ts tests/browser/calculated-column-12.spec.ts \
  tests/browser/world-formula-03.spec.ts tests/browser/formula-editor-07.spec.ts \
  tests/browser/expression-preview-03.spec.ts tests/browser/formula-canvas-03.spec.ts \
  tests/browser/formula-keyboard-07.spec.ts tests/browser/formula-preview-16.spec.ts \
  tests/browser/active-draw-03.spec.ts tests/browser/world-preview-0e.spec.ts \
  tests/browser/table-transforms.spec.ts
```
Observed: `58 passed (1.2m)`.

```sh
git diff --check
```
Observed: no output, exit status `0`.

### Behavior verification summary

- `table.group-by` aggregate operations include `min` and `max`; both require a ratio or money column and preserve that type and money currency.
- Nulls are skipped per group; an all-null group returns null; first-non-null initialization handles positive-only minima and negative-only maxima; equal values and zero are preserved.
- All aggregates (count, sum, average, min, max) can be combined in one command and preserve group order and stable group keys.
- Empty input still returns the inferred schema with no rows.
- Existing world-varying table Group by rejection remains unchanged.
- The unit test checked committed values and lineage replay. The browser test checked preview, committed grid values, and selected CSV output.
- Existing Group by editor flows remain green (`group-by-06.spec.ts` has 3 passing tests including the prior two journeys).

## Browser and replay evidence

### New browser journey

`tests/browser/group-by-06.spec.ts::minimum and maximum preview, apply, export, reopen and edit through both Group by editors` passed:

- Imported a four-group table with ratio and money measures, nulls, an all-null group, positive-only ratio minima, negative-only money maxima, and ties.
- Inspector entry point: function options included `Row count`, `Sum`, `Average`, `Minimum`, `Maximum`; authored all five aggregates; preview showed every group, including null-only `C`; Apply committed the five output columns; grid and exported CSV matched the hand-calculated rows.
- Inspector revision: verified the aggregates in the form that stayed open after apply, added `Ratio average`, previewed the new column, and applied a sibling revision.
- Inline table entry point: opened `Group by configuration` through `Edit selected grouping`, verified existing `min`/`max` selections, changed the added aggregate to `Minimum` with label `Ratio floor`, verified `Grouping preview`, applied, verified grid values and final CSV header/values.
- Existing browser Group by journeys in the same suite (group preview/export/read-only descendants/sibling revision, and integrated source/filter/calculation/grouping revisions) also passed.

### Replay evidence

Unit lineage replay for the new extrema command is verified in `tests/unit/group-by.test.mjs::minimum and maximum preserve numeric types, skip nulls, and handle all-null groups`: the grouped output from `commitTableCommand` equals the output of `compileTableLineage` + `executeUnified`, with the same types, currencies, nulls, and row order. The operator conformance test `operator conformance: table.group-by` also passed with the extended min/max fixture. No world-varying Group by simulation/replay is added because the existing contract rejects Group by on tables containing world-varying columns; that boundary is asserted by the unit test.

## Initial performance report

The initial implementation used the existing `Map` group index and added an `extreme` field to every aggregate bucket. Extrema needed no input-value arrays or sorting.

Inline benchmark: 100,000 rows, 1,000 groups, 9 aggregates (count, sum, average, min, max for both ratio and money), one warm-up and five measured trials; output values were checked against independent group scans for sampled groups, including an all-null money group:

```json
{"rows":100000,"groups":1000,"aggregates":9,"trials":5,"warmup":1,"executeMedianMs":31.973208,"executeMinMs":27.46962499999998,"executeMaxMs":33.190083999999985,"outputRows":1000}
```

This benchmark had a single build and no memory measurement.

## Initial verification scope

- Bundle sizing was skipped as instructed.
- Only the 58 affected Chromium tests were run; the full Playwright suite was not run. All 276 Node tests passed.
- The benchmark measures elapsed time only; retained heap was not profiled.
- Generator parameter editing remains in the Inspector through `GeneratorEditor` and `GenerateColumnInspector`.
- Prompt 04 (Inspector resize) remains unimplemented.
- Nothing was committed.

## Independent review

- Minimum and Maximum use the existing numeric accumulator. The first non-null input seeds the value. Later values use the same numeric comparison as formula `MIN` and `MAX`, including mixed signed zeros. The unit test exercises both zero orders and checks lineage replay. Row count, Sum, and Average still have direct assertions alongside the new operations.
- The original Inspector test edited the form that stayed open after Apply. It now selects the source, verifies that the form closes, and reopens the saved Group by node from the graph. Both CSV exports are checked in full, including row order and the all-null group. The inline editor loads the saved extrema and previews and applies an operation change.
- The operator conformance fixture exercises extrema through the registered table operator. The lifecycle documentation covers type and currency preservation, nulls, single-pass evaluation, and signed-zero behavior. All changed production code serves the command, evaluator, or editor paths. Test fixtures and probes are outside `src/`.

### Affected checks

Typecheck, production build, diff check, 10 affected Node tests, and five affected Chromium tests passed. The browser checks used the production build served by Vite on loopback.

```sh
yarn typecheck
yarn build
node --experimental-strip-types --test tests/unit/group-by.test.mjs
node --experimental-strip-types --test \
  --test-name-pattern='operator conformance: table\.group-by|older revisions recover key visibility|join and lookup preserve the visibility|grouped|select, resize, remove, group' \
  tests/unit/{operator-conformance,table-graph,formula-integration,simulation,join-generated}.test.mjs
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' yarn test:browser --workers=1 --grep group \
  tests/browser/{group-by-06,operator-inspector-0a,table-transforms}.spec.ts
git diff --check
```

### Comparative performance

Each variant ran in five fresh Node v26.7.0 processes with five warm measurements per process. Build order reversed every other round. Times show the median of process medians and their range. Peak backing counts the simulation handler's tracked buffers. Group by peak RSS covers the entire Node process, including fixture construction, warm-up, output validation, and runtime overhead.

| Workload and metric | Frozen baseline `aef1523` | Pre-prompt `a9952a7` | Reviewed working tree |
| --- | ---: | ---: | ---: |
| Fixture A-primary warm handler | 13.73 ms (13.40–13.90) | 14.59 ms (14.38–15.45) | 14.39 ms (13.98–14.49) |
| Fixture A-primary cold handler | 31.56 ms (31.16–32.80) | 27.31 ms (26.61–27.92) | 20.57 ms (19.87–21.00) |
| Fixture A-primary peak charged backing | 1,329,408 B | 9,042 B | 9,042 B |
| Group by with five existing aggregates | — | 28.25 ms (27.77–28.86) | 28.42 ms (27.71–28.99) |
| Group by with five existing aggregates, peak RSS | — | 151.56 MiB (148.97–153.30) | 151.25 MiB (148.80–152.06) |
| Group by with nine aggregates including extrema | — | — | 33.15 ms (32.80–33.70) |
| Group by with nine aggregates, peak RSS | — | — | 153.67 MiB (147.80–155.67) |

Fixture A used 64 rows, 1,537 worlds, and batch size 768. Generate the oracle from `21249a5` and run the handler using the [A-primary reproduction procedure](../261230_16-memory_perf/04-progress.md#reproduce), with `a9952a7` as the pre-prompt build. All 15 comparison processes matched the frozen oracle and captured replay.

The Group by check timed `applyTableCommand` on 100,000 rows and 1,000 groups. Group keys were `String(i % 1000)`. Ratio values were `i / 8` with a null every 19 rows. EUR values were `-i` with a null every 13 rows and nulls for all of group 5. The five-aggregate control computed row count, sum, and average for both measures. The nine-aggregate variant also computed both extrema for each measure. Warm-up outputs matched independent per-group calculations, and every timed output matched warm-up.

Fixture A retains its existing **147.0× reduction in peak charged backing**. The same-command Group by timing and RSS ranges overlap with the pre-prompt build. The 100× full-path speed and whole-browser memory targets remain open. Whole-browser elapsed time, footprint, and bundle size were outside this review.
