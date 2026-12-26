# Stage 1 / Increment 02 — Implement guided table operations and general sparse fixed-value columns

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§3.4, 5.2–5.4, 11.5C/E.

## Task
Implement shared typed SELECT, static JOIN, fixed-value addition, supported calculation, GROUP_SUM, SPARSE_ALLOCATE, MAX/restricted IF, PUBLISH and policy curve authoring commands as canonical graph patches (no numeric execution). Distinguish editing existing input field from creating transformation and temporary preview filter. Fixed-value column creates exactly two nodes: sparse source/table with explicit keyed values and JOIN to selected left port; default missing undefined; stable typed units/grain, store only entered records incl zero/false. Edit updates existing asset, no duplicate node. Require unique right match and declared stable key, never row position. Weighted sparse allocation is separate configurable relationship table; conserved or explicit overlapping credit, no hardcoded BD/PAM rules. Support explicit column/port provenance, view generated step and configurable operands. Create synthetic test models of arbitrary grains.

## Acceptance
Headless commands + browser: keys 001/002/003 values 12/0/absent, two new logical nodes and two records, edit 001 to 15, reorder, undo, reject duplicate/invalid key, preserve zero; another aggregate grain; generated graph and preview projection show same IDs/lineage. Issue diagnostics for missing configuration; no numeric claims until engine stage. Test select/group/allocation/MAX/publish graph shape and unsupported operation retention.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
