# Stage 9 / Increment 09 — Long-term only: plan XLSX integration if explicitly commissioned

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** Set 0P accepted; explicitly approve this feature and any feature-specific prerequisites below. Other optional increments need not be completed.

**Specification anchors:** §§1, 5.1, 12.

## Feature preflight
Not short-term and not MVP. Do not start without a separate explicit user request after MVP. This prompt is a planning placeholder, not implementation permission.

## Task
If separately approved, investigate local-only workbook ingestion, lean library/licensing/dependency review, formula/value and sheet mapping semantics, security and privacy, and integration with existing canonical CSV/JSON/table-to-graph path. Propose bounded increments and independent workbook fixture cases for further approval. Do not install or implement in this prompt.

## Acceptance
A reviewed long-term plan with concrete decisions, no code/dependencies until separate approval; CSV/JSON product unchanged and no XLSX release prerequisite.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
