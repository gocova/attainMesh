# Stage 7 / Increment 02 — Implement Gaussian with explicit optional clamp

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§7, 8.5, 11.5C, 14.1 D1/D2.

## Task
Implement addressed Gaussian default center 1 and SD .2, configurable finite center/nonnegative SD, selectable zero clamp (default true). Use vetted quantile/sampling math with explicit endpoint handling; same addressed base draw in both modes. Raw signed attainment requires explicit compatible commercial domain and nonnegative payout policy; do not silently alter raw values. Provide theoretical and empirical diagnostics including atom at zero; do not equate clamped mean with center. Integrate existing generator control contract.

## Acceptance
Inject raw negative, zero, positive values; clamp only negative, raw unchanged, zero SD edge cases and incompatible signed model rejected. Independently check raw moments, clamped zero mass and moments, empirical quantiles/shares with documented statistical tolerances and addressed pairing. Test editing saved asset toggles behavior, legacy providers unchanged and no hidden policy clawback.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
