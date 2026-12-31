# Prompt 04 · Allocator comparison protocol

Use this protocol within [Prompt 04](04-planned-arena.md). The goal is to measure whether allocation decisions made at runtime improve memory use on irregular workloads, and how much advance knowledge of sizes and lifetimes helps on regular workloads. Build the primary variants over JavaScript `ArrayBuffer` storage in the existing browser worker.

## Variants

| Variant | Storage policy |
| --- | --- |
| Accepted capacity pool | Use the [Prompt 02 pool](02-capacity-reuse.md) as the stage control. |
| Runtime JavaScript slab allocator | Group requests by measured size and alignment. Allocate aligned blocks from bounded slabs, track free blocks with a bitmap or free list, and reuse a block after its final consumer releases it. Size large or rare requests separately so they do not force each ordinary slab to grow. |
| Planned JavaScript arena | Assign aligned offsets before execution using known sizes and final consumers. For runtime-sized requests, use the accepted capacity pool. |
| Hybrid arena and runtime slabs | Use the same planned slots for known lifetimes. Substitute the runtime slab allocator for the arena's runtime fallback. |

Use jemalloc's size classes and slab reuse as design references. Use Velox's separation of reservation accounting and memory-pressure policy as a design reference. In JavaScript, a released block is available for reuse immediately. Its backing store stays charged while the allocator retains it or a view keeps it reachable. Drop fully idle slabs under budget pressure and measure eventual reclamation through worker and browser memory samples. Use independently owned storage for retained results and transferable replies in every variant. [Meta on jemalloc](https://engineering.fb.com/2026/03/02/data-infrastructure/investing-in-infrastructure-metas-renewed-commitment-to-jemalloc/), [Velox allocator comparison](https://velox-lib.io/blog/war-of-the-allocators/)

## Head-to-head benchmark

1. **Replay the same allocation trace.** Capture requests, byte sizes, alignments, aliases, final releases, and output lifetimes from the accepted executor with a benchmark-only probe. Freeze traces for regular tiles, mixed tile heights and the short tail, dynamic filter or join output, and fan-out with overlapping lifetimes. Give the planned variant the sizes and lifetimes the real planner can derive before execution. Feed requests resolved at runtime to each variant at the same execution point. Verify view contents and lifetimes against the trace.
2. **Run the same unfused executor.** Benchmark the accepted pool, runtime slabs, arena, and hybrid on [fixtures S and A](README.md#baselines-and-fixtures). Hold operator order, kernels, tile and batch sizes, requested outputs, worker lifecycle, memory budget, and reply copy-out constant. Include a budget-pressure case with enough live requests to force reuse, fallback, or the expected rejection. Run the shared browser journey to see whether worker gains reach the rendered result.
3. **Report each cost separately.** Measure cold planning and reservation, warm allocator CPU time and request-to-reply time, and end-to-end browser latency. Count backing allocations and growth, cumulative allocated bytes, peak charged capacity, peak live requested bytes, idle reserved capacity, rounding and alignment waste, and fallbacks or rejected leases. Record worker-isolate memory and sampled whole-Chrome footprint separately. Include the full capacity of initial slabs and arenas in both cumulative and peak metrics. Compare cold and surviving-session warm runs under the [shared measurement rules](README.md#measurement-rules).
4. **Judge against both controls.** Report planned arena ÷ runtime slabs and planned arena ÷ hybrid for time and each byte metric, plus each variant against the accepted pool. Apply the 100× threshold only to an equivalent interval and metric with a positive baseline. Keep Prompt 04's cumulative gates tied to the frozen production baseline. Prefer the simplest variant that shows a repeatable gain on its intended workload and passes budget and replay checks.

## Optional WebAssembly and buddy variants

- **WebAssembly linear memory.** Reuse the JavaScript arena's slot offsets, alignment, lifetimes, and budget in a pre-sized Wasm memory. First have the same JavaScript kernels consume typed views over both backing types to isolate the storage change. If a numeric or fused kernel moves into Wasm, compare it separately with the same Wasm storage and unchanged output contract. Measure instantiation, memory reservation and growth, host calls, copies, kernel time, and full request latency separately. Batch host calls at tile or kernel boundaries. If a growth fallback is supported, reacquire views as needed and test that existing consumers and outputs stay valid.
- **Fibonacci buddy allocation.** Consider it for irregular requests that are released independently when the runtime slab trace shows frequent misses or rounding waste. Compare against the same runtime slab requests and budget. Report split and coalescing cost, rounding waste, and largest available aligned range under pressure. Keep planned slot placement for predictable intermediates.

## Exact replay and ownership checks

Apply [Prompt 04's exact replay checks](04-planned-arena.md#exact-replay-checks) to every variant that enters worker execution. Assert bitwise stochastic parity, validity, diagnostics, and stable captured replay across batch sizes and after a later draft edit. Exercise non-overlapping reuse, simultaneous aliases, final-tail reuse, partial failure, cancellation, and budget rejection. Verify that transferred replies and retained results survive scratch reuse. For Wasm, include parity across the JS boundary and any supported memory growth path.
