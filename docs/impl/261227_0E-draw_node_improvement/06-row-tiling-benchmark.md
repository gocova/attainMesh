# Full-run row-tiling benchmark

## Recorded results

The fixture contains 2,000 rows, 1,537 worlds, one Gaussian generated column, table sorting, and a downstream graph with 18 sequential arithmetic stages. It includes null cells, a published column with multiple consumers, and a short final batch at sizes 128 and 256. The recorded comparison used fresh local Node v26.7.0 worker threads on macOS 15.8 arm64, with one warm-up and five timed runs per configuration.

| World batch size | Median worker time before / after | Median wall time before / after | Peak backing buffers before / after |
|---:|---:|---:|---:|
| 32 | 830.15 / 831.13 ms | 874.73 / 868.27 ms | 1,754,009 / 1,754,009 bytes |
| 128 | 835.52 / 833.77 ms | 880.21 / 872.04 ms | 6,938,009 / 433,769 bytes |
| 256 | 813.44 / 815.19 ms | 856.15 / 852.90 ms | 13,850,009 / 865,769 bytes |

Tiled batch size 128 ran within 3 ms of batch size 32 and used 75% less backing-buffer memory. Batch size 32 followed the untiled path throughout. Wall time includes worker startup, snapshot transfer, and the completion reply. The backing-buffer count covers the executor’s tracked numeric values, validity arrays, row indices, and scratch pool.

Median peak RSS for the whole Node process, including its worker, was 164.98 MiB before and 158.66 MiB after at batch size 128. The untiled batch size 32 median was 157.20 MiB. Each median used three fresh processes. RSS includes the runtime, source data, and caches.

All 28 final-world summaries matched across the six configurations. All 28 explicit replays matched the batch summaries. The comparison also checked 2,500 paged rows across five worlds, including generated values, nulls, row IDs, ordering, and total row counts.

## Reproduce

From the repository root, use Node v26.7.0 for comparable measurements. The [benchmark runner](../../../scripts/benchmark-row-tiling.mjs) builds the fixture in memory and uses the same worker entry point as the app.

```sh
node --experimental-strip-types scripts/benchmark-row-tiling.mjs
```

The runner stages a temporary copy of the current source with the tiling call disabled to reproduce the untiled control. It removes that copy after execution. The recorded timings above used the original pre-tiling source snapshot. The control has the same untiled execution strategy and shares the current source for other behavior. The runner prints JSON lines for both variants at every batch size, then checks explicit replay and paged output. Use `quick` for one pass that compares the batch summaries.

A verification run of the saved runner reproduced all six buffer peaks and the exact replay checks. In that run the current batch sizes 32, 128, and 256 took 824.24, 837.39, and 820.13 ms in the worker, respectively.

Measure whole-process peak RSS separately. Each invocation runs the specified configuration in a fresh process and prints `maxRssKiB`. Repeat three times and take the median.

```sh
for trial in 1 2 3; do
  node --experimental-strip-types scripts/benchmark-row-tiling.mjs rss untiled 32
  node --experimental-strip-types scripts/benchmark-row-tiling.mjs rss untiled 128
  node --experimental-strip-types scripts/benchmark-row-tiling.mjs rss current 128
done
```

Run the targeted worker and replay tests with the following command.

```sh
node --experimental-strip-types --test tests/unit/simulation.test.mjs
```
