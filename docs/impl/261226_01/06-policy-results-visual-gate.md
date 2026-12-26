# Stage 0 / Increment 06 — Build independent policy and advanced results views; visual stage gate

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§6, 9–10, 11.1, 12.

## Task
Build visual policy editor, target incentive/curve/weights/eligibility, scenario comparison matrix, all-reference vs empirical results, payout/revenue/exposure/valid ratios, percentiles and CVaR, world explorer, selected node single-world/mean/distribution preview controls and export affordance. Distinguish commercial vs policy assumptions and fixture vs real outputs. Render no payout/no data/undefined/incomplete/stale states; do not invent cache semantics or numeric values for edited model. Stage-level browser interaction review of all Set 01 workflows. Preserve visual reference and use synthetic data only.

## Acceptance
Browser tests actual controls/navigation, fixture and missing/invalid states, clear units, no equation copies into UI, chart/readability, no network transmission of fixture data and actual build/typecheck/test. Stage 0 approved only as functional visual workbench, not a numerical simulator or release.

At visual gate measure production gzip JS cold Quick and full distinct chunks, report CSS/assets separately, graph/router frame-time distribution and table interaction baseline per §12.1, on agreed 40-source/larger synthetic workloads. Record actual results, deviations, actions or explicit exception approval; no WASM runtime or real simulation claimed. Preserve baseline for Set 04/0P.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
