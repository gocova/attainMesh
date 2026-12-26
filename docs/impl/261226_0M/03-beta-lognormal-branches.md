# Stage 7 / Increment 03 — Implement configurable scaled Beta and shifted Lognormal branches

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§7, 8.5, 11.5C.

## Task
Add finite positive Beta shape parameters and ordered finite bounds, degenerate/invalid inputs rejected; sample on scaled support. Shifted Lognormal increment configured via positive arithmetic mean and valid SD above explicit lower bound; degenerate SD explicit. Default under Beta(2,2) on [.60,.90], core Beta(2,2) on [.90,1.05], over lower 1.05 + Lognormal increment mean .15 SD .10. Support editable branch bounds including optional finite upper bound; approve explicit truncation or clamp semantics and matching diagnostics before implementation, never implicitly cap. Use vetted numerical library/reduced implementation where suitable following dependency/license policy; record accuracy, endpoint handling and version. Preserve initial and later editing contracts.

## Acceptance
Independent Beta mean/variance and support at varied bounds/shapes; shifted Lognormal mean/sd and support, degenerate/invalid cases, finite-bound definition and moments; empirical checks with justified tolerances. Inject known quantiles/draws, no RNG side effects, original lognormal unchanged. Test edited boundaries and parameters used by provider, stable IDs and validation diagnostics.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
