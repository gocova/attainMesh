# Stage 0 / Increment 02 — Build the responsive application shell and navigation

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§2.4, 3.4, 12.

## Task
Build a real local-first desktop-oriented workbench with responsive layouts and clear Quick/Table/Graph navigation. Project tree left and inspector right collapsible (hidden for novice); central breadcrumb/path, graph/table and results/debug panes. Reference `docs/design/ui-concepts.html` and generated reference images for direction, not unapproved features. Organize data, generator assets, programs, scenarios, policies, snapshots/results. Keep active project/mode/selection in canonical draft/view state; do not fork model when changing views. Provide fixture project and coherent design tokens, accessible labels/keyboard focus, resize/collapse and basic empty/error states.

Use SolidJS reactive projections, native CSS and browser navigation/state where suitable; no general UI suite or additional store. Make Quick the default lightweight route, lazy-load graph/editor and advanced panels, prove cold Quick does not fetch those chunks.

## Acceptance
Run real browser tests for navigation, mode/selection/data persistence in memory, collapsible panes, viewport and keyboard access. No backend/account/telemetry, no VM. No static screenshot as sole acceptance.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
