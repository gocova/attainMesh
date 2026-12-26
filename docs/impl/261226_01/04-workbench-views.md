# Stage 0 / Increment 04 — Build visual table and typed graph workbench surfaces

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§3.1–3.4, 5.1–5.3, 12.

## Task
Render selected asset/table or node output with stable row keys/typed columns, operation menu (select, join, fixed-value, calculate, group, allocate, MAX/IF, publish), graph node/port/edge visual controls, inspector and lineage/messages. Basic real draft selection/node/connection gestures use shared commands or minimal typed prototype state refined in Set 04, no vendor state as authoritative model. Provide create/link/delete/layout/fit/zoom interactions; graph types distinguish source/transform/aggregate/publish/metric/policy. Node colors support labels not color-only. Keep sort/filter temporary unless explicit model step and advanced unsupported nodes inspectable. No arbitrary formula or hidden evaluator.

Use chosen graph library behind a small SolidJS adapter, never authoritative canonical state. Stable IDs and scoped cell/node updates; lazy-load graph. Use native/table core/Solid adapter as agreed; add TanStack Solid Virtual only if measured large-table workload benefits while maintaining editing/focus/keyboard. Measure actual graph dragging and table edits on agreed fixture and report frame times, memory where observable, and graph chunk size.

## Acceptance
Real browser interactions with drag/connect/select, table and graph selections reflect shared project, incompatible ports/cycle diagnostics where structural validation available, layout does not alter executable order. Demo output labeled. Test keyboard-accessible alternatives and undo path once authoring support enabled; record remaining Set 04 items, no numerical gate.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
