# Stage 6 / Increment 03 — Implement independent exact empirical risk reporting

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§9, 11.2–11.3, 10.

## Task
Use validated distinct financial scopes and per-world quantities already implemented. Implement summaries of revenue/payout/exposure/valid ratios, mean and declared SD convention, P5/P10/P25/P50/P75/P90/P95 using sorted linear interpolation at index (n−1)p unless approved otherwise; exact aggregate across all worlds, not averaged batch percentiles. Report counts/proportions and numerator/denominator context.
- Ratio of expected payout to expected revenue vs mean of defined per-world ratios; probability of positive monetary exposure and probability of valid ratio > target (valid count). Null ratio for nonpositive revenue, retain monetary values. Overall attainment only for positive quota; distinguish employee-weighted mean (explicit employee mapping across multiple sources) from quota weighting and source mean.
- Empirical CVaR95 monetary exposure = mean of worst 5% with fractional boundary weight. Distribution summaries by team/component/published metric and primitive/evaluated/compensable attainment, threshold frequencies and group diagnostics only when provider supports them. All-reference structural results kept separate from expected results. Expose unavailable/empty statistics explicitly; no fake zeros.
- Include exact/independently hand-computed fixtures; decide sample vs population SD and document. Avoid accidental double counting and invalid denominators.

## Acceptance
Sorted exposures 0…99 → CVaR95=97; add noninteger tail count and exact percentile tests, ties and n=1/empty valid data. Use fixture where mean-of-ratios differs from ratio-of-means, independently verify counts/probabilities and null-world exclusions, zero-revenue exposure still valid, employee vs quota weighting, multi-source employee scope, target ratio changes exposure only. Compare reporting across partitions/full vs summary mode. All golden reference/payout tests pass.


Add P10 and P90 to required percentiles, retain P5/P95/CVaR. Distinguish quota coverage, employee share≥1 and compensation ratio; exact world totals and declared employee scope. Show incomplete commission/known-only scope, no monetary results mislabeling. Population distribution is not sum of marginal percentile values.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
