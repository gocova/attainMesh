# Prompt 02 · Reuse buffer capacity across tiles

Start after [Prompt 01](01-broadcast-fixed-draws.md). Use the [shared plan](README.md) and fixture S to keep the primary comparison informative after fixed draws use compact storage.

## Implementation

- Trace pool misses by requested length, backing capacity, element type, tile shape, batch width, and reason for discard. Distinguish new backing allocations from typed-array views. Reproduce the previous diagnostic in which 110.3 MiB was allocated cumulatively while the tracked pool peak was about 286 KiB. Treat those numbers as workload context.
- Extend the existing buffer pool to lease storage by capacity and expose a view of the requested length. Cover mixed tile heights, the short final batch, and repeated runs or preview requests as supported by the existing worker lifecycle. Use measured shapes to choose capacities and bound retained idle space.
- Charge full backing capacity against the existing memory budget. Track ownership and aliases until their last consumer completes. Define how reused values and validity are initialized. Keep retained results and published reply buffers independent of reusable scratch. Exercise cancellation and partial failure when leases are live.

## 100× benchmark gates

| Scope | Reference | Pass condition |
| --- | --- | --- |
| Cumulative dense scratch backing allocation | Fixture S, tiled worker execution, from first scratch reservation to final summary over 1,537 worlds | Allocate at most 1% of the stage-baseline backing bytes over the interval. Count initial reservations, replacements, and tail batches. If that baseline were 110.3 MiB, the cap would be 1.103 MiB. |
| Peak memory and elapsed time | Same worker run and full browser journey | Report stage and cumulative ratios separately. Pass a 100× claim on each metric only if it independently meets the shared threshold. |
| Allocation attribution | Same seeded workload with diagnostic counters | Report backing allocations, requested bytes, allocated capacity, peak live capacity, and misses by shape. Separate warm reuse from a fresh worker. |

Compare small and large inputs. Measure the untiled control and an allocation-budget boundary. Flag reproducible latency or peak-memory regressions and explain any increase in idle capacity.

## Exact replay checks

- Compare stochastic values bit for bit across normal, batched, and tiled execution and against the pre-stage worker reply. Check validity separately and preserve seed, world, row, node, and stream identities. Cover boundary worlds, the final one-world batch, and rows where tile sizes differ.
- Exercise reuse across differing lengths, including a shorter lease after nonzero data and mixed validity. Assert that aliasing views stay correct until their final consumer and that a completed summary or transferred page never changes when scratch is reused.
- Verify cancelled or failed requests release their leases and a subsequent run gives the same outputs as a fresh worker. Reopen the captured run after a draft edit and compare exact replay and rendered pages.
