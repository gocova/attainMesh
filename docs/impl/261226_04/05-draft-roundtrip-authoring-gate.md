# Stage 1 / Increment 05 — Verify real authoring model and portable draft round trip

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§2.4, 3.4, 5.1, 10, 11.5A/C/F, 12.

## Task
Implement versioned canonical draft JSON export/import and validation (explicit missing/zero/false, opaque IDs, sparse records, generator curves and graph/lineage); view metadata separate. Optional explicit local draft persistence with delete, or only memory/export; no hidden storage. Run actual interaction suite for Quick, Table and Graph, including commercial example model authored using generic commands (do not freeze any real business rules). Preserve valid draft on bad import, unsupported expert node round trip, selected data and history behavior. Fixture service job/progress/failure/cancel/revision; no actual engine results. Prepare integration contract/handoff, not build VM.

## Acceptance
Real browser/headless tests across all accepted authoring behaviors; exact project round-trip and stable IDs, no duplicate steps, sparse fixed values persisted, mapping and generator config preserved, invalid/canceled/stale states, no network transmission. Build/typecheck/test and authoring gate. User accepts visual-first milestones before Set 07.

Repeat Set 01 lightweight baseline against actual canonical authoring: cold Quick and full frontend gzip JS, graph/router frame-time distribution and stable cell/node projections (normal and larger fixtures). Explain changes and resolve material regressions or obtain explicit approval; no simulated numbers from a fixture adapter are evidence of runtime performance.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
