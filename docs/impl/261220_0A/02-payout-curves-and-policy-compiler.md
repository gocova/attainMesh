# Stage 3 / Increment 02 — Implement deterministic policy programs on the shared VM

Apply `docs/impl/COMMON-PROMPT.md` and this prompt. Work from the repository root.

**Specification anchors:** §§2.1, 3.3, 4.6, 6.4, 11.1–11.2.

## Task
Extend typed deterministic operator support with validated CURVE and incentive lowering; independently compile policy DAGs to the same VM, never a second evaluator. Policy nodes import commercial metrics, combine explicit KPI weights/normalizations, calculate compensable attainment, curve factor and target payout. R0 policy primary metric/unit may be payout; policy-local constants/scratch, no stochastic draw. Enabled=false gives zero for that obligation without changing underlying commercial metrics; handle undefined eligible input explicitly.
- Continuous piecewise-linear breakpoints; explicit clamp or linear_extrapolate. Reject duplicate/non-increasing/nonfinite breakpoints, negative factors, invalid configs and negative extrapolated factor, not silent clipping. No discontinuous cliffs/clawback or arbitrary rule evaluation. Respect approved units, static eligibility, distinct named output ports and payout components.

## Acceptance
Independently verify the §6.4 standard curve [0,0], [0.8,0.6], [1,1], [1.2,1.3], [1.5,1.75] at boundaries/interior/cap and both outside policies; validate malformed and negative results. Check multi-KPI weight changes vs independent curves, disabled component exactly zero, missing/invalid imported metric, unit/weight errors and explicit zero policy. Commercial DAG rejects incentive/policy dependencies. Assert real shared VM instruction execution.

Stop after this increment. Follow the common prompt’s verification and handoff requirements.
