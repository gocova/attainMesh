# Stage 1 / Increment 03 — Implement typed external LOAD/STORE for commercial intermediates

Apply `docs/impl/COMMON-PROMPT.md` and this prompt. Work from the repository root.

**Specification anchors:** §§4.7–4.9, 3.2, 14.3.

## Task
Implement host-managed indexed storage separate from the 18 registers. Descriptors include stable logical slot ID, compiled numeric index, type/shape N or 1, unit, owner/access/lifetime, entity-space/world identity, validity and scope. Resolve numeric slot indexes before execution. Implement VM LOAD/STORE as explicit copies, not register aliases. Create commercial run-local writable namespace now; preserve the boundary for read-only published imports and private policy storage in Stage 3.

- Validate bounds, shapes/types, access, validity and world ID alignment, and reject read-before-store. Handle global world IDs rather than confusing them with batch-local slots; release temporary storage at a clearly documented boundary.
- Keep durable data external rather than promoting additional register banks or saving scratch across node entries. Use safe copy semantics for source and destination values and validity.

## Acceptance
Test population/scalar Float64 and Int64 slots, isolated worlds, write→register mutation→load captures original, load→register mutation leaves slot unchanged, invalid/uninitialized read, incompatible shape/type or wrong scope/index/owner/world, and partial batch indexing. Integrate instructions into deterministic interpreter tests. Snapshot sealing and policy cross-namespace integration remain Stage 3.

Stop after this increment. Follow the common prompt’s verification and handoff requirements.
