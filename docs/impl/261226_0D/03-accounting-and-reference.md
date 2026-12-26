# Stage 4 / Increment 03 — Implement explicit atomic revenue and payable accounting scopes

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§6.1–6.4, 9, 11.2, 14.3.

## Task
Implement monetary accounting contracts from explicit unique atomic source outputs and distinct payable incentive IDs. Exclude aggregates, overlapping credit splits and summaries; reject duplicated/missing/ambiguous IDs. Multiple sources and multiple components for one employee remain distinct. Disabled contributor changes applicable quota and revenue consistently; payout eligibility is explicitly configured, not inferred or silently redistributed. Disabled policy obligation is zero and only policy output varies.
- Compute per-world revenue/quota/payout, overall attainment if quota>0, ratio if revenue>0, and exposure=payout−target×revenue. Undefined ratios are null, not 0, and remain in monetary analysis. Validate currency/period. Provide evaluated all-100%-primitive reference using applicable fixed non-attainment inputs, target incentive budget and structural ratio; do not assume all derived metrics at 100%.
- Verify zero denominator, aggregate/entity scope and independent obligations. Reporting across worlds is deferred to Stage 6.

## Acceptance
At reference all 100%: revenue/quota 400, employee payouts 6/12/6, pooled 6/6, total 36, 9% and exposure 0. At test world revenue 390 verify unique quota 400, payouts 2.25/15.60/6 + 5.60 + 5.70, total 35.15, exposure 0.05; show an aggregate row would otherwise double count. Zero revenue: null ratio, payout and exposure retained. Test duplicate components/atomic source declarations, disabled sources vs disabled payouts, zero quota, currencies and explicit nonfinite/error paths.


Coverage/achiever/ratio semantics per §§6/9; credit and aggregate values never enter atomic denominator. All rules configurable by user; signed exposure retained for explicit signed domain.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
