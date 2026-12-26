# Stage 0 / Increment 05 — Build interactive stochastic generator configuration

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§7.1, 8.4–8.5, 11.5D, 12.

## Task
Build Gaussian center/SD and zero clamp toggle; fixed/lognormal controls; reusable hierarchical generator editor with three-color bar and two draggable handles inside chart plus numeric/share controls, editable scaled Beta α/β and attainment bounds, shifted Lognormal mean/SD and lower support/optional explicit upper support policy. Show conditional groups vs probability reaching quota. Setup and edit paths persist canonical config draft; source/employee overrides and inherited/effective display. Chart preview fixture or declared theoretical demo only; no sampling engine in UI. Do not implement unapproved branch math or imply exact cohort counts. Show invalid bounds/shares, unbounded upper support, stale preview. All controls accessible.

Use small accessible SolidJS router component with native pointer/keyboard events and CSS/SVG rather than a second chart framework; throttle/coalesce visual updates as needed and keep numeric fields synchronized with draft commands. Use approved chart library (uPlot candidate) for statistical plots. Measure both handle interactions against agreed 60 FPS goal and report actual test conditions; no numerical work in UI.

## Acceptance
Actual browser tests drag both boundaries, numeric edits, zero shares, toggle clamp, save/duplicate/edit asset identity, change branch limits/shapes and per-source config; no layout-only semantic change. Label fixture preview, do not claim real moment estimates.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
