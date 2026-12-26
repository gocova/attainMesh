# Stage 9 / Increment 08 — Optional dispersion and sensitivity diagnostics

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** Set 0P accepted; explicitly approve this feature and any feature-specific prerequisites below. Other optional increments need not be completed.

**Specification anchors:** §§9.1–9.2, 11.4.

## Feature preflight
Approve diagnostic definitions, metric scope/weighting and presentation before implementation; Set 0P accepted (includes Stage 6 kernel gate). The MVP scenario×policy matrix is already available. Do not add automatic policy optimization or causal conclusions.

## Task
Implement Jensen diagnostic weighted_mean(f(A_i))−f(weighted_mean(A_i)) for compatible weights and common curve, with explicit scope and weighting. Report when comparison is inapplicable (different quota vs target-incentive weights, incompatible curves). Expand robustness summaries only as separately approved. If user wants decision-tree/Gini/entropy tail-driver attribution, first propose a separate contract (labels, features, leakage, validation, stability, noncausal interpretation); it is not specified as an MVP algorithm and must not be silently added.
## Acceptance
Equal weights A=.70,1.30 with f(x)=x up to 1, 1+1.5(x−1) above → individual mean factor 1.075, pooled 1, premium .075. Test linear curve zero premium, mixed/capped and unequal compatible weights; no assumption all curves convex, no changed payout. Verify scenario comparison semantics and noncausal labels. Report selected feature results only.


Keep required MVP behavior unchanged; separate explicit feature approval, benchmarks where applicable.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
