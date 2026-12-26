# Stage 6 / Increment 05 — Optional explicit threshold/cliff or other deterministic policy operator

Apply `docs/impl/COMMON-PROMPT.md` and this prompt. Work from the repository root.

**Specification anchors:** §§3.3, 6.4, 11.1.

## Feature preflight
Select and approve one concrete additional payout/eligibility behavior, exact boundary conventions, invalid input policy, units and audit semantics. Stage 5 required. Do not permit arbitrary expressions or change continuous curve behavior.

## Task
Define explicit typed deterministic operator and lower it through the shared policy VM (e.g., threshold predicate with inclusive/exclusive comparison or discontinuous step payout). Maintain policy-only behavior, declared component scopes, snapshot immutability, versioned configuration and correct cache invalidation. Reject ambiguous cliffs and hidden clipping; no implicit negative recovery or new commercial behavior.
## Acceptance
Hand-derived values just below/at/above every boundary, eligibility/invalid/zero behavior, wrong units/ports, golden standard policy unchanged, two-policy same-snapshot isolation and paired comparison. Extend trace to expose exact chosen rule/decision. Report feature gate.

Stop after this increment. Follow the common prompt’s verification and handoff requirements.
