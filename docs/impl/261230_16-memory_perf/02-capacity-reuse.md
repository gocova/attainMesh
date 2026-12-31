# Prompt 02 · Reuse buffer capacity across tiles

Start after [Prompt 01](01-broadcast-fixed-draws.md). Use the [shared plan](README.md) and fixture S to keep the primary comparison informative after fixed draws use compact storage.

## Implementation

- Trace pool misses by requested length, backing capacity, element type, tile shape, batch width, and reason for discard. Distinguish new backing allocations from typed-array views. Measure fixture S on the exact stage baseline. Use the earlier 110.3 MiB cumulative allocation and 286 KiB tracked peak as evidence of churn on the historical fixed-draw workload.
- Extend the existing JavaScript buffer pool with size classes based on measured request sizes and alignments. Lease compatible capacity and expose typed-array views of the requested logical length. Use standalone `ArrayBuffer`s or slices of bounded slabs according to the measured shape mix. Audit the exact-length free list, pressure eviction, and the unconditional idle clear on a batch-width change. Verify that an eligible short final batch can reuse larger capacity while the budget still applies.
- Separate backing-store accounting from lease lifetimes. Charge full capacity once across views, including live leases, reusable idle storage, borrowed buffers charged by the executor, and row-index buffers. Track requested bytes and rounding or alignment waste separately. A range becomes reusable when its final lease and alias are released. A slab remains charged while the pool retains it or any live alias keeps it reachable. Initialize the used values and validity range before reuse, and give escaping results and transferable replies independently owned backing.
- Keep leases scoped to the existing executor, run, or preview session. A completed or cancelled simulation currently terminates its worker. Measure warm reuse where the worker actually survives. Cover partial failures after allocation and before a producer publishes its output, with clear ownership for releasing reservations and leases.

## 100× benchmark gates

| Scope | Reference | Pass condition |
| --- | --- | --- |
| Cumulative dense scratch backing allocation | Fixture S, tiled worker execution, from first scratch reservation to final summary over 1,537 worlds | Allocate at most 1% of the stage-baseline backing bytes over the interval. Count initial reservations, replacements, and tail batches. If that baseline were 110.3 MiB, the cap would be 1.103 MiB. |
| Peak memory and elapsed time | Same worker run and full browser journey | Report stage and cumulative ratios separately. Pass a 100× claim on each metric only if it independently meets the shared threshold. |
| Allocation attribution | Same seeded workload with diagnostic counters | Report backing allocations, peak reserved and live bytes, idle capacity, size-class waste, and misses by shape. Separate warm reuse from a fresh worker. |

Compare the size-class pool with the exact-length baseline on small and large inputs. Measure the untiled control and an allocation-budget boundary. Use misses and rounding waste to identify whether irregular requests merit a separate allocator experiment in Prompt 04. Report allocation reductions separately from GC timing and sampled worker memory. Flag reproducible latency or peak-memory regressions and explain any increase in idle capacity.

## Exact replay checks

- Compare stochastic values bit for bit across normal, batched, and tiled execution and against the pre-stage worker reply. Check validity separately and preserve seed, world, row, node, and stream identities. Cover boundary worlds, the final one-world batch, and rows where tile sizes differ.
- Exercise longer and shorter leases after nonzero data and mixed validity. Cover overlapping consumer lifetimes, row-index aliases, a partial allocation failure, and budget enforcement with idle capacity. Check that each view stays correct through its final consumer and that a completed summary or page stays stable across subsequent scratch reuse.
- Verify cancellation and recovery through the existing worker lifecycle. Check lease cleanup after recoverable failure in a surviving executor or session, and fresh-run parity after termination. Reopen the captured run after a draft edit and compare exact replay and rendered pages.
