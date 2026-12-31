# Prompt 04 · Plan a scratch arena from shapes and lifetimes

Start after [Prompt 03](03-formula-aware-preview.md). Use the [shared plan](README.md). Profile the accepted pool first. Prototype the planned path for eligible worker graphs and retain the existing executor for other graphs. Review the arena-only results before extending the prototype to fusion.

## Implementation

- Lower the graph to explicit storage classes for scalar broadcasts, world-invariant row vectors, reusable world tiles, and retained outputs. Use row count, world count, tile geometry, element width, validity and index storage, and alignment to calculate capacities. Resolve dynamic row sets before committing the dependent layout, or use a checked fallback.
- Determine each intermediate's first write and final consumer, including aliases, branches, requested outputs, summaries, and preview reads. Track byte-range lifetimes for reuse and backing-store identity for accounting. Sharing a backing store is safe across distinct live ranges or across non-overlapping lifetimes. Reserve the bounded arena before entering the tile loop, charge its full reservation and any overflow storage, and validate the largest supported batch and its tail. Keep escaping outputs and worker replies owned separately and include any copy-out in the measurement.
- Move eligible world-invariant work before the tile loop. Prototype fusion of generated values with adjacent row-local operations and the streamed summary. Keep observable intermediates and dense requested outputs available according to the declared output contract. Honor diagnostic ordering, null propagation, seed and draw identity, and floating-point evaluation order.
- Reuse invariant preparation from Prompt 03 where both worker paths can share it safely. Keep the formula-aware preview parity and timing checks in the regression gate.
- Compare the accepted capacity pool, arena-only execution, and arena plus fusion on the same declared outputs. Attribute savings to lifetime planning, elimination of intermediates, or reduced execution. Record eligibility and fallback, plus any miss against the budget or performance target. Keep the pool as the production path for cases where the prototype gives no repeatable benefit.

## 100× benchmark gates

| Scope | Reference | Pass condition |
| --- | --- | --- |
| Streamed worker kernel elapsed time | Fixture A, same declared summary and any requested intermediates, unfused execution in the frozen cumulative baseline | Candidate median at most 1% of baseline. Count storage planning and reservation, work for every requested world, summary construction, and output copy-out. Report the incremental ratio against Prompt 03 separately. |
| Streamed peak backing memory | Same fixture and output contract | Candidate peak at most 1% of the frozen baseline. Include the arena, retained outputs, and fallback allocations. Record cumulative allocated bytes and arena utilization separately. |
| Browser and worker end to end | Shared F, S, P, A, and browser journey | Compare stage and cumulative elapsed time and peak memory. Each full-path 100× gate passes only at the shared threshold. Run a dense-output control to show the cost of its required backing storage. |

Use the same output contract in the baseline and candidate. If the baseline already tiles or streams a requested output, measure that production path. Keep the 100× result open if fixture A still requires significant per-world stochastic work or dense output.

## Exact replay checks

- Differentially verify unfused, fused, normal, batched, and tiled execution on small complete outputs and large boundary replays. Assert exact stochastic values, validity, row order, world IDs, summaries, and warning or error behavior. Include a reduction where changing accumulation order would change the result.
- Cover fan-out, an intermediate requested for replay, an operator returning an alias, multiple live outputs, and a late dense materialization. Check that simultaneously live values use disjoint writable ranges and that replies and retained results remain stable after later tiles.
- Exercise a dynamic filter and join, empty tables, a short final batch, budget rejection, and cancellation followed by a clean run. Verify strict parity through fallback activation.
- Compare cold and warm preview pages and captured replay after a global value edit and an authored formula revision. Verify the full row layout and diagnostics when a formula drives a filter or sort, including invalid or warned rows outside the displayed page.
