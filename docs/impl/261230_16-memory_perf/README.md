# Simulation speed and memory

Implement these prompts in order. Each stage can ship independently after correctness and regression checks. Record any missed 100× target with the measured result and remaining bottleneck. Keep authored projects, exact replay, and browser workflows compatible.

| Prompt | Deliverable | Primary 100× target |
| --- | --- | --- |
| [01 · Broadcast fixed draws](01-broadcast-fixed-draws.md) | Bulk-fill dense fixed draws, then let eligible producers and consumers use compact storage | Fixed-draw producer and eligible consumer elapsed time and backing memory |
| [02 · Reuse buffer capacity](02-capacity-reuse.md) | Reuse backing buffers across tile shapes and short batches | Cumulative scratch backing allocation on a dense stochastic workload |
| [03 · Make world previews formula-aware](03-formula-aware-preview.md) | Reuse a prepared row layout across world changes and evaluate eligible draws on the requested page | Warm preview worker time and peak backing bytes for the same formula-after-generation lineage |
| [04 · Plan a scratch arena](04-planned-arena.md) | Prototype lifetime-based storage and measure eligible fusion as a separate change | Worker kernel time and backing memory on the declared fusion and streaming fixture |

## Stage status

- **Prompt 01 — Implemented and independently reviewed.** Fixed-draw projection passed the 100× backing-buffer gate. Elapsed time passed the 100× threshold in some isolated runs and fell short in others. The full worker handler fell short of both 100× gates, and the whole-browser elapsed and footprint gates remain unmeasured. See the [Prompt 01 progress ledger](01-progress.md) for scope, first and repeat timings, and verification.
- **Prompt 02 — Implemented and independently reviewed.** Tiled fixture S cumulative scratch backing fell from 230,984,154 B to 293,328 B (787.5×), meeting the stage's 100× allocation gate. Peak charged backing fell about 2×. The 100× elapsed and peak-memory gates remain open. See the [Prompt 02 progress ledger](02-progress.md).
- **Prompt 03 — Implemented and independently reviewed.** Fixture P primary draw backing fell from 90,000 to 900 B (100×). Warm handler time fell from 8.03 to 0.32 ms (25.4×), and the 100× elapsed gate remains open. The review resolved the measured cold control regression and verified captured replay after draft edits. The 230-row cumulative browser journey and sampled footprint missed their 100× gates. See the [Prompt 03 progress ledger](03-progress.md).
- **Prompt 04 — Pending.** Do not start the next prompt without its own plan/ledger.

Generator parameter editing remains in the Inspector through the existing `GeneratorEditor` and `GenerateColumnInspector`; that authoring recommendation is recorded in the Prompt 01, Prompt 02, and Prompt 03 ledgers.

## Allocator scope

Build the allocator as a browser-worker layer over JavaScript `ArrayBuffer` storage. Chrome provides the backing memory. The worker manages aligned offsets, typed-array views, reuse, and budget accounting. Use jemalloc's size-class allocation and Velox's capacity accounting as design references.

Start with the [capacity pool](02-capacity-reuse.md). In [Prompt 04](04-planned-arena.md), compare a jemalloc-inspired size-class slab allocator with a planned JavaScript arena and a hybrid that uses planned slots for predictable intermediates. Apply Velox-inspired reservation and budget accounting to all variants. Keep escaping results and transferable replies on independently owned backing stores. The [allocator benchmark protocol](04-allocator-benchmark.md) defines the comparison, including optional WebAssembly linear memory and Fibonacci buddy experiments.

## Findings that motivate the work

The earlier 261230_12 benchmark used 10,000 rows and 1,537 worlds in batches of 128. Its reviewed build (`ecaafb0`) completed the journey in 3.070 s at a sampled Chrome peak of 567.3 MiB. The incoming build took 3.152 s and peaked at 637.3 MiB. Use the frozen baselines below for this pack's ratios.

- Generated draws dominated the reviewed worker profile. The sampler and generation loop accounted for about 80% of sampled active CPU, including per-cell work for a fixed draw. The reviewed worker completed the run in 446.3 ms.
- Both builds allocated about 110.3 MiB of typed-array backing cumulatively, with a tracked pool peak of about 286 KiB. Sampled worker backing storage peaked near 49 MiB in the incoming build and 1.5 MiB after review. Track allocation churn and sampled worker storage separately.
- A row-local formula after Generate column used full-table preview replay. Moving the same independent formula before generation in a diagnostic control reduced the reviewed warm input-to-DOM median from 14.1 to 2.5 ms. Keep the original authored order for the optimization benchmark. The reviewed cold completed preview took about 100 ms, including about 58 ms from reply to rendered cells.

## Baselines and fixtures

Freeze the production commit, workload manifests, parity oracle, and measurement harness before Prompt 01. Use the last accepted stage as each prompt's **stage baseline** and the frozen pre-Prompt 01 build as the **cumulative baseline**. Record both revisions. Reuse the repository's browser, worker, and row-tiling benchmark harnesses where they support the same workload. Keep new fixtures and probes outside production code. See the [Prompt 02 review](../261230_12/02-progress.md#independent-review) for the isolated Node comparison.

Use these cases throughout the pack.

- **F · Fixed draw.** Import the same deterministic 2,000-row and 10,000-row CSVs for both builds. Include typed formulas before and after a fixed draw, with ordinary values and nulls carried through the lineage. Run 1,537 worlds with batch 128 and a one-world tail. Add a row-bound fixed draw subcase with varying row values. Verify the result through a projection, a downstream arithmetic consumer, and a world-table page.
- **S · Dense stochastic control.** Use the same source, world axis, and lineage. Replace the fixed distribution with a seeded nondegenerate one. Run batch 128 with tiling and batch 32 with the normal path. Include mixed tile heights and a short final batch. Preserve draw identities and stream version.
- **P · Formula-aware world preview.** Keep the final formula after Generate column on both builds. Measure the first completed page, a warm world change, a warm page change, draft preview after a referenced global edit, and captured replay. Use a nondegenerate stochastic draw that passes the existing finite-draw proof so a warm world change exercises page-local sampling. Add formula-dependent sort and filter variants, a short final page, and a case with a failure outside the requested page. Use the formula-before-generation variant as a diagnostic control.
- **A · Arena and fusion.** Freeze a numeric row-local chain with a fixed draw, a stochastic draw, shared intermediates, one fan-out, and a streamed summary. Declare all requested outputs before measuring. Include a full dense output control and a dynamic-layout control with filter or join, where appropriate.
- **Browser journey.** From navigation through import, formula authoring, simulation completion, first rendered preview, warm world change, global refresh, and rendered captured replay. Use the same requested outputs and user actions throughout. Verify the rendered cells and independently compare worker replies.

The worker fixture uses stable table, row, column, generator, and node IDs, plus the same seed, world keys, and settings snapshot on all builds. Exercise both tile boundaries and batch boundaries. Include worlds 0, 31, 32, 127, 128, 1535, and 1536, and include the first and last rows and rows on both sides of a tile boundary. Use all worlds and rows for differential checks on the smaller fixture, in addition to sampled replay on large runs.

## Measurement rules

- A 100× gate passes only when the reviewed median is at most **1% of the equivalent baseline median** for the same workload, scope, output contract, and metric. Report baseline and candidate values, their ratio, and ranges. Use five fresh worker or browser processes per variant, alternate order, and report cold and warm results separately. Use a declared warmup and enough repeated operations to resolve submillisecond paths. Mark an unavailable or zero-denominator ratio as unmeasured.
- Report **elapsed time, peak charged backing capacity, cumulative allocated backing bytes, sampled worker-isolate memory, and sampled Chrome process footprint** separately. Charge the full backing store once across views. Track live requested bytes, size-class rounding and alignment overhead, and reusable idle capacity within that reservation. Releasing a slot makes its range reusable while the backing store still counts toward reserved capacity. Break out fixed storage, scratch, retained outputs, and reply buffers. Include initial reservations, replacements, and any memory growth in cumulative allocation. Report worker heap and external backing storage with their sampling limits when isolate measurements are available.
- Time the isolated producer and consumer, the worker handler and request-to-reply interval, and the browser event-to-verified DOM interval separately. Record worker startup, request clone, and reply-to-render as separate spans where measured. Use in-page DOM markers to separate rendering from automation polling. Sample Chrome and its descendants across the full journey, including the renderer hosting the worker. Record sampling frequency and gaps. Collect allocator counters and CPU profiles in separate diagnostic runs if profiling alters timed behavior.
- Keep the **100× full browser elapsed-time and peak-footprint targets** as separate cumulative stretch gates. Recompute thresholds from the frozen baseline and report the idle browser footprint for context. An isolated reduction applies to its measured scope. Report a whole-browser target as open if the result misses it, including when browser startup or idle footprint exceeds the threshold. [Architecture performance requirements](../261230_0e/performance.md)
- Across all stages, require exact cell values and validity, stable row and world identities, matching summary and page order, matching warning counts and failures, and reproducibility after a later draft edit. Compare against the frozen baseline and independent expected values where feasible. Check signed zero and validity at the execution boundary and verify the existing serialization behavior separately. Test stale replies and cancellation if ownership, worker lifetime, or scheduling changes. Inspect the production diff for benchmark-only hooks.

Write a progress ledger beside each prompt when it is executed. Include source revisions, measured numerator and denominator, exact commands, parity results, and open targets. Run typecheck, affected unit and browser suites, and the production build for each stage.
