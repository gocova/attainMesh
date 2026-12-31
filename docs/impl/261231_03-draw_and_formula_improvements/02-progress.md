# Prompt 02 · Support generated formula inputs and typed arithmetic

The reviewed working tree is based on Prompt 01 commit `2fed380`. [Prompt 02 source](02-formula-inputs-and-arithmetic.md)

## Implementation and review

- Calculated columns and legacy calculations can reference generated values and other calculated columns that vary by world. Stable IDs and versioned formula payloads are preserved. The operator uses the requested world axis and logical table rows, including remapped and broadcast column views.
- World-varying results are read-only, nullable ratio or money columns. The review corrected their nullability in downstream numeric projections. Ordinary cell edits and paste now refresh dependent world calculations in dependency order. Warning counts deduplicate by row and code within an execution and follow retained row identities through downstream filtering.
- The Inspector reads the selected formula input revision's active draw, including when the input picker selects a revision other than the grid's. Drafts with unsupported world-varying Boolean or text output show the type error and disable Apply. Numeric conditionals can still use Boolean expressions internally.
- Guided arithmetic and typed validation now use the same `arithmeticUnit` rules. Both orders of scalar × money preserve currency. Money ÷ scalar preserves currency, same-currency money division returns ratio, and same-currency addition preserves money. Incompatible units and currencies produce an error at the conflicting operand.
- Invariant calculations retain the row-local cached path. World execution reuses preparation across batches when the table shape is stable. The page-local table preview uses checked full replay for world-varying formulas and remains eligible for the existing invariant cases.
- The added Node tests check exact values across worlds, nullable projections, reordered rows, edits, filter-scoped warnings, lazy branches, captured replay, and the short final simulation batch. The browser journey checks the picker and text suggestions, both multiplication orders, active draws across revisions, read-only calculated cells, ordinary cell edits, and completed-world replay. Tests that expected a blanket rejection now assert supported outcomes or reject genuinely incompatible arithmetic. Review found no test-only paths in production code.

The active generator draw and parameter editing remain in the Generator Inspector. This stage uses the existing formula editor and table preview surfaces. [Draw and formula improvements pack](README.md)

## Verification

Run from the repository root with Node v26.7.0 and Yarn 1.22.22.

```sh
yarn typecheck
yarn build
node --experimental-strip-types --test tests/unit/{active-draw,allocation-0a,calculated-column,capacity-reuse,concat-0e,fixed-broadcast,formula-integration,formula-preview,formula,generated-column,group-by,join-boundary,join-generated,operator-conformance,planned-arena,planned-worker,simulation,table-graph,table,unified,variables,worker-boundary,workspace-actions,workspace,world-formula}.test.mjs
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  yarn test:browser --workers=1 tests/browser/{active-draw-03,calculated-column-12,concat-0e,formula-preview-16,generated-column-0e,grid-operations-06,spreadsheet,simulation-07,table-graph,table-transforms,variables-0e,world-formula-03,world-preview-0e}.spec.ts
git diff --check
```

Typecheck, production build, 228 affected Node tests and the diff check passed. Chromium passed 49 distinct affected tests across the targeted suite and a focused rerun of the new journey. The journey passed twice after correcting its revision selector and restoring the grid viewport after project navigation.

## Performance

### Established Fixture A

64 rows, 1,537 worlds, batch size 768, and all node summaries requested. Each measurement uses five fresh processes per build in alternating order, with one cold and five warm runs in each process. The warm median is the median of the per-process warm medians. Both fixture variants matched the stage baseline's frozen summary and replay oracle in every measured process.

| Fixture | Build | Cold median | Warm median (range) | Peak charged backing |
| --- | --- | ---: | ---: | ---: |
| A-primary | Cumulative baseline `aef1523` | 30.28 ms | 13.24 ms (13.00–13.55) | 1,329,408 B |
| A-primary | Prompt 02 baseline `2fed380` | 26.12 ms | 14.51 ms (13.93–14.89) | 9,042 B |
| A-primary | Reviewed working tree | 19.37 ms | 14.00 ms (13.72–14.60) | 9,042 B |
| A-dynamic | Cumulative baseline `aef1523` | 33.81 ms | 14.61 ms (14.30–15.57) | 1,757,601 B |
| A-dynamic | Prompt 02 baseline `2fed380` | 31.79 ms | 12.57 ms (12.37–12.79) | 1,315,809 B |
| A-dynamic | Reviewed working tree | 24.08 ms | 11.65 ms (11.54–11.73) | 1,315,809 B |

A-primary retained the **147.0×** peak charged-backing reduction against the cumulative baseline and met the 17 ms warm-handler budget. The **100× elapsed gate remains open**. The cumulative baseline's warm time was 13.24 ms, so the gate would require roughly 0.132 ms. Whole-browser elapsed and Chrome process footprint gates remain unmeasured. [Fixture A benchmark protocol and reproduction commands](../261230_16-memory_perf/04-progress.md#reproduce)

Reproduce the table above with that protocol, using `2fed380` in place of the stage baseline and the reviewed working tree as the candidate.

### New world-formula workload

```sh
node --experimental-strip-types scripts/benchmark-world-formula-stage2.mjs
```

10,000 rows × 8 worlds with a generated draw and two dependent USD calculations. The warmup verified both formula outputs and the draw bounds for all 80,000 row/world pairs, including nulls for zero denominators. Five measured executions with fresh executors took **19.92 ms median** (19.31–20.71 ms), with **2,160,000 B** peak column backing. This is an absolute execution measurement for the new workload. The incoming implementation's benchmark also had no comparative baseline for this workload.

## Remaining scope

- World-varying calculated outputs use the numeric column storage available today. Calculated Boolean and text outputs remain available for invariant formulas.
- World-varying calculations use the checked full-replay fallback for table previews. Sort and filter require invariant keys. Grouping and row mutation retain the existing world-table restrictions.
- Calculation warnings are available on execution tables. Completed simulation replies expose summaries.
- Prompts 03 and 04 are pending.
