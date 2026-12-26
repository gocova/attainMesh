# Stage 9 / Increment 04 — Optional estimation and shrinkage of input assumptions

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** Set 0P accepted; explicitly approve this feature and any feature-specific prerequisites below. Other optional increments need not be completed.

**Specification anchors:** §§8.3, 11.4.

## Feature preflight
Approve data inputs and priors, estimation target and comparability. Set 0P accepted (includes Stage 6 kernel gate); if applying categorical priors to mixture configurations, require accepted mixture feature. Estimation never modifies earned pay or actual recorded attainment.

## Task
Implement explicit categorical Dirichlet-multinomial smoothing (group_count + alpha×population_probability)/(n+alpha) with nonnegative counts, normalized prior and documented strength. Convert to p/q with degenerate cases handled. Distinguish predictive variability and uncertainty; preserve raw observations and provenance. For lognormal estimation, only if separately approved with repeated-observation design and arithmetic/log-space distinction. Do not label simple fixed-weight smoothing classical James–Stein.
## Acceptance
n=0 returns prior with valid positive prior strength; large n with fixed proportions approaches observed rates, normalized categorical probabilities, invalid counts/priors/strength, exact p/q examples and transparent input assumptions. Validate estimated profiles through existing provider contracts and show no impact on actual pay; no automatic optimization.


Keep required MVP behavior unchanged; separate explicit feature approval, benchmarks where applicable.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
