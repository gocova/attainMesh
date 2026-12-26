# Stage 7 / Increment 04 — Implement results view and reproducible project export

Apply `docs/impl/COMMON-PROMPT.md` and this prompt. Work from the repository root.

**Specification anchors:** §§9–10, 12 view 3.

## Task
Display scenario×policy comparison, all-reference vs stochastic results, revenue/payout/exposure and defined ratio distributions, P95/CVaR and denominator counts, ratio-of-means vs mean-of-valid-ratios, paired delta and changed assumptions, per-team/component/selected metric summaries. Plot/format with clear units and adequate labels, not decorative clutter. Distinguish paired vs unpaired and snapshot reuse/regeneration. Use kernel summaries and trace data; do not recompute contradictory statistics in UI.
- Inspect selected global simulation ID with input values, node/state scope/reductions, published metrics and payout components. Export versioned project/seed/config and results locally, re-import to reproduce, clear/delete optional persisted data with explicit controls. Avoid exposing mutation of snapshot or confusing unknown/undefined with 0.
## Acceptance
Golden results exact/tolerance; zero-revenue null ratio visible with count, monetary exposure kept; paired team-disabled delta -5.60 vs standard in test world. Trace matches recorded world; re-import exported project and reproduce kernel values/identities; UI shows reuse status and errors, no network dependency for data.

Stop after this increment. Follow the common prompt’s verification and handoff requirements.
