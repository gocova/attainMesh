# Stage 4 / Increment 02 — Implement deterministic policy programs on the shared VM

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§2.1, 3.3, 4.6, 6.4, 11.1–11.2.

## Task
Extend typed deterministic operator support with validated CURVE and incentive lowering; independently compile policy DAGs to the same VM, never a second evaluator. Policy nodes import commercial metrics, combine explicit KPI weights/normalizations, calculate compensable attainment, curve factor and target payout. R0 policy primary metric/unit may be payout; policy-local constants/scratch, no stochastic draw. Enabled=false gives zero for that obligation without changing underlying commercial metrics; handle undefined eligible input explicitly.
- Continuous piecewise-linear breakpoints; explicit clamp or linear_extrapolate. Reject duplicate/non-increasing/nonfinite breakpoints, negative factors, invalid configs and negative extrapolated factor, not silent clipping. No discontinuous cliffs/clawback or arbitrary rule evaluation. Respect approved units, static eligibility, distinct named output ports and payout components.

## Acceptance
Independently verify the §6.4 standard curve [0,0], [0.8,0.6], [1,1], [1.2,1.3], [1.5,1.75] at boundaries/interior/cap and both outside policies; validate malformed and negative results. Check multi-KPI weight changes vs independent curves, disabled component exactly zero, missing/invalid imported metric, unit/weight errors and explicit zero policy. Commercial DAG rejects incentive/policy dependencies. Assert real shared VM instruction execution.


Keep original standard curve; Quick linear policy template in subsequent increment. Negative signed commercial validity requires explicit compatible nonnegative policy, no negative clawback or implicit clip.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
