# Stage 9 / Increment 06 — Optional linear target-budget factor shortcut

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** Set 0P accepted; explicitly approve this feature and any feature-specific prerequisites below. Other optional increments need not be completed.

**Specification anchors:** §§6.5, 11.4.

## Feature preflight
Show measured Stage 6 workload motivating this optional optimization. Approve scope limited to fixed metrics/factors/component identities/eligibility and varied target amounts; VM remains reference.

## Task
Compute F[component,world], zero for disabled components; W plan budget rows, result P_all=W×F. Preserve stable component/world alignment, explicit units, bounds, numerical precision and memory budgeting. Only reuse factors when commercial snapshot, curves, metric weights, eligibility and interactions identical; invalidate if any factor-affecting input changes. Separate exact shortcut from approximate algorithms; no general optimizer.
## Acceptance
Compare multiple distinct target vectors with independent VM execution over same worlds within documented tolerance; zero weights, disabled components, invalid mappings, changed curves/metric/eligibility invalidation; prove unchanged commercial worlds. Measure actual timing/memory against baseline before claiming improvement. Keep fallback VM available.


Functional sparse allocation already required; this is measured optional factor-matrix acceleration only, compare against accepted scalar results.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
