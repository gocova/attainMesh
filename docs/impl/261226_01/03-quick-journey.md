# Stage 0 / Increment 03 — Build the novice import/mapping and Play journey

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§5.2, 6.4, 8.4, 9, 11.5B, 12.

## Task
Create Quick import/mapping UI for ID, optional name, quota, optional amount/rate commission; preview normalized columns, show evidence/recommendation and easy editable mapping, ambiguity/partial/missing/zero messages, explicit units/period, assumptions (100% center, 20 pp SD, clamp on editable), Play, progress/cancel and results. Start with clearly labeled synthetic roster/input adapter; real parsing/mapping shared in Sets 04/0A. Template builds actual canonical draft skeleton; do not hide separate computation. Fixture result display: quota, histogram and 50% theoretical explanation, total revenue, coverage and quota achiever share, P10/P25/P50/P75/P90, payout if complete, clear known-only scope and no hidden results. Labeled illustrative results for supported fixture only, no arbitrary recalculation. Advanced graph/policy links navigate to same project.

Keep Quick lean and lazy-load nonessential advanced modules. Use headless mapping controls and keyed field projections, no spreadsheet engine. Measure actual cold Quick chunk path/build gzip size against §12.1; avoid eagerly importing numerical or graph code.

## Acceptance
Browser test fixture import, mapping change from amount to rate and ambiguous cases, no commission path, visible clamp control, generated draft references, run/cancel and stale job mock state. User can reach results without node editor. No actual financial gate claimed.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
