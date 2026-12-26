# Stage 1 / Increment 03 — Connect the visual graph editor to shared commands

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§3.1–3.4, 6.2, 10, 11.5A/F, 12.

## Task
Wire actual node/port editing, validated link/unlink, publish, inspector, table selection/projection and undo/redo exclusively to shared authoring API. Visual vendor canvas is projection, not model; stable IDs, layout metadata only. Support typed connections and inspector for source, calculations, grouped scopes, allocation, published port, distinct commercial/policy boundaries. Map supported graph edits back to table step; advanced nodes retained intact in guided view (read-only + Open in Graph), no lossy reverse inference. Prevent duplicate steps on switching views. Preserve data and invalid drafts. Render step output via fixture service or source data, clearly label synthetic numerical projections.

## Acceptance
Actual browser + headless tests create table action → graph edit → updated table; fixed-value join edit reflects asset; cycles, missing fields and illegal policy→commercial link diagnosed. Reorder layout/preview sort/filter no semantic change. Verify undo restores project semantics; same node IDs retained on mode switch. No numerical execution.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
