# Prompt 03 progress · Make world previews formula-aware

The stage baseline is `59a0162` and the cumulative baseline is `aef1523`. The 100× gate passed for primary page draw backing. Prompt 04 is pending. [Prompt 03 source](03-formula-aware-preview.md)

## Implementation and review

- The preview planner accepts single-input lineages with calculations, sort, filter, and views after a Generate column. It evaluates ordinary legacy and versioned formulas against captured settings in authored order. It proves that skipped generator draws are safe before establishing the preview session. Unsupported plans and potentially failing off-page draws use checked full replay.
- The incoming implementation evaluated formula values for the full row layout, then recomputed them when constructing each page. The reviewed planner retains one final invariant table per active target, along with its warning totals. Page requests reuse those results and execute only the generator kernels on the selected rows. Generator node identities, authored column order, row keys, values, and validity match full replay.
- The review reproduced a formula-before-generation cold regression at 1.50× the stage baseline. The finite-draw proof now reuses validation for repeated values of a single row binding. A fresh comparison after the fix put the control median at 0.972× of baseline, with overlapping ranges.
- The incoming payload check could accumulate a page of large strings before rejecting it. A running lower bound now stops aggregate oversized pages early, and the serialized UTF-8 check enforces the exact 256 KiB limit. Tests check the exact limit, one byte over, multibyte text, aggregate overflow, and recovery on another page.
- The incoming replay case modified a cloned manifest and did not execute a formula revision. The reviewed test performs a global edit, commits a sibling formula revision, switches between valid targets, replaces the manifest in the same handler, and reopens the original captured page in a fresh handler. The oracle now uses the actual timed replies from a reused session. The browser probe observes rendered cells using the shared benchmark helper.
- Generator parameter editing stays in the Inspector through `GeneratorEditor` and `GenerateColumnInspector`. Timing, fixture generation, and assertions live in tests and benchmark scripts. Review of the production diff found no test-only code.

## Affected checks

```sh
node --experimental-strip-types --test tests/unit/{formula-preview,formula-integration,simulation,worker-boundary}.test.mjs
yarn typecheck
yarn build
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  WORKER_BENCH_PROBE=speed yarn test:browser --workers=1 \
  formula-preview-16.spec.ts world-preview-0e.spec.ts generated-column-0e.spec.ts \
  fixed-broadcast-16.spec.ts simulation-07.spec.ts
git diff --check
```

The review ran 30 affected Node tests and 17 affected Chromium tests. Typecheck, production build, and the whitespace check passed. The unit comparisons cover first, middle, short final and zero-row pages, exact generated values and validity, formula-dependent ordering, later generator bindings, lazy branches, warnings before and after filtering, and authoritative errors for off-page overflow or bindings. Browser coverage verifies the rendered formula and generated cells across worlds and pages, draft refresh after a global edit, captured replay, close and reopen, and the existing stale-reply and oversized-page recovery paths.

## Worker timing and draw backing

The benchmark uses 10,000 rows for P-primary, P-sort-filter, and P-formula-before, and 230 rows for P-short. Each process sends a cold request with its manifest and eight warm requests on the same handler. The warm number is the median of the eight requests. The table reports the median and range across five fresh Node v26.7.0 processes per variant and build, alternating build order. All 20 candidate processes matched the stage baseline's exact serialized cold and warm page replies.

| Fixture | Cold handler median, baseline → reviewed (ratio) | Warm handler median, baseline → reviewed (ratio) | Draw backing, baseline → reviewed |
| --- | --- | --- | --- |
| P-primary | 11.3838 → 5.0794 ms (0.4462) | 8.0344 → 0.3163 ms (0.0394) | 90,000 → 900 B (0.01) |
| P-sort-filter | 20.7333 → 13.2361 ms (0.6384) | 17.4153 → 0.2744 ms (0.0158) | 90,000 → 900 B (0.01) |
| P-formula-before | 9.4175 → 9.1561 ms (0.9722) | 0.5043 → 0.3094 ms (0.6135) | 900 → 900 B (1.0) |
| P-short | 2.3974 → 1.8034 ms (0.7522) | 0.9211 → 0.3346 ms (0.3633) | 2,070 → 900 B (0.4348) |

| Fixture | Cold range, baseline → reviewed (ms) | Warm range, baseline → reviewed (ms) | Reviewed preparation / page kernel median (ms) |
| --- | --- | --- | --- |
| P-primary | 11.2397–12.0466 → 4.5522–6.7208 | 7.9553–8.2179 → 0.2898–0.3417 | 4.1764 / 0.1705 |
| P-sort-filter | 20.5623–22.4462 → 12.6877–13.6704 | 17.0402–17.9380 → 0.2699–0.2933 | 10.1466 / 0.1685 |
| P-formula-before | 8.7680–9.7524 → 6.6189–9.9370 | 0.4929–0.5462 → 0.3074–0.3156 | 2.6324 / 0.1907 |
| P-short | 2.3342–2.4750 → 1.7696–1.8760 | 0.8339–0.9251 → 0.3331–0.3681 | 0.1491 / 0.2701 |

Primary warm elapsed improved 25.4×. The sort/filter variant improved 63.5×. The 100× elapsed gate remains open in both cases. The draw figures cover the value and validity backing for one generated column in one world. The formula-before control already sampled 100 rows per page on the baseline. Cold formula preparation still scales with input row count, and warm requests still sample draws, construct the page, and serialize it for byte-limit accounting.

An independent five-process `--expose-gc` diagnostic measured the process after the first reply with the handler still retained. P-primary `arrayBuffers` grew by 90,000 B in every baseline process and by 0 B in every reviewed process. Post-GC `heapUsed` growth was 1,854,552 B median (1,854,456–1,856,232 B) on baseline and 1,878,288 B (1,878,264–1,889,120 B) on the reviewed build. These process deltas include runtime work and retained row objects. Total retained session memory has no demonstrated reduction.

Run the benchmark from the repository root. The stage baseline only needs the frozen production source. Use the same harness for both variants.

```sh
baseline=$(mktemp -d)
git archive 59a0162 src | tar -x -C "$baseline"
for fixture in P-primary P-sort-filter P-formula-before P-short; do
  rows=10000
  if [ "$fixture" = P-short ]; then rows=230; fi
  for sample in 1 2 3 4 5; do
    for slot in 0 1; do
      if [ $(((sample + slot) % 2)) -eq 1 ]; then
        env PREVIEW_BENCH_ROOT="$baseline" PREVIEW_BENCH_ORACLE_OUT="$baseline/$fixture.json" \
          PREVIEW_BENCH_CASE="$fixture" PREVIEW_BENCH_ROWS="$rows" \
          node --experimental-strip-types scripts/benchmark-formula-preview-stage3.mjs
      else
        env PREVIEW_BENCH_ORACLE_IN="$baseline/$fixture.json" \
          PREVIEW_BENCH_CASE="$fixture" PREVIEW_BENCH_ROWS="$rows" \
          node --experimental-strip-types scripts/benchmark-formula-preview-stage3.mjs
      fi
    done
  done
done
```

For retained backing and heap diagnostics, use `PREVIEW_BENCH_GC=1 node --expose-gc --experimental-strip-types scripts/benchmark-formula-preview-stage3.mjs` on each production tree with the same P-primary fixture settings.

## Browser timing and footprint

The affected Chromium run captured these intervals on the 230-row fixture. Request-to-reply includes the synchronous post/clone interval, and event-to-verified DOM includes the Playwright assertion interval. The prior probe observed the status label, which can update before rows render. The reviewed probe waits for the grid's rendered-cell marker.

| Action | Request to reply (ms) | Reply to rendered cells (ms) | Event to verified DOM (ms) |
| --- | --- | --- | --- |
| First completed preview | 18.0 | 61.0 | 120.7 |
| Warm world change | 1.5 | 4.4 | 13.5 |
| Warm page change | 15.5 | 17.6 | 63.9 |
| Draft preview after global edit | 19.6 | 61.0 | 122.8 |
| Captured replay | 22.3 | 11.3 | 42.5 |

The cumulative browser comparison ran the same 230-row, four-world authoring and preview journey in five fresh Chrome 159.0.8154.113 processes per build, alternating build order. Sampling covered navigation, import, authoring, simulation, first page, world and page changes, global refresh, and captured replay. Each run verified the rendered rows. The physical-footprint sampler targeted 2 ms intervals across Chrome and its descendants. Observed maximum gaps reached 18.89 ms on `aef1523` and 6.78 ms on the reviewed build. The processes reported no missed PIDs across the samples.

| Cumulative metric | `aef1523` median (range) | Reviewed median (range) | Ratio |
| --- | --- | --- | --- |
| Navigation to verified replay (ms) | 1,623.02 (1,603.08–1,736.39) | 1,625.04 (1,596.91–1,634.28) | 1.0012 |
| Idle Chrome footprint (B) | 270,733,312 (269,815,616–274,894,976) | 271,683,328 (269,750,016–272,732,416) | 1.0035 |
| Sampled peak Chrome footprint (B) | 499,307,840 (492,262,336–501,012,160) | 494,507,328 (491,492,928–499,061,952) | 0.9904 |

Both cumulative 100× gates missed on this browser fixture. The 10,000-row worker results have a different scope. Run the browser comparison with identical spec, helper, sampler, dependencies, and configuration in both built trees, switching order between samples.

```sh
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  WORKER_BENCH_PROBE=footprint yarn test:browser --workers=1 formula-preview-16.spec.ts
```
