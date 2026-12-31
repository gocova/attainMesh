# Prompt 03 · Plan a scratch arena from shapes and lifetimes

Start after [Prompt 02](02-capacity-reuse.md). Use the [shared plan](README.md). Profile the accepted pool first. Prototype the planned path for eligible worker graphs and retain the existing executor for other graphs.

## Implementation

- Lower the graph to explicit storage classes for scalar broadcasts, world-invariant row vectors, reusable world tiles, and retained outputs. Use row count, world count, tile geometry, element width, validity storage, and alignment to calculate capacities. Resolve dynamic row sets before committing the dependent layout, or use a checked fallback.
- Determine each intermediate's first write and final consumer, including aliases, branches, summaries, and preview reads. Assign aligned offsets only across non-overlapping lifetimes. Reserve the bounded arena before entering the tile loop. Charge the full reservation and any overflow storage to the budget. Keep worker reply and retained snapshot storage separate.
- Move eligible world-invariant work before the tile loop. Prototype fusion of generated values with adjacent row-local operations and the streamed summary. Keep observable intermediates and dense requested outputs available according to the declared output contract. Honor diagnostic ordering, null propagation, seed and draw identity, and floating-point evaluation order.
- Reuse the invariant row layout and prepared stages for page-local preview where the planner can preserve full-execution validation. Resolve a dependent sort or filter once per snapshot before using pages. Track cold preview setup and DOM rendering separately from the worker kernel.
- Measure the planned path independently from fusion so the results attribute savings to lifetime planning, elimination of intermediates, or reduced execution. Keep the fallback and any budget rejection explicit.

## 100× benchmark gates

| Scope | Reference | Pass condition |
| --- | --- | --- |
| Streamed worker kernel elapsed time | Fixture A, same declared summary and any requested intermediates, unfused execution in the frozen cumulative baseline | Candidate median at most 1% of baseline. Count arena reservation, work for every requested world, and summary construction. Report the incremental ratio against Prompt 02 separately. |
| Streamed peak backing memory | Same fixture and output contract | Candidate peak at most 1% of the frozen baseline. Include the arena, retained outputs, and fallback allocations. Record cumulative allocated bytes and arena utilization separately. |
| Browser and worker end to end | Shared F, S, A, and browser journey | Compare stage and cumulative elapsed time and peak memory. Each full-path 100× gate passes only at the shared threshold. Run a dense-output control to show the cost of its required backing storage. |

Use the same output contract in the baseline and candidate. If the baseline already tiles or streams a requested output, measure that production path. Keep the 100× result open if fixture A still requires significant per-world stochastic work or dense output.

## Exact replay checks

- Differentially verify unfused, fused, normal, batched, and tiled execution on small complete outputs and large boundary replays. Assert exact stochastic values, validity, row order, world IDs, summaries, and warning or error behavior. Include a reduction where changing accumulation order would change the result.
- Cover fan-out, an intermediate requested for replay, an operator returning an alias, multiple live outputs, and a late dense materialization. Check that two simultaneously live values never share writable storage and that their JSON or structured-cloned results remain stable after later tiles.
- Exercise a dynamic filter and join, empty tables, a short final batch, a budget rejection, and cancellation followed by a clean reuse of the worker. Verify strict parity through fallback activation.
- Compare cold and warm preview pages and captured replay after a global value edit and an authored formula revision. Verify the full row layout and diagnostics when a formula drives a filter or sort, including invalid or warned rows outside the displayed page.
