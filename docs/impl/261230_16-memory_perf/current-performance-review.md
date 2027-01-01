# Current performance review

This review follows the [simulation speed and memory pack](README.md) and compares
working tree based on `419c81f` with frozen cumulative baseline `aef1523`, plus
Fixture A's stage baseline `21249a5`. It does not claim a 100× end-to-end result.
Node v26.7.0, Yarn 1.22.22, and local Chrome were used. Five fresh processes per
build were run in alternating order unless noted. Intervals are medians with the
range of process medians in parentheses. Correctness checks ran outside timed
intervals, against the same frozen fixture oracles.

## Results

| Workload and metric | Frozen baseline | Current | Interpretation |
| --- | ---: | ---: | --- |
| A, cold handler | 34.000 ms (32.092–35.329) | 21.357 ms (20.870–103.817) | 1.59× faster; one candidate outlier |
| A, warm handler | 14.109 ms (13.785–17.319) | 14.505 ms (14.429–14.746) | 1.028× baseline; 100× elapsed target missed |
| A, peak charged backing | 1,329,408 B | 9,042 B | 147.0× smaller; streamed backing gate passed |
| S, cold handler | 1,561.71 ms (1,457.39–1,581.28) | 1,487.04 ms (1,464.17–1,582.28) | ranges overlap |
| S, warm handler | 1,457.26 ms (1,451.84–1,538.75) | 1,524.50 ms (1,459.37–1,551.82) | 1.046× baseline; ranges overlap; 100× elapsed missed |
| S, peak charged backing | 583,623 B | 293,319 B | 1.99× smaller; 100× peak gate missed |
| S, cumulative scratch backing | 230,984,154 B | 293,328 B | 787.5× smaller; allocation gate passed |
| P, cold handler | 12.668 ms (12.231–13.763) | 8.351 ms (5.478–9.356) | 1.52× faster |
| P, warm handler | 8.953 ms (8.438–9.613) | 0.314 ms (0.285–0.341) | 28.5× faster; 100× elapsed missed |
| P, page draw backing | 90,000 B | 900 B | 100× smaller; draw-backing gate passed |

Fixture A is the 64-row, 1,537-world streamed graph with batch 768 and all
summaries requested. The stage baseline had 33.415 ms cold (32.317–116.651),
12.319 ms warm (11.058–13.174), and 1,329,417 B peak charged backing in the same
comparison. The current warm median is 17.7% slower than that stage: the
memory-saving fused schedule still has a speed cost. Its 100× cumulative warm
threshold is 0.141 ms. Fixture S is 10,000 rows × 1,537 worlds, tiled, batch 128;
P is 10,000 rows, 1,000 worlds, page 100. Peak charges and cumulative backing are
allocator metrics, not total browser or process memory. The current A charge
includes a logical summary charge absent from the frozen baseline; see the
[original accounting](04-progress.md). P's full-draw control remains 90,000 B.

P's separate five-process post-GC retained-memory diagnostic showed median heap
increase 1,878,208 B at baseline (1,877,016–1,879,120), versus 1,878,720 B
(1,878,336–1,878,912) current. Retained ArrayBuffer growth was 90,000 B versus
0 B respectively. This is a Node process diagnostic, not a worker-isolate peak
or a demonstrated 100× reduction in total memory.

All A summaries and replay boundary checks, S summaries and replay boundaries,
and P serialized page oracles matched. S backing counts came from separate traced
runs, not timed runs. The A CPU profile attributed substantial samples to fused
execution, operand reads, string encoding and sampling; the required stochastic
work remains. There is no evidence here that a 100× elapsed gain is achievable
without a larger design change and an equivalent-output validation.

## Browser journey

The 230-row, four-world import, formula authoring, simulation, page changes,
global edit and captured-replay journey was run in five fresh Chrome processes
per build in alternating order, with the same rendered-cell assertions. Typed
formula input was used in both. The baseline has a direct text field; the current
UI opens CodeMirror Text mode and returns to Structured mode, so the authoring
actions and loaded assets differ. This is an observed user-journey comparison,
not an isolated worker comparison or an exact same-action gate measurement.
The sampler targeted 2 ms and measured macOS physical footprint summed across
Chrome processes; all samples reported zero missed PIDs.

| Metric | Baseline median (range) | Current median (range) |
| --- | ---: | ---: |
| Navigation to verified captured replay | 1,702.34 ms (1,682.40–1,711.10) | 1,911.76 ms (1,849.62–1,954.24) |
| Idle sampled footprint | 271,896,768 B (269,864,576–274,272,384) | 270,651,072 B (269,356,864–273,108,672) |
| Peak sampled footprint | 499,340,160 B (493,573,632–510,334,464) | 517,477,568 B (505,238,656–529,487,296) |
| Maximum sample gap | 16.61 ms median; 32.89 ms maximum | 17.44 ms median; 30.27 ms maximum |

Current elapsed is 12.3% higher and sampled peak is 3.6% higher on this
journey. Editor changes and additional Text mode actions/assets are confounders;
this comparison does not identify their individual contribution. The idle
footprint alone exceeds 1% of the baseline peak. Full-browser 100× elapsed and
footprint targets remain open; Fixture A's full browser journey, S browser
journey, and sampled worker-isolate peak remain unmeasured.

## Change and verification

The fused worker now reads row and cell scratch directly rather than through an
additional helper call. In a separate five-process alternating comparison with
25 warm requests per process against unmodified `419c81f`, cold median fell from
28.610 ms (27.453–29.674) to 21.514 ms (20.464–23.856). Warm medians were
14.447 ms (14.320–15.134) and 14.354 ms (14.256–14.798), respectively; ranges
overlap, so a warm improvement is not established. This does not remove the
stage-baseline warm regression or achieve the 100× targets. The implementation
contains no benchmark or test hooks.

- `yarn typecheck` and `yarn build` passed.
- `node --experimental-strip-types --test tests/unit/planned-worker.test.mjs tests/unit/planned-arena.test.mjs tests/unit/simulation.test.mjs tests/unit/worker-boundary.test.mjs tests/unit/fixed-broadcast.test.mjs tests/unit/generated-column.test.mjs tests/unit/formula-preview.test.mjs` — 47 passed.
- `CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' yarn test:browser --workers=1 tests/browser/fixed-broadcast-16.spec.ts tests/browser/formula-preview-16.spec.ts tests/browser/world-preview-0e.spec.ts` — 11 passed.

## Reproduction

The exact fixture settings, source extraction, oracle construction, and parity
checks are in the existing [A protocol](04-progress.md#reproduce),
[S protocol](02-progress.md#reproduce-the-comparison), and [P protocol](03-progress.md#worker-timing-and-draw-backing).
Use `aef1523` as cumulative root for all three; use `21249a5` to generate A's
oracle and `59a0162` to generate P's oracle. For each pair, alternate source root
between the archive and the current working tree for five fresh Node processes:

```sh
ARENA_BENCH_ROOT="$root" ARENA_BENCH_RUNS=5 ARENA_BENCH_ORACLE_IN="$a_oracle" node --experimental-strip-types scripts/benchmark-planned-arena-stage4.mjs
CAPACITY_BENCH_ROOT="$root" CAPACITY_BENCH_RUNS=2 CAPACITY_BENCH_ORACLE_IN="$s_oracle" node --experimental-strip-types scripts/benchmark-capacity-stage2.mjs
PREVIEW_BENCH_ROOT="$root" PREVIEW_BENCH_ORACLE_IN="$p_oracle" node --experimental-strip-types scripts/benchmark-formula-preview-stage3.mjs
```

Set `CAPACITY_BENCH_BATCH_CLEAR=1` for the cumulative S baseline, and use
`CAPACITY_BENCH_TRACE=1` in separate diagnostic runs for backing allocations.
For retained P diagnostics add `PREVIEW_BENCH_GC=1` and `--expose-gc`.
For the browser comparison, build both revisions with the same dependencies;
copy the current `formula-preview-16.spec.ts`, its two helpers, probe, and
`sample-chromium-footprint.py` to the baseline archive. In the baseline copy,
replace `setStructuredFormula` with a click on the `Formula` text field,
select-all and typing of the same expression. Run the same command below for
five fresh processes per build, alternating order. The current run uses its
normal Text-mode helper. This adaptation is why authoring actions differ.

```sh
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' WORKER_BENCH_PROBE=footprint yarn test:browser --workers=1 tests/browser/formula-preview-16.spec.ts
```
