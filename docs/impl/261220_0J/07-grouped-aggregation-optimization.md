# Stage 6 / Increment 07 — Optional grouped indexed aggregation with baseline equivalence

Apply `docs/impl/COMMON-PROMPT.md` and this prompt. Work from the repository root.

**Specification anchors:** §§4.6, 4.9, 11.1.

## Feature preflight
Demonstrate repeated-mask scan bottleneck using measured benchmark; approve the grouped aggregation semantics, compatibility limits and a fallback. Stage 5 required, no ABI redesign without user approval.

## Task
Prototype a typed deterministic grouped reduction for applicable workloads preserving explicit contributor/destination masks, stable reduction ordering, units, validity, checked integer overflow, empty-group behavior and destination scopes. Keep fixed register ABI and external storage ownership. If group membership overlaps, preserve semantics or reject shortcut explicitly, rather than double counting/losing values. No GPU/WASM by default.
## Acceptance
Compare grouped/ungrouped kernels per world on distinct groups, overlapping memberships where supported, zero/invalid/empty and integer bounds; golden outputs and full policy comparison unchanged. Benchmark actual time and memory against matched baseline, report limitations. Leave default off if improvement or correctness unverified.

Stop after this increment. Follow the common prompt’s verification and handoff requirements.
