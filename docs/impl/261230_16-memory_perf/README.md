# Simulation speed and memory

Implement these prompts in order. Each stage can ship independently after correctness and regression checks. Record any missed 100× target with the measured result and remaining bottleneck. Keep authored projects, exact replay, and browser workflows compatible.

| Prompt | Deliverable | Primary 100× target |
| --- | --- | --- |
| [01 · Broadcast fixed draws](01-broadcast-fixed-draws.md) | Represent eligible fixed draws as a scalar or one value per row and consume them directly | Fixed-draw producer and eligible consumer elapsed time and backing memory |
| [02 · Reuse buffer capacity](02-capacity-reuse.md) | Reuse backing buffers across tile shapes and short batches | Cumulative scratch backing allocation on a dense stochastic workload |
| [03 · Plan a scratch arena](03-planned-arena.md) | Assign scratch offsets from shapes and lifetimes, and fuse eligible operations into tile execution | Worker kernel time and backing memory on the declared fusion and streaming fixture |

## Baselines and fixtures

Freeze the production commit, workload manifests, parity oracle, and measurement harness before Prompt 01. Use the last accepted stage as each prompt's **stage baseline** and the frozen pre-Prompt 01 build as the **cumulative baseline**. Record both revisions. Also report the existing [Prompt 02 browser and worker findings](../261230_12/02-progress.md#independent-review) as context. Historical measurements are a reference and require a rerun for claims about this prompt set.

Use these cases throughout the pack.

- **F · Fixed draw.** Import the same deterministic 2,000-row and 10,000-row CSVs for both builds. Include typed formulas before and after a fixed draw, with ordinary values and nulls carried through the lineage. Run 1,537 worlds with batch 128 and a one-world tail. Add a row-bound fixed draw subcase with varying row values. Verify the result through a projection, a downstream arithmetic consumer, and a world-table page.
- **S · Dense stochastic control.** Use the same source, world axis, and lineage. Replace the fixed distribution with a seeded nondegenerate one. Run batch 128 with tiling and batch 32 with the normal path. Include mixed tile heights and a short final batch. Preserve draw identities and stream version.
- **A · Arena and fusion.** Freeze a numeric row-local chain with a fixed draw, a stochastic draw, shared intermediates, one fan-out, and a streamed summary. Declare all requested outputs before measuring. Include a full dense output control and a dynamic-layout control with filter or join, where appropriate.
- **Browser journey.** From navigation through import, formula authoring, simulation completion, first rendered preview, warm world change, global refresh, and rendered captured replay. Use the same requested outputs and user actions throughout. Verify the rendered cells and independently compare worker replies.

The worker fixture uses stable table, row, column, generator, and node IDs, plus the same seed, world keys, and settings snapshot on all builds. Exercise both tile boundaries and batch boundaries. Include worlds 0, 31, 32, 127, 128, 1535, and 1536, and include the first and last rows and rows on both sides of a tile boundary. Use all worlds and rows for differential checks on the smaller fixture, in addition to sampled replay on large runs.

## Measurement rules

- A 100× gate passes only when the reviewed median is at most **1% of the equivalent baseline median** for the same workload, scope, output contract, and metric. Report baseline and candidate values, their ratio, and ranges. Use five fresh worker or browser processes per variant, alternate order, and report cold and warm results separately. Use a declared warmup and enough repeated operations to resolve submillisecond paths. Mark an unavailable or zero-denominator ratio as unmeasured.
- Keep **elapsed time, peak live backing bytes, cumulative allocated backing bytes, and sampled process footprint** distinct. Charge capacity for a backing store once across all views. Record fixed storage, scratch, retained outputs, and reply buffers separately. Include arena reservation in cumulative allocation and charge its live capacity against the peak budget.
- Time isolated producers and consumers, worker request-to-reply, and browser event-to-verified DOM separately. Sample Chrome and its descendants across the full journey, including the renderer hosting the worker. Record sampling frequency and gaps. Collect allocator counters and CPU profiles in separate diagnostic runs if profiling alters timed behavior.
- Retain the **100× full browser elapsed-time and peak-footprint targets** as separate cumulative stretch gates. Recompute thresholds from the frozen baseline. For scale, 3.070 s and 567.3 MiB from the previous 10,000-row browser review would imply 30.7 ms and 5.673 MiB. Buffer churn or kernel improvements qualify only for their own metrics. [Architecture performance requirements](../261230_0e/performance.md)
- Across all stages, require exact cell values and validity, stable row and world identities, matching summary and page order, matching warning counts and failures, and reproducibility after a later draft edit. Compare against the frozen baseline and independent expected values where feasible. Test stale replies and cancellation if ownership, worker lifetime, or scheduling changes. Inspect the production diff for benchmark-only hooks.

Write a progress ledger beside each prompt when it is executed. Include source revisions, measured numerator and denominator, exact commands, parity results, and open targets. Run typecheck, affected unit and browser suites, and the production build for each stage.
