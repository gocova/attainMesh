# Stage 7 / Increment 05 — Lower general grouping, sparse allocation and MAX to the single VM

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§3–6, 11.5D/E.

## Task
Extend compiler/operator set only as required for GROUP_SUM, keyed weighted allocation and typed MAX. Resolve keys and indexed constants once outside hot loop; deterministic row/group order, explicit grain, units, scope, missing and weight policies; signed/finite checks. Conserved allocation validates source weights sum to 1 (tolerance documented), nonconserved overlap explicitly credited, never counted as new atomic revenue. Use existing registers/scoped writes/indexed reduction/publication; no dense string joins, dynamic topology, role-specific operator or duplicate compiler. Ensure fixed-value column's distinct sparse table and JOIN lower through existing static binding. Expose port lineage.

## Acceptance
Independent hand-calculated group/weighted/MAX results including reorder, explicit zero/absence, negative/invalid weights, duplicate keys, empty groups, high fanout and overlap vs conservation. Verify source and destination scopes and immutable atomic revenue. Compare sparse reference evaluator only in tests; test chosen VM target and old golden unchanged. General lookup example 001=12,002=0,003=missing; edit 001=15 without new nodes, round-trip and arbitrary grain.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
