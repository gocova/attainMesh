# Stage 6 / Increment 04 — Optional estimation and shrinkage of input assumptions

Apply `docs/impl/COMMON-PROMPT.md` and this prompt. Work from the repository root.

**Specification anchors:** §§8.3, 11.4.

## Feature preflight
Approve data inputs and priors, estimation target and comparability. Stage 5 required; if applying categorical priors to mixture configurations, require accepted mixture feature. Estimation never modifies earned pay or actual recorded attainment.

## Task
Implement explicit categorical Dirichlet-multinomial smoothing (group_count + alpha×population_probability)/(n+alpha) with nonnegative counts, normalized prior and documented strength. Convert to p/q with degenerate cases handled. Distinguish predictive variability and uncertainty; preserve raw observations and provenance. For lognormal estimation, only if separately approved with repeated-observation design and arithmetic/log-space distinction. Do not label simple fixed-weight smoothing classical James–Stein.
## Acceptance
n=0 returns prior with valid positive prior strength; large n with fixed proportions approaches observed rates, normalized categorical probabilities, invalid counts/priors/strength, exact p/q examples and transparent input assumptions. Validate estimated profiles through existing provider contracts and show no impact on actual pay; no automatic optimization.

Stop after this increment. Follow the common prompt’s verification and handoff requirements.
