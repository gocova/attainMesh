# Stage 2 / Increment 06 — Implement typed external LOAD/STORE for commercial intermediates

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§4.7–4.9, 3.2, 14.3.

## Task
Implement host-managed indexed storage separate from the 18 registers. Descriptors include stable logical slot ID, compiled numeric index, type/shape N or 1, unit, owner/access/lifetime, entity-space/world identity, validity and scope. Resolve numeric slot indexes before execution. Implement VM LOAD/STORE as explicit copies, not register aliases. Create commercial run-local writable namespace now; preserve the boundary for read-only published imports and private policy storage in Stage 4.

- Validate bounds, shapes/types, access, validity and world ID alignment, and reject read-before-store. Handle global world IDs rather than confusing them with batch-local slots; release temporary storage at a clearly documented boundary.
- Keep durable data external rather than promoting additional register banks or saving scratch across node entries. Use safe copy semantics for source and destination values and validity.

## Acceptance
Test population/scalar Float64 and Int64 slots, isolated worlds, write→register mutation→load captures original, load→register mutation leaves slot unchanged, invalid/uninitialized read, incompatible shape/type or wrong scope/index/owner/world, and partial batch indexing. Integrate instructions into deterministic interpreter tests. Snapshot sealing and policy cross-namespace integration remain Stage 4.


Bridge-owned memory has explicit lifetimes, copies and checked offsets; refresh views after WASM memory growth, never store JS backing aliases in snapshots. Test copy/mutation and bounds through actual chosen target interface.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
