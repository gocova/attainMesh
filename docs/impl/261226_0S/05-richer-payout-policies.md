# Stage 9 / Increment 05 — Optional explicit threshold/cliff or other deterministic policy operator

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** Set 0P accepted; explicitly approve this feature and any feature-specific prerequisites below. Other optional increments need not be completed.

**Specification anchors:** §§3.3, 6.4, 11.1.

## Feature preflight
Select and approve one concrete additional payout/eligibility behavior, exact boundary conventions, invalid input policy, units and audit semantics. Set 0P accepted (includes Stage 6 kernel gate). Do not permit arbitrary expressions or change continuous curve behavior.

## Task
Define explicit typed deterministic operator and lower it through the shared policy VM (e.g., threshold predicate with inclusive/exclusive comparison or discontinuous step payout). Maintain policy-only behavior, declared component scopes, snapshot immutability, versioned configuration and correct cache invalidation. Reject ambiguous cliffs and hidden clipping; no implicit negative recovery or new commercial behavior.
## Acceptance
Hand-derived values just below/at/above every boundary, eligibility/invalid/zero behavior, wrong units/ports, golden standard policy unchanged, two-policy same-snapshot isolation and paired comparison. Extend trace to expose exact chosen rule/decision. Report feature gate.


Keep required MVP behavior unchanged; separate explicit feature approval, benchmarks where applicable.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
