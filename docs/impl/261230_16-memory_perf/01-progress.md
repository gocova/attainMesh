# Prompt 01 progress · Broadcast fixed draws

[Prompt 01 source](01-broadcast-fixed-draws.md) · [Simulation performance pack](README.md)

## Implementation and review

The stage and cumulative baselines are both `aef1523`. The candidate is the reviewed working tree. Prompt 02 is pending.

- `generator.draw` and `table.generate-column` use one Float64 value and one validity byte for source-independent fixed draws. Fixed source overrides and fixed draws with ordinary column bindings use one value and validity byte per physical row. Recipes with world-varying bindings and stochastic recipes use the generic dense path. Generator parameter authoring stays in the existing Inspector.
- Compact columns carry the same logical row and world axes as dense columns. Projections and inherited table views reuse the backing arrays. Arithmetic and select read compact inputs and allocate dense results directly. Join, append concat, lookup and allocation write their own dense results, and bounded summaries and preview pages read through the shared storage-aware offsets.
- The review fixed shape checks for mapped compact views after a filter removes every row. Such a view retains its physical stride and backing arrays while exposing an empty logical entity axis. Unknown layouts are rejected at the numeric input boundary.
- Non-batch execution now charges the backing buffers returned by sources and extensions, as well as buffers allocated through the execution callbacks. It counts shared views once and checks callback allocations before creating the arrays. The batched path continues to apply the limits through its buffer pool.
- Fixed row bindings now resolve the single parameter directly. Missing and invalid values preserve the affected row, world and binding in the diagnostic. The review removed two helpers called only by the new tests. The existing dense consumers are covered through their actual operator entry points.

## Verification

The review ran affected tests only. Commands from the repo root with Node v26.7.0 and Yarn 1.22.22:

```sh
yarn typecheck
yarn build
node --experimental-strip-types --test tests/unit/{fixed-broadcast,generated-column,generators,variables,columnar,unified,operator-conformance,simulation,worker-boundary,join-generated,concat-0e,allocation-0a,formula-integration}.test.mjs
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' yarn test:browser --workers=1 fixed-broadcast-16.spec.ts generated-column-0e.spec.ts world-preview-0e.spec.ts simulation-07.spec.ts
git diff --check
```

- Typecheck, production build and 132 affected Node tests passed. The suite asserts logical values and validity, signed zero, empty axes, inherited mappings, duplicate join rows, exact binding diagnostics, preserved formula warnings, dense arithmetic and select, and rejection of formula references to world-varying columns. The fixed-draw tests also cover a 519-row tiled run with a one-world tail and compare a cloned and JSON-round-tripped capture against the original table after a global edit and formula revision. The stochastic unit control compares each cell against its independently compiled seeded sampler.
- All 16 affected Chromium tests passed. The fixed-draw spec scrolls the virtualized grid to assert every generated cell on the 12-row page in the last of 129 worlds at both batch 128 and batch 37. The final test run reported 1.7 ms and 117 bytes of peak column buffers for batch 128, comprising 9 bytes for the fixed constant and 108 bytes for the row-bound output.
- All 30 candidate benchmark processes matched the frozen baseline oracle. The oracle compares completed summaries, bounded projection and arithmetic replay at worlds 0, 31, 32, 127, 128, 1535 and 1536, and preview rows at both ends of the returned page. The harness also checks every projected and arithmetic cell on both 2,000-row fixed cases against independent expected values and checks replay after cloning.
- The production diff contains no test-only helpers, benchmark hooks, test imports or environment-dependent paths. Bundle sizing was skipped.

## Reproduced performance evidence

The [benchmark harness](../../../scripts/benchmark-fixed-draw-stage1.mjs) builds the same deterministic CSV fixture and formula lineage on both revisions. F uses 1,537 worlds, batch 128 and a one-world tail. S uses the same lineage and a seeded uniform control with batch 128 for row tiling and batch 32 for the normal path. Each case used five fresh processes per revision with alternating order and two measured calls per interval. The first handler call measures a fresh handler in a fresh Node process. The second call uses a fresh handler in the same process. The isolated calls follow the handler and replay checks in the same process. Their first and repeat samples have already had that workload warmup. Times are medians with min–max ranges in milliseconds.

```sh
baseline=$(mktemp -d)
git archive aef1523 src | tar -x -C "$baseline"
case_name=F-static-2000
oracle="$baseline/$case_name.json"
export FIXED_BENCH_CASE="$case_name" FIXED_BENCH_RUNS=2
export FIXED_BENCH_ISOLATE=1 FIXED_BENCH_DENSE=1
FIXED_BENCH_ROOT="$baseline" FIXED_BENCH_ORACLE_OUT="$oracle" node --experimental-strip-types scripts/benchmark-fixed-draw-stage1.mjs
FIXED_BENCH_ORACLE_IN="$oracle" node --experimental-strip-types scripts/benchmark-fixed-draw-stage1.mjs
```

Repeat each comparison five times, alternating revision order after the oracle exists. Run the four F cases below with both isolated flags enabled. Run `S-tiled-10000` and `S-normal-10000` with both isolated flags set to `0`.

### Isolated generation and projection

The timed interval executes the validated lineage to `table.column` over all 1,537 worlds. Both revisions return the same logical projection. The storage metric counts the draw values and validity backing stores, which the projection shares.

| Case | First baseline | First candidate | First ratio | Repeat baseline | Repeat candidate | Repeat ratio | Draw bytes baseline → candidate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| F-static-2000 | 92.9518 (90.3961–94.4113) | 0.8721 (0.8665–0.9585) | 0.938% | 94.4611 (91.7624–96.1577) | 0.8793 (0.8690–0.9697) | 0.931% | 27,666,000 → 9 |
| F-static-10000 | 476.0326 (474.9724–585.3405) | 5.0907 (4.8821–5.4782) | 1.069% | 480.9303 (478.5017–485.5523) | 4.1212 (3.7385–4.2862) | 0.857% | 138,330,000 → 9 |
| F-rowbound-2000 | 97.6735 (95.8774–99.1129) | 0.9110 (0.8988–0.9774) | 0.933% | 97.1712 (96.8152–101.5273) | 0.9777 (0.9513–1.2733) | 1.006% | 27,666,000 → 18,000 |
| F-rowbound-10000 | 490.9767 (483.7975–496.2635) | 5.1064 (5.0604–5.3385) | 1.040% | 491.1045 (487.2728–499.4845) | 4.2838 (4.1053–4.5068) | 0.872% | 138,330,000 → 90,000 |

Both static fixtures pass the 1% threshold on repeat. The 2,000-row static fixture also passes on its first isolated call. The 10,000-row first call comes in at 1.069%. Row-bound timings straddle 1%. All four fixtures pass the fixed-draw backing-buffer gate.

### Isolated dense arithmetic consumer

The requested multiply output is dense on both revisions. The measured backing bytes include both draw and output buffers, counted once per backing store. The scalar multiplier is a separate 9-byte constant on each revision.

| Case | First baseline → candidate | First ratio | Repeat baseline → candidate | Repeat ratio | Draw and output bytes baseline → candidate |
| --- | ---: | ---: | ---: | ---: | ---: |
| F-static-2000 | 119.1199 (117.3428–121.8989) → 29.8525 (29.4626–30.4040) | 25.061% | 120.9778 (120.4044–125.0888) → 30.1026 (29.7246–30.1890) | 24.883% | 55,332,000 → 27,666,009 |
| F-static-10000 | 551.1823 (545.5325–552.9512) → 82.8602 (81.8898–93.4015) | 15.033% | 553.6275 (550.6565–557.7808) → 87.5311 (84.6879–87.6895) | 15.810% | 276,660,000 → 138,330,009 |
| F-rowbound-2000 | 125.2699 (118.8215–127.5985) → 30.4450 (21.4739–31.6783) | 24.304% | 131.1373 (129.4097–132.4895) → 31.3144 (21.5515–31.7392) | 23.879% | 55,332,000 → 27,684,000 |
| F-rowbound-10000 | 559.1838 (556.1749–559.4297) → 86.4435 (86.3547–87.5622) | 15.459% | 563.1158 (561.0778–564.2222) → 89.1918 (87.7242–92.2943) | 15.839% | 276,660,000 → 138,420,000 |

### Full handler in Node

The handler includes the shape pass, tiling when eligible, dense arithmetic, and complete reply construction. Peak bytes come from the handler’s column-buffer accounting. The worker-reported elapsed metric is measured inside this same handler process.

| Case | First handler baseline → candidate | First ratio | Repeat handler baseline → candidate | Repeat ratio | Worker-reported first baseline → candidate | Peak column-buffer bytes baseline → candidate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| F-static-2000 | 125.1082 (123.7084–126.5811) → 31.9951 (28.7617–32.3638) | 25.574% | 113.7990 (111.9626–115.2642) → 23.4048 (23.0536–24.0610) | 20.567% | 124.9812 (123.5839–126.4448) → 31.8644 (28.6379–32.2369) | 288,144 → 144,153 |
| F-static-10000 | 596.7398 (588.8137–598.5889) → 123.7159 (123.1775–125.4768) | 20.732% | 574.4700 (570.5274–576.7282) → 112.3730 (111.5075–117.7292) | 19.561% | 596.5950 (588.6691–598.4462) → 123.5669 (123.0352–125.3375) | 583,623 → 292,176 |
| F-rowbound-2000 | 128.1539 (127.4312–128.6535) → 32.9856 (31.4295–34.7183) | 25.739% | 117.5995 (117.2067–123.8120) → 24.9178 (24.5953–27.8760) | 21.189% | 128.0140 (127.2880–128.5180) → 32.8416 (31.3065–34.5682) | 288,144 → 145,269 |
| F-rowbound-10000 | 604.9715 (600.2244–609.8654) → 129.3589 (127.4355–136.1035) | 21.383% | 584.7567 (580.4738–587.5959) → 116.9385 (116.3471–121.4050) | 19.998% | 604.8130 (600.0824–609.6936) → 129.2148 (127.2905–135.9588) | 583,623 → 294,444 |
| S-tiled-10000 | 1359.5921 (1353.2869–1361.5161) → 1366.6007 (1358.1290–1470.7516) | 100.515% | 1342.6378 (1340.5595–1344.4103) → 1348.1453 (1340.8507–1352.6063) | 100.410% | 1359.4497 (1353.1234–1361.3583) → 1366.4330 (1357.9677–1470.6049) | 583,623 → 583,623 |
| S-normal-10000 | 1499.9133 (1497.6655–1533.3898) → 1517.1144 (1509.9582–1553.4512) | 101.147% | 1489.8495 (1483.6394–1509.2392) → 1504.8888 (1499.2090–1541.8937) | 101.009% | 1499.7673 (1497.5105–1533.2481) → 1516.9617 (1509.8164–1553.2997) | 5,760,009 → 5,760,009 |

The fixed cases reached roughly 3.9–4.8× speedup on the first handler call and about 2× lower peak column-buffer backing. Stochastic controls kept identical backing bytes and oracle values and were roughly 0.4–1.2% slower by the handler medians.

## Checkpoint history and open measurements

The prompt called for measuring the dense fast producer before introducing compact storage. The incoming implementation recorded the following figures afterward using a temporary dense-fill variant. The variant was outside the repo and these results were not independently reproduced.

| Case | Dense-fast isolated median (range) | Peak dense draw backing | Baseline isolated median (range) |
| --- | --- | --- | --- |
| F-static-2000 | 3.1997 ms (2.9863–3.4647) | 27,666,000 B | 93.712 ms (92.6081–94.2568) |
| F-static-10000 | 17.9762 ms (17.5371–18.1251) | 138,330,000 B | 477.2192 ms (474.2117–481.0147) |
| F-rowbound-2000 | 3.1186 ms (2.9702–3.3298) | 27,666,000 B | 95.166 ms (94.5623–98.6941) |
| F-rowbound-10000 | 17.6195 ms (17.3993–18.1243) | 138,330,000 B | 476.6537 ms (475.7874–486.872) |

Whole-browser journey elapsed time and Chrome footprint remain unmeasured on fixtures F/S. Node handler measurements also leave worker-isolate heap, cumulative backing allocations, browser worker startup, request cloning, and reply-to-render intervals unmeasured. Dense arithmetic continues to account for a full per-world output. The optional stochastic world-key reuse checkpoint remains pending.
