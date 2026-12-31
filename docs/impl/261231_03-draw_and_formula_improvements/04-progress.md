# Prompt 04 progress · Preview the selected expression

[Prompt 04 source](04-expression-preview.md) · [Draw and formula improvements](README.md)

The implementation and review are in the working tree. The stage baseline is `4c433e3` (Prompt 03).

## Behavior and review findings

- The **Preview row** picker starts with a selected grid row when it belongs to the input revision. It follows the row key across reordering and falls back to the first row if the key disappears. Empty input shows an explicit empty state and retains formula validation and type inference.
- The root and visible operand rows show values from the accepted draft, the observed input revision and its active authoring draw. The canvas uses the existing plain cell display and exposes currency and type on the tag. Tags distinguish null, skipped, awaiting input, loading and unavailable. Clicking a composite chevron uses the canvas's fold state and opens only one level. The existing first-five-row summary remains available alongside the one-row canvas tags.
- The review fixed a stale-draw path that could display a retained value during redraw and verified the input revision before using the active draw. Row positions are checked against the row key before lookup, so the selected-row evaluation can read the draw without building a full-table key index. The native picker still renders one option per input row.
- Tracing records lazy branches and identifies the expression that produced a numerical warning. A selected subtree can evaluate independently while its surrounding formula keeps its own result and warnings. The review made source indexing opt-in and removed the unused-branch scan from ordinary `RANGE` evaluation. Worker execution and captured replay continue to use the shared evaluator.
- The review corrected diagnostics that could mark every operand invalid because of a failure elsewhere. For example, incompatible currencies now annotate the offending operand. Both root and slot chevrons preserve invalid local input so collapsing a guide cannot silently make an invalid draft eligible for Apply.
- Generator parameters continue to be edited in the Inspector through `GeneratorEditor` and `GenerateColumnInspector`. The review found no test-only branches, fixtures, browser probes or environment switches in the production diff.

## Verification

Node v26.7.0, Yarn 1.22.22 and local Chromium. The independent review ran only affected tests. The incoming full-suite results preceded these corrections and are outside this verification record. Bundle sizing was skipped.

```sh
yarn typecheck
yarn build
node --experimental-strip-types --test tests/unit/{active-draw,calculated-column,fixed-broadcast,formula-canvas,formula-integration,formula-preview,formula-values,formula,planned-arena,planned-worker,table,world-formula}.test.mjs
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  yarn test:browser --workers=1 expression-preview-03.spec.ts formula-canvas-03.spec.ts \
  calculated-column-12.spec.ts world-formula-03.spec.ts active-draw-03.spec.ts \
  formula-preview-16.spec.ts world-preview-0e.spec.ts grid-rows-06.spec.ts grid-operations-06.spec.ts
git diff --check
```

- Typecheck, production build and 80 affected Node tests passed. Tests assert stable row identity, validated row-position hints, lazy conditional and Range branches, active draw request supersession, nulls, and loading while a previous draw is retained. The 10,000-row scoping test verifies the specific row key read by the evaluator. Planned execution and replay tests cover the shared evaluator.
- All 35 affected Chromium tests passed, including captured replay paths. The six Prompt 04 browser journeys exercise exact table and tag values across rows and redraw, skipped branches and one-level folding, the actual pasted part's tag, empty-input inference, selection from the grid, isolated numerical warnings, invalid drafts surviving both chevrons, and currency diagnostics on the offending operand.

## Performance

Fixture A measures simulation-handler elapsed time and peak charged column backing. [Reproduction protocol and metric definitions](../261230_16-memory_perf/04-progress.md#reproduce)

The review used 64 rows, 1,537 worlds and batch size 768. For each fixture and build, five fresh processes ran one cold request and five warm requests. Build order alternated. The warm ranges span the five per-process medians. All 30 measured processes matched the summary and replay oracle frozen from `aef1523`.

| Fixture | Build | Cold median | Warm median (range) | Peak charged backing |
| --- | --- | ---: | ---: | ---: |
| A-primary | Cumulative `aef1523` | 30.57 ms | 13.57 ms (13.47–14.29) | 1,329,408 B |
| A-primary | Prompt 03 `4c433e3` | 26.63 ms | 14.70 ms (14.29–14.81) | 9,042 B |
| A-primary | Reviewed working tree | 19.90 ms | 14.41 ms (14.22–14.52) | 9,042 B |
| A-dynamic | Cumulative `aef1523` | 34.35 ms | 14.47 ms (14.41–17.45) | 1,757,601 B |
| A-dynamic | Prompt 03 `4c433e3` | 31.77 ms | 12.74 ms (12.54–13.23) | 1,315,809 B |
| A-dynamic | Reviewed working tree | 24.34 ms | 13.42 ms (11.64–26.39) | 1,315,809 B |

A-primary retains the **147.0× reduction in peak charged backing** against the cumulative baseline and meets the 17 ms warm-handler budget. The **100× elapsed gate remains open**. At the current cumulative median it would require about 0.136 ms. Whole-browser elapsed time and process footprint for Fixture A remain unmeasured.

The two incoming benchmarks reported absolute values, so the review ran each against Prompt 03 and the working tree. The figures below are medians of five fresh-process medians. Each process ran five measured trials.

| Workload | Prompt 03 | Reviewed working tree |
| --- | ---: | ---: |
| 10,000-row initial draw | 13.46 ms (13.12–14.12) | 13.71 ms (13.21–14.66) |
| 10,000-row scoped redraw | 8.05 ms (7.90–8.24) | 7.97 ms (7.67–8.89) |
| 10,000 rows × 8 worlds, formula execution | 20.35 ms (20.07–33.04) | 21.10 ms (20.77–27.45) |

Peak world-formula backing was 2,160,000 B on both builds. All 80,000 row-world pairs checked per process matched the expected values. The run-to-run timing ranges overlap for these three workloads. Reproduce with `node --experimental-strip-types scripts/benchmark-active-draw-stage1.mjs` and `node --experimental-strip-types scripts/benchmark-world-formula-stage2.mjs` against each checkout.
