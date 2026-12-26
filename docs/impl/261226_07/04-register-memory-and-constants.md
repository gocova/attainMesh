# Stage 2 / Increment 04 — Implement fixed register memory and sealed constant segment

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§4.1–4.4, 14.2–14.3.

## Task
Present the Stage 2 preflight, confirming the approved ABI and encoding. Implement checked world-major working memory and immutable SRC and constants. Use true signed Int64 semantics (BigInt-compatible typed storage or DataView); keep all eight-byte offsets and alignment exact. Separate numerical buffers from initialized/validity metadata. No dynamic register banks/spills.

- Register bank order R0–R3[N], V0–V1[N], I0–I7, F0–F3. Derive W=48N+96 and use the §4.3 formulas; guard N, S, integer bounds, allocation size and world/entity indexes. Expose typed internal views safely; caller cannot mutate constants or SRC backing storage.
- Implement constant directory: uint32 K, entries at 4+8j / 8+8j for relative offset/type; codes 0 Int64, 1 Float64, 2 Int64 array, 4 Float64 array. Arrays start uint32 length then approved alignment padding and typed elements; no preceding header. Validate directory, type, bounds, length, alignment, representability, finite doubles and array binding shape.
- Allow legitimate zero as initialized and maintain distinct invalid/unwritten states. Define reset and incomplete final-batch behavior.

## Acceptance
For several N/S (including N=7, S=1 and other widths plus a partial tail), independently assert each register offset, no overlap, eight-byte alignment, exactly 18 banks and exact working bytes. Test 40×4096=7.875 MiB and 50×4096=9.75 MiB. Round-trip all constant codes, negative and >2^53 exact Int64, empty arrays, size/alignment; reject malformed/truncated/unknown/misaligned/out-of-range/nonfinite cases and size overflow. Mutation attempts through input or returned views cannot change sealed constants/SRC. Test zero vs unwritten and world isolation.


Implement memory and constants with native WASM f64/i64 (AssemblyScript preferred) and explicit byte offsets, checked u32/usize structural bounds, exact typed JS bridge, 8-byte aligned payloads, little-endian. Verify actual debug/optimized WASM round-trip and memory growth/view refresh, checked overflow, structured bounds/ownership, no aliases; use same ABI in any explicitly approved alternative. No f32 or implicit language object/struct layout.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
