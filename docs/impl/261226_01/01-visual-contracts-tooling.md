# Stage 0 / Increment 01 — Agree visual workbench, minimal contracts and dependency plan

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** None; approved candidate plan.

**Specification anchors:** §§1–3, 5.1, 10, 11.1, 12, 14.2.

## Task
Present first-stage preflight and wait for approval of concrete UI/dev tooling and small source layout. Inspect current checkout. Propose TypeScript strict, a browser build and interaction test harness, and minimal stable data types: opaque ID, typed table/column/key, nodes/ports/edges, program kind, generator/curve/asset references, draft revision, view metadata, typed service jobs and diagnostics. Use only contracts needed for visual slices; defer ABI implementation and math. Agree how demos are labeled and invalid/stale runs handled. Use one canonical model, no second graph or fake financial evaluator. Consider Preact (UI), Drawflow (canvas), TanStack Table Core, Papa Parse, uPlot and later jStat as candidates, not preapproved choices. Audit exact package/version/license/direct and transitive dependencies and fit; for graph test external ID ownership, typed ports, event cancellation, undo, keyboard, accessibility and controlled state. Consider a licensed reduction only if simpler alternatives/reuse cannot meet needs; scratch last. Development tooling separate. Keep existing metadata and docs. Establish build/typecheck/test scripts and dependency lockfile after approval.

## Acceptance
Actual scaffold build/typecheck/test in browser/Node as appropriate, supported local dev command, sample fixture loads, typed service and model contracts documented, local assets only, no user-data upload or engine implementation. Explain package decisions and limitations. No numerical claims.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
