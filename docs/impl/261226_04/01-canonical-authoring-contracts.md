# Stage 1 / Increment 01 — Implement canonical draft and transactional graph commands

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** Set 01 accepted.

**Specification anchors:** §§2.4, 3.1–3.4, 5.1, 6.2, 10, 11.5A/F.

## Task
Extend existing minimal UI types to one versioned canonical project schema, stable table/column/key/step/node/port/asset IDs, generator/commercial/policy ownership, typed input/output/units/grain, commands applying atomic patches with history (undo/redo), structural diagnostics, last valid revision and stale output marker. View-only metadata separate; no controller-owned competing graph, never regenerate IDs by labels/positions. Separate draft vs runnable validity; edit operations preserve unsupported advanced nodes and user data. Expose small headless shared API tested without DOM. Define error codes/context; runtime schema check version/IDs/units/finite config, not just types. Keep numerical-specific contract decisions at Set 07.

Separate framework-independent canonical Project/commands/history from SolidJS signals/stores for reactive view projections and view metadata. Use keyed fine-grained subscriptions/patches; no duplicate canonical model or vendor-owned graph. Measure affected projection updates, preserve stable IDs and keep layout-only changes out of semantic identity; run representative visual baseline regression.

## Acceptance
State tests duplicate/cycle/missing/incompatible port, unit and program boundary, invalid drafts, unchanged/undo revision semantics, stable IDs and no semantic changes from sort/layout. Authoring is real, not numerical evaluator. Test project selection synchronization with Set 01.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
