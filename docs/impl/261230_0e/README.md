# Architecture audit and implementation prompts

The goal is to shorten the path from a new operator idea to a working feature, with direct Node tests for workspace, compiler, operator, and worker behavior. Each implementation stage must also pursue the existing 100× performance ambition for both speed and peak memory and measure progress in isolation and over the full path. Use the shared [performance requirements](performance.md).

## Read and use

- [Audit and dependency rules](audit.md) traces the three flows, identifies duplicated work and implicit contracts, and maps findings to the four architecture priorities.
- [Operator conformance](operator-conformance.md) defines the proposed registry-driven Node suite and fixtures.
- [Prompt 1. Workspace actions](01-workspace-actions.md) is complete. Use the shipped cell-batch flow, its regression fixes, and the [verification and benchmark ledger](01-progress.md) as the starting point.
- [Prompt 2. Revision history and compilation](02-revision-history-and-compilation.md) is complete. Joins and other edits share an authoring execution step and authored data is separate from the runtime plan. See the [stage ledger](02-progress.md) for verification and open performance targets.
- [Prompt 02b. Workspace actions beyond cell batches](02b-workspace-actions.md) is implemented and independently verified. The remaining project mutations, revision selection, and the publication policy sit behind the workspace boundary in `src/application/workspace.ts`. See the [stage ledger](02b-progress.md) for the plan, verification, measurements, and remaining limitations.
- [Prompt 3. Worker boundary](03-worker-boundary.md) is implemented and independently verified. The worker protocol, manifest, handler, browser client, and preview selection service have separate boundaries. Generator parameter editing remains in the Inspector. See the [stage ledger](03-progress.md#independent-review) for the D1/D3 checks, stage-start comparisons, and open performance targets.
- [Prompt 4. Operator extension and conformance](04-operator-extension-and-conformance.md) is implemented and independently reviewed. All 42 built-in IDs have typed definitions and Node conformance fixtures. The review tightened persisted input validation, verified batch parity and buffer reuse, and carried forward the open whole-path performance targets. See the [review results and extension path](04-progress.md#independent-review).

All stages in this pack are implemented. The 100× speed and peak-memory targets remain open in the stage ledgers.

The [audit](audit.md) records the original architecture. The [Prompt 1 ledger](01-progress.md) contains the later verification and performance results.
