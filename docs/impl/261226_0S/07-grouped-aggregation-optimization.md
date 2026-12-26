# Stage 9 / Increment 07 — Optional grouped indexed aggregation with baseline equivalence

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** Set 0P accepted; explicitly approve this feature and any feature-specific prerequisites below. Other optional increments need not be completed.

**Specification anchors:** §§4.6, 4.9, 11.1.

## Feature preflight
Demonstrate repeated-mask scan bottleneck using measured benchmark; approve the grouped aggregation semantics, compatibility limits and a fallback. Set 0P accepted (includes Stage 6 kernel gate), no ABI redesign without user approval.

## Task
Prototype a typed deterministic grouped reduction for applicable workloads preserving explicit contributor/destination masks, stable reduction ordering, units, validity, checked integer overflow, empty-group behavior and destination scopes. Keep fixed register ABI and external storage ownership. If group membership overlaps, preserve semantics or reject shortcut explicitly, rather than double counting/losing values. No additional GPU/backend or WASM acceleration rewrite by default; preserve the accepted existing VM target.
## Acceptance
Compare grouped/ungrouped kernels per world on distinct groups, overlapping memberships where supported, zero/invalid/empty and integer bounds; golden outputs and full policy comparison unchanged. Benchmark actual time and memory against matched baseline, report limitations. Leave default off if improvement or correctness unverified.


Functional GROUP_SUM already required; this is optional measured acceleration, not first delivery of grouping.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
