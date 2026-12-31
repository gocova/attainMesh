# Prompt 02 · Reuse buffer capacity across tiles

[Prompt source](02-capacity-reuse.md) · [Simulation speed and memory pack](README.md)

## Scope and baselines

The implementation added backing-capacity reuse to the worker's batch executor. The stage baseline is `dbbb6fd` with Prompt 01's compact fixed draws. The cumulative baseline is `aef1523` before Prompt 01. The review exported both source trees from Git and used the same seeded fixture and replay checks on all three versions.

Generator parameters continue to be authored in the Inspector through `GeneratorEditor` and `GenerateColumnInspector`.

## Implementation and independent review

- Values, validity, and row-index leases use standalone backing blocks and expose typed-array views at the requested logical length. Full backing capacity stays charged until eviction or release of a borrowed buffer. Blocks only return to the idle pool after the final retained alias releases them. The pool zeroes reused ranges and retains up to four idle blocks per channel. Budget pressure can evict idle capacity, and `clearIdle()` drops idle reservations explicitly.
- The simulation handler keeps idle capacity across batch-width changes. A one-world tail can lease backing from the earlier full-width batches. Tiled execution uses exact classes through 64 elements, then 8-, 64-, and 128-element increments through 512, 8,192, and 65,536 elements respectively. Large requests use exact capacity. The review removed the fixture-specific 16,000-element exception and reserved class rounding for tiles, where adjacent row partitions can request different lengths. Untiled execution still reuses larger idle blocks with exact-size fresh allocations. The existing Chromium peak assertions for untiled runs passed unchanged.
- The incoming pool could reject a logical-size allocation that fit the budget when class rounding or an oversized idle candidate exhausted the remaining capacity. The reviewed pool falls back to exact capacity for those requests and checks the full footprint of a column pair before acquiring either block. Already live capacity continues to count toward the limit. A native backing allocation failure rolls back partial reservations.
- The incoming executor could release someone else's reference when retaining a newly published output failed partway through. The reviewed retain operation rolls back only its own references and frees unused temporary leases before charging the output's borrowed capacity. The executor releases invariants created in a failed first batch and preserves invariants from earlier successful batches. Observers borrow outputs for the duration of the callback. Summaries and replay pages materialize their own values for worker replies.
- Each idle block can reuse its most recent same-length view. A different logical length gets a fresh view. This removes repeated view construction on workloads where request lengths stay constant. Tiled stats report the larger of the shape pass and tile execution peaks for both live and charged backing.
- Production diagnostics report reserved, live, idle, and borrowed bytes and track row-index requests separately. They distinguish backing allocations, typed-array views, logical requests, class waste, and discard reasons. Fixture inputs, baseline instrumentation, and parity checks live in the benchmark script and tests.

## Focused verification

- Typecheck, production build, and `git diff --check` passed.
- **168 affected Node tests** passed. The nine capacity cases exercise reuse and zeroing, distinct logical and backing sizes, borrowed alias accounting, budget preflight and exact fallback, native pair allocation rollback, row-index aliases, idle eviction, failed publication with invariant recovery, exact seeded draws, and compact summary stability. Stochastic assertions read borrowed views during their observer callbacks and verify validity independently. The affected suites also exercise sorted and filtered tile order, nulls, dynamic rows, and worker page contracts.
- **21 affected Chromium tests** passed. The fixed-broadcast, generated-column, simulation, and world-preview checks cover rendered cells, exact replay across batch widths, cancellation and reload, stale replies, and replay of a captured run after a draft variable edit. The original peak assertions for the batch-71 simulation and 205-row previews remain at 25,920 B and the exact logical capacity respectively. Additional cases covered concat, variable bindings, graph execution, and the existing 601-row tiled replay benchmark, which reported identical replay at 40,256 B tiled and 175,492 B normal peak backing.
- The operator toolbar case failed on both the incoming working tree and `dbbb6fd` before reaching simulation. The test expected a generic panel for Calculated column. It now asserts that the dedicated Calculated column form opens and retains its existing simulation and replay checks.
- Production diff inspection found no benchmark fixture, test-only hook, or test-specific sizing rule.

```sh
yarn typecheck
node --experimental-strip-types --test tests/unit/{allocation-0a,calculated-column,capacity-reuse,concat-0e,fixed-broadcast,formula-integration,generated-column,generators,group-by,join-boundary,join-generated,operator-conformance,simulation,table-graph,unified,worker-boundary,workspace-actions}.test.mjs
yarn build
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' yarn test:browser --workers=1 fixed-broadcast-16.spec.ts generated-column-0e.spec.ts world-preview-0e.spec.ts simulation-07.spec.ts
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' yarn test:browser --workers=1 operator-inspector-0a.spec.ts:31 variables-0e.spec.ts:78 concat-0e.spec.ts:95 concat-0e.spec.ts:135 worker-stage3-benchmark.spec.ts:177
git diff --check
```

## Fixture S benchmarks

The [benchmark harness](../../../scripts/benchmark-capacity-stage2.mjs) uses a deterministic CSV, formulas around a seeded uniform draw, a projection and arithmetic consumer, 1,537 worlds, and a one-world tail. The primary tile run mixes 126- and 127-row tiles. The controls include batch-32 normal execution, an untiled batch-128 run, and a 2,000-row tiled run.

Timing uses five fresh Node v26.7.0 processes per variant in alternating order. Each process performs a first run and a second run with a fresh executor in the warm process. Reuse within a run occurs across tiles and world batches. Timed tiled and normal cases call the production worker handler in-process. The forced untiled control calls the executor loop directly. Separate trace runs compare backing identities on both baselines and check the candidate's counters against the observed views and allocations. Fixture S has no row-index requests. Unit tests cover that allocator channel.

All 24 candidate processes (20 timed and four diagnostic) matched the frozen stage oracle for completed summaries and projection and consumer replay at worlds 0, 31, 32, 127, 128, 1535, and 1536. All six cumulative-baseline processes for the primary fixture matched the same oracle.

### Primary 100× gate

On the 10,000-row tiled fixture, both baselines allocated 230,984,154 B of scratch backing. The candidate allocated **293,328 B**, or **0.127% of baseline (787.5× reduction)**. Both baselines discarded 3,428 blocks, including four at the batch-width change. The candidate allocated 168 blocks and discarded zero, compared with 3,596 allocations at baseline.

Two column pairs at 16,256 cells accounted for 292,608 B of the candidate total. They served both tile heights and the one-world tail. The other 720 B covered scalar invariants and empty shape-pass leases. At completion, the pool reported 711 B of live capacity and 292,608 B idle. Peak live and reserved capacity were both 293,319 B. New backing incurred 0 B of class-rounding waste and 0 B of alignment waste on fixture S. Across repeated leases, cumulative logical requests were 276,660,720 B and cumulative lease waste was 23,848,416 B. Lease waste sums spare capacity across leases, so subsequent leases can count the same backing again.

Peak charged backing fell from 583,623 B to 293,319 B against both baselines (ratio 0.5026). Cold handler elapsed rose from 1,363.44 to 1,371.48 ms against the stage baseline (ratio 1.0059) and from 1,353.63 to 1,371.48 ms against the cumulative baseline (ratio 1.0132). The candidate warm median was 1,343.20 ms against 1,353.95 ms for the stage baseline (ratio 0.9921) and 1,340.61 ms for the cumulative baseline (ratio 1.0019). The primary allocation gate passes. Peak and elapsed both fall short of 100×.

### Elapsed time and controls

Each cell reports a median in milliseconds followed by the observed range.

| Workload | Stage cold | Candidate cold | Stage warm | Candidate warm |
| --- | ---: | ---: | ---: | ---: |
| S tiled, 10,000 rows | 1,363.44 [1,351.34–1,367.32] | 1,371.48 [1,364.02–1,371.73] | 1,353.95 [1,338.94–1,424.17] | 1,343.20 [1,341.71–1,356.11] |
| S normal, batch 32 | 1,504.04 [1,498.43–1,511.98] | 1,502.84 [1,498.54–1,510.47] | 1,489.57 [1,485.12–1,493.92] | 1,487.02 [1,486.20–1,526.03] |
| S untiled, batch 128 | 1,375.40 [1,373.08–1,379.74] | 1,375.98 [1,372.32–1,393.71] | 1,346.17 [1,344.29–1,347.28] | 1,352.28 [1,348.02–1,362.37] |
| S tiled, 2,000 rows | 285.12 [283.93–310.46] | 293.43 [284.19–302.59] | 276.23 [269.32–291.56] | 274.70 [268.39–287.21] |

The cumulative baseline range on the primary workload was 1,347.61–1,356.52 ms cold and 1,335.21–1,346.51 ms warm. In the controls, the normal medians and untiled cold median stayed within 0.2% of the stage baseline. The untiled warm median increased 0.45% (6.1 ms). The small tiled cold median increased 2.9% with overlapping ranges, and its warm median fell 0.55% with overlapping ranges. These timings include graph setup and execution. Allocator CPU and GC attribution remain open.

| Control | Baseline → candidate cumulative backing | Peak charged backing | Baseline → candidate backing blocks |
| --- | ---: | ---: | ---: |
| S normal, batch 32 | 5,940,009 → 5,760,009 B | 5,760,009 B in both | 10 → 6 |
| S untiled, batch 128 | 23,220,009 → 23,040,009 B | 23,040,009 B in both | 10 → 6 |
| S tiled, 2,000 rows | 290,403 → 288,153 B | 288,144 B in both | 46 → 42 |

Each control reused idle backing at the one-world tail. The candidate created the same number of typed-array views as the stage baseline in the traced cases (3,596, 10, 10, and 46 respectively). The original implementation created 4,272 views on the primary fixture. The review kept view allocation distinct from backing allocation and measured the final pool independently.

### Reproduce the comparison

```sh
bench_dir=$(mktemp -d)
mkdir "$bench_dir/stage" "$bench_dir/cumulative"
git archive dbbb6fd src | tar -x -C "$bench_dir/stage"
git archive aef1523 src | tar -x -C "$bench_dir/cumulative"
case_name=S-tiled-10000
oracle="$bench_dir/$case_name.json"
CAPACITY_BENCH_CASE="$case_name" CAPACITY_BENCH_ROOT="$bench_dir/stage" \
  CAPACITY_BENCH_BATCH_CLEAR=1 CAPACITY_BENCH_TRACE=1 CAPACITY_BENCH_ORACLE_OUT="$oracle" \
  node --experimental-strip-types scripts/benchmark-capacity-stage2.mjs
CAPACITY_BENCH_CASE="$case_name" CAPACITY_BENCH_ORACLE_IN="$oracle" CAPACITY_BENCH_TRACE=1 \
  node --experimental-strip-types scripts/benchmark-capacity-stage2.mjs
```

For timing, set `CAPACITY_BENCH_TRACE=0`, `CAPACITY_BENCH_RUNS=2`, and `CAPACITY_BENCH_ORACLE_IN` for both revisions. Alternate the order across five pairs of fresh processes. Run the cumulative baseline with `CAPACITY_BENCH_ROOT="$bench_dir/cumulative"` and `CAPACITY_BENCH_BATCH_CLEAR=1`. To repeat the controls, select `S-normal-10000`, `S-untiled-10000`, or `S-tiled-2000` and generate its stage-baseline oracle.

## Open gates

Whole-browser fixture S elapsed time, Chrome process footprint, and worker-isolate heap, external memory, and GC profiles remain unmeasured. Browser coverage above verifies behavior and charged peak on the existing scenarios. Standalone buffers are charged while retained idle, up to the configured per-channel limit. The 100× threshold applies independently to each metric.

Prompt 03 and later stages remain pending.
