# Stage 6 / Increment 01 — Implement bounded multi-world/multi-policy execution

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** Set 0G accepted.

**Specification anchors:** §§2.2, 4.3, 4.7–4.9, 6.2, 10, 11.3.

## Task
Present Stage 6 preflight: runner modes, memory budget strategy, snapshot contract, reporting storage, test fixture/progress and cancellation. Implement batch iteration with global world IDs, deterministic final partial batch, configurable batch size/checks, one commercial evaluation per requested world per generation, and multiple policy evaluations sharing that evaluated batch.
- Support retained full exposed-slot snapshot and bounded batch-source/replay mode. Estimate memory for working buffers, validity, immutable constants/SRC, slots, policy scratch and retained statistics; validate actual allocation limits. Make retention decisions explicit under configured budget. If retained data is insufficient for future policy evaluation, require explicit deterministic regeneration and disclose it; never claim full reuse.
- Preserve completed/incomplete distinction and clean run-owned mutable storage on error/cancel. Observe cancellation/progress at safe external batch boundaries; no partial snapshot/risk summaries reported as complete. Exact statistics later need retained selected outcomes or an equivalent exact method.

## Acceptance
Compare same simulation IDs and all retained metrics/payouts at widths 1, odd width with tail, and larger batch; full-retained vs bounded policy run. Test invalid dimensions, memory estimate including external data, rejected/insufficient budget, partial final batch, cancellation/exception midrun, status/progress and cleanup. Instrument number of commercial evaluations and provider calls. No performance claims until benchmark.


Use configured preview 2,000, Quick 10,000, Advanced 50,000, batch request 4096 and managed buffer budget 256 MiB; budget includes WASM memory/validity/slots/bridge copies and results as applicable. Selected-node capture bounded; preserve complete vs incomplete and world IDs. No latency claim.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
