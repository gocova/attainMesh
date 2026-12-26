# Stage 5 / Increment 04 — Implement paired policy/scenario comparisons and robustness reporting

Apply `docs/impl/COMMON-PROMPT.md` and this prompt. Work from the repository root.

**Specification anchors:** §§6.1–6.2, 7.4, 9, 9.2, 11.3.

## Task
Evaluate selected scenario×policy combinations and compare each with a declared baseline. Match global simulation IDs; validate snapshot identity/world alignment, or explicitly compatible versioned CRN streams for different commercial scenarios. Same snapshot means identical revenue for each paired world. Unrelated seeds/streams or unverified alignment produce unpaired summaries with reason; never imply causal behavior.
- Compute world-level delta for revenue, payout, exposure and defined ratios (both defined), then mean and quantiles of differences; optional paired mean Monte Carlo SE with stated sample convention. Report eligibility counts and changed assumptions. Do not subtract marginal percentiles. Scenario matrix shows costs, exposure, probability of exceeding target and reuse/regeneration status.

## Acceptance
Exact golden paired delta test (-5.60 payout/exposure, 0 revenue) and multi-world fixture where paired quantile differs from difference of marginal quantiles. Shuffle world order, test missing/duplicate IDs, nullable ratio pairs, incompatible streams/unrelated seeds, aligned same snapshot and compatible cross-commercial CRN. Scenario differences explicitly marked commercial assumptions vs payout changes. Verify changed target recomputes risk from retained data.

Stop after this increment. Follow the common prompt’s verification and handoff requirements.
