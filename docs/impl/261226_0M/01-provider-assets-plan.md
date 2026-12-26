# Stage 7 / Increment 01 — Compile reusable generator assets into addressed provider plans

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** Set 0J accepted.

**Specification anchors:** §§3.4, 7, 8.5, 10, 11.5C.

## Task
Extend existing canonical generator assets into immutable validated provider plans. Resolve per-field precedence (defaults → scenario → role/team → employee → source → node), same-level conflicts require explicit choice; preserve stable source IDs, units, provenance, effective config, diagnostics, plan version and random addresses. Separate structural drafts and executable validation; used assets affect commercial semantic identity, unused assets and UI metadata do not. Reuse existing provider interface and compiler; no duplicate engine or hidden RNG. Provide bounded preview API and source-specific resolved configuration to the existing UI.

## Acceptance
Test same-version/address determinism, order/batch invariance, overridden fields and same-level conflicts, missing/incompatible references, stable used/unused asset cache behavior and provenance. Prove fixed/lognormal unchanged; actual preview has independent data and labeled scope. Run build/typecheck/test and chosen target regression.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
