# Stage 7 / Increment 04 — Implement reusable Uniform → branch routing and diagnostics

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§7, 8.5, 11.5C, 14.1 D5/D6.

## Task
Compile configurable 3-way router with one addressed uniform gate, under if u < pUnder, core if pUnder ≤ u < 1−pOver, over otherwise. Defaults .15/.75/.10, independent within-branch addressed stream; under and over weights editable (numeric and draggable UI contract), core derived as remainder; zero shares allowed; no cohort quotas or silent renormalization. Use the same canonical boundary calculation in generator plan, UI and tests. Per-source overrides and branch bounds distinct. Report realized shares, mixture distribution and theoretical quantities; use compiled plan rather than new evaluator. Allow branch validation and edits without graph rebuild. Legacy optional two-gate mixture remains a different deferred feature.

## Acceptance
Injected boundary uniforms including 0, exact .15/.90 and zero-weight configurations; independent expected mean .96375 and P(A≥1)=.294444… for starter unbounded branches. Check seeded share/moments and reproducibility; per-source overrides and stream versions, no implicit cross-family CRN. Validate chart-ready diagnostics and invalid probability/branch config.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
