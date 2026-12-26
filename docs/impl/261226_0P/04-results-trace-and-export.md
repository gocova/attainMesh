# Stage 8 / Increment 04 — Implement results view and reproducible project export

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§9–10, 12 view 3.

## Task
Display scenario×policy comparison, all-reference vs stochastic results, revenue/payout/exposure and defined ratio distributions, P95/CVaR and denominator counts, ratio-of-means vs mean-of-valid-ratios, paired delta and changed assumptions, per-team/component/selected metric summaries. Plot/format with clear units and adequate labels, not decorative clutter. Distinguish paired vs unpaired and snapshot reuse/regeneration. Use kernel summaries and trace data; do not recompute contradictory statistics in UI.
- Inspect selected global simulation ID with input values, node/state scope/reductions, published metrics and payout components. Export versioned project/seed/config and results locally, re-import to reproduce, clear/delete optional persisted data with explicit controls. Avoid exposing mutation of snapshot or confusing unknown/undefined with 0.
## Acceptance
Golden results exact/tolerance; zero-revenue null ratio visible with count, monetary exposure kept; paired team-disabled delta -5.60 vs standard in test world. Trace matches recorded world; re-import exported project and reproduce kernel values/identities; UI shows reuse status and errors, no network dependency for data.


Real P10/P25/P50/P75/P90 plus original percentiles/CVaR and population charts; total quota, coverage and achiever share separate, payout scope explicit. True world-level exact values and paired comparison; bounded selected-node trace actual evaluated values, stale results marked, replay/export full provenance. No fixture result displayed as real.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
