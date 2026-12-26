# Stage 6 / Increment 04 — Implement paired policy/scenario comparisons and robustness reporting

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§6.1–6.2, 7.4, 9, 9.2, 11.3.

## Task
Evaluate selected scenario×policy combinations and compare each with a declared baseline. Match global simulation IDs; validate snapshot identity/world alignment, or explicitly compatible versioned CRN streams for different commercial scenarios. Same snapshot means identical revenue for each paired world. Unrelated seeds/streams or unverified alignment produce unpaired summaries with reason; never imply causal behavior.
- Compute world-level delta for revenue, payout, exposure and defined ratios (both defined), then mean and quantiles of differences; optional paired mean Monte Carlo SE with stated sample convention. Report eligibility counts and changed assumptions. Do not subtract marginal percentiles. Scenario matrix shows costs, exposure, probability of exceeding target and reuse/regeneration status.

## Acceptance
Exact golden paired delta test (-5.60 payout/exposure, 0 revenue) and multi-world fixture where paired quantile differs from difference of marginal quantiles. Shuffle world order, test missing/duplicate IDs, nullable ratio pairs, incompatible streams/unrelated seeds, aligned same snapshot and compatible cross-commercial CRN. Scenario differences explicitly marked commercial assumptions vs payout changes. Verify changed target recomputes risk from retained data.


Explicit pairing requires aligned compatible stream version; different provider families/router schemes not automatically CRN comparable. Keep exact old same-world delta and paired quantile checks.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
