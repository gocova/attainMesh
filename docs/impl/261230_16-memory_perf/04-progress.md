# Prompt 04 progress · Plan a scratch arena from shapes and lifetimes

**Scope.** [Prompt 04](04-planned-arena.md) and the [allocator comparison protocol](04-allocator-benchmark.md). Stage baseline `21249a5`. Frozen cumulative baseline `aef1523`. The reviewed candidate is the working tree on `21249a5`.

**Decision.** Enable fusion for eligible numeric row-local worker graphs. Fixture A passed the **100× streamed peak-memory gate** with a 147.0× reduction. Its warm handler median stayed under the accepted 17 ms budget and was 19.2% slower than Prompt 03. The **100× elapsed-time gate missed**, and the full fixture A browser elapsed and Chrome footprint gates remain unmeasured.

## Implementation and review

- The initial implementation compared the accepted capacity pool, a runtime slab allocator, planned slots with the pool fallback, a hybrid with a slab fallback, and fusion. Fusion eliminated the world-sized intermediates. The unfused arena reserved more backing than the pool, and runtime slabs increased pressure on the mixed-size workload.
- The initial production planner also carried the experiment-only modes, dense benchmark output and instrumentation. The review moved those into [allocator experiments](../../../scripts/allocator-experiments). The production worker now prepares invariant rows once, broadcasts scalars, and assigns aligned fused scratch slots through the last consumer, including aliases. It writes final-world summaries into independently owned reply arrays. Fully invariant fixed draws skip the per-world loop.
- The production peak and reservation check now include deduplicated backing from invariant execution, reserved row and cell backing, and an eight-byte logical charge per summary entry. The candidate removes duplicate invariant staging buffers and includes fused scratch that the initial 9,033 B estimate omitted. The logical summary charge excludes other JavaScript heap overhead. Both frozen handler baselines report column-buffer capacity alone, so the candidate's additional summary charge makes the comparison conservative.
- Dynamic row sets, world-varying bindings, unsupported operators, different row layouts, and over-budget reservations delegate to the existing tiled or unified executor. If fusion throws, checked execution re-evaluates the batch in operator order. A regression test proves that an early-row invalid select can surface before an earlier operator's overflow in fused order, and the handler returns the overflow diagnostic from checked execution.
- Formula-aware preview, single-world replay and captured snapshots continue through their existing execution paths. Generator parameter editing remains in the Inspector through `GeneratorEditor` and `GenerateColumnInspector`.

## Reviewed fixture A results

64 rows, 1,537 worlds, batch size 768 (768 + 768 + 1), and all node summaries requested. The graph includes fixed and seeded uniform draws, invariant arithmetic, fan-out, nullable inputs and division. Each build ran in five fresh Node v26.7.0 processes with alternating build order. Each process ran one cold request and five subsequent requests on the same handler. The warm range spans the five per-process medians. The cold range spans the five single cold measurements. Timing covers the whole handler, including planning, generation for all worlds, and the final reply.

| Metric | Stage `21249a5` | Cumulative `aef1523` | Reviewed candidate |
| --- | ---: | ---: | ---: |
| Peak charged column backing and candidate summary charge | 1,329,417 B | 1,329,408 B | **9,042 B** |
| Warm handler median (range) | 11.6935 ms (11.2087–12.0022) | 13.1078 ms (12.7175–13.2682) | **13.9432 ms** (13.4438–14.2634) |
| Cold handler median (range) | 30.6700 ms (29.8662–31.4390) | 30.9354 ms (29.8827–31.0349) | **19.5332 ms** (19.1002–21.2346) |

The candidate's 9,042 B is 2,880 B of invariant vectors, 18 B of reusable fused cells and 6,144 B of summary entries. It is 0.6801% of either baseline. Warm time is 1.1924× the stage and 1.0637× the cumulative median. The cumulative 100× warm target for the measured interval was 0.1311 ms. Seeded sampling still runs for every row and world.

The initial implementation reported 9,033 B and a 15.9387 ms warm median with its own timing run. The reviewed numbers above use fresh matched baselines, so the new ratios come from those runs. Final summaries and replays at worlds 0, 31, 32, 127, 128, 511, 512, 767, 768, 1535 and 1536 matched the frozen stage oracle in both the cumulative and reviewed candidate handlers.

The dynamic filter control stayed on checked execution. Stage and candidate peak both measured **1,315,809 B**, and the stage oracle matched. Warm medians were 12.6348 ms at the stage and 11.5779 ms on the reviewed candidate. The cumulative baseline measured 1,757,601 B and 14.3850 ms for that control.

## Allocator experiments

The prototype runs the same unfused numeric schedule under each allocator. Its peak column reports allocator reservations and replies. The reviewed production handler above separately accounts for preparation backing and cell scratch. The review reproduced these prototype reservation totals and checked their final summaries against the fixture A oracle.

| Prototype variant | Charged allocator and reply peak | Planned slots / reuses |
| --- | ---: | ---: |
| Size-class pool | 893,769 B | 0 / 0 |
| Runtime slabs | 1,075,776 B | 0 / 0 |
| Arena with pool fallback | 1,680,201 B | 20 / 16 |
| Arena with slab fallback | 1,680,201 B | 20 / 16 |
| Fusion with invariant slots | 9,033 B | 12 / 0 |

- **Dense output.** Materializing `fan` and `summary` in the fused experiment charged **1,779,657 B**, including **1,770,624 B** of required dense backing. The harness now checks every dense value and validity flag against independent checked execution, outside the timed run.
- **Mixed runtime requests.** The arena with pool fallback peaked at **3,968 B** and the slab fallback at **185,408 B**. The production fallback keeps the accepted pool.
- **Budget pressure.** The slab allocator evicted two idle slabs at a 5,760 B peak. A 160 B planned slot under a 100 B budget was rejected with the common budget diagnostic.
- **Accepted executor trace.** A 16-row, 8-world, batch-4 run captured 69 allocation and lifetime events, 24 distinct backing buffers totaling 3,186 B and 2,313 B peak. The benchmark can export all captured events. Cross-allocator playback of frozen traces, a head-to-head allocator run on fixture S, and the full fixture A browser timing and footprint journey remain open.

## Verification

- 67 affected Node tests cover allocator range reuse and ownership, exact stochastic and signed-zero parity, nulls, division, select, aliases, fan-out, dense output, empty tables, short tails, checked error precedence, budget checks, dynamic filter and join eligibility, cancellation, and captured replay.
- 30 affected Chromium tests passed across the suite and the targeted fixed-draw rerun. The first fixed-draw run reached both peak and replay assertions, then timed out reading a log metric after leaving the results page. The rerun passed after capturing the metric while the results were visible. Peak assertions derive the totals from row and summary counts and verify batch-size independence. The 40-row stochastic fixture measures 329 B versus 92,160 B at the stage. The 40-source `generator.draw` fixture measures 1,009 B versus 92,520 B. The fixed draw bound to 12 rows measures 300 B, and the completed 205-row preview measures 809 B with the summary capped at 100 rows.
- Typecheck, production build, and `git diff --check` passed. The source import graph and built worker were checked for benchmark and test hooks. Bundle sizing was skipped.

### Reproduce

Run from the repository root with Node v26.7.0 and Yarn 1.22.22.

```sh
stage4_dir=$(mktemp -d)
mkdir "$stage4_dir/stage" "$stage4_dir/cumulative"
git archive 21249a5 src | tar -x -C "$stage4_dir/stage"
git archive aef1523 src | tar -x -C "$stage4_dir/cumulative"

stage4_bench() {
  node --experimental-strip-types scripts/benchmark-planned-arena-stage4.mjs
}

for case in A-primary A-dynamic; do
  ARENA_BENCH_CASE="$case" ARENA_BENCH_ROOT="$stage4_dir/stage" ARENA_BENCH_BATCH=768 \
    ARENA_BENCH_RUNS=5 ARENA_BENCH_ORACLE_OUT="$stage4_dir/$case.json" stage4_bench
  # Repeat five times with forward and reverse build order on alternating rounds.
  for build in "$stage4_dir/stage" "$stage4_dir/cumulative" "$PWD"; do
    ARENA_BENCH_CASE="$case" ARENA_BENCH_ROOT="$build" ARENA_BENCH_BATCH=768 \
      ARENA_BENCH_RUNS=5 ARENA_BENCH_ORACLE_IN="$stage4_dir/$case.json" stage4_bench
  done
done

for variant in pool slabs arena hybrid fusion; do
  ARENA_BENCH_VARIANT="$variant" ARENA_BENCH_BATCH=768 \
    ARENA_BENCH_ORACLE_IN="$stage4_dir/A-primary.json" stage4_bench
done
ARENA_BENCH_CASE=A-dense ARENA_BENCH_VARIANT=fusion ARENA_BENCH_BATCH=768 \
  ARENA_BENCH_ORACLE_IN="$stage4_dir/A-primary.json" stage4_bench
ARENA_BENCH_CASE=A-mixed ARENA_BENCH_VARIANT=arena stage4_bench
ARENA_BENCH_CASE=A-mixed ARENA_BENCH_VARIANT=hybrid stage4_bench
ARENA_BENCH_CASE=A-budget stage4_bench
ARENA_BENCH_CASE=A-trace ARENA_BENCH_ROOT="$stage4_dir/stage" ARENA_BENCH_ROWS=16 \
  ARENA_BENCH_WORLDS=8 ARENA_BENCH_BATCH=4 ARENA_BENCH_TRACE_OUT="$stage4_dir/trace.json" stage4_bench

yarn typecheck
yarn build
node --experimental-strip-types --test tests/unit/planned-{arena,worker}.test.mjs \
  tests/unit/{simulation,worker-boundary,fixed-broadcast,generated-column,capacity-reuse,formula-preview,formula-integration}.test.mjs
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  yarn test:browser --workers=1 fixed-broadcast-16.spec.ts formula-preview-16.spec.ts \
  generated-column-0e.spec.ts simulation-07.spec.ts world-preview-0e.spec.ts concat-0e.spec.ts \
  worker-stage3-benchmark.spec.ts operator-inspector-0a.spec.ts variables-0e.spec.ts
git diff --check
```
