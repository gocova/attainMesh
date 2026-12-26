# Stage 9 / Increment 01 — Optional pluggable three-group mixture distribution

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** Set 0P accepted; explicit feature approval.

**Specification anchors:** §§8.1, 7.1, 7.4, 11.4.

## Feature preflight
Ask for explicit approval of this optional feature and conditional band/provider configuration. Require accepted Set 0P (includes Stage 6 kernel gate) and keep default fixed/lognormal behavior unchanged.

## Task
Add mixture to registry: indexed group_gate u1, extreme_gate u2, within_group u3; normal if u1<p, else top if u2<q, else bottom. p=share_normal, q=share_top/(share_top+share_bottom), canonical .5 if p=1. Support conditional/unconditional inputs with validation, nonoverlapping ordered half-open bands; initial fixed and uniform conditional distributions. Optional categorical diagnostics outside numeric R0/R1 business meaning. No exact cohort count enforcement, normal group is not Gaussian, no automatic mean/SD-to-prior conversion.
## Acceptance
Injected uniforms test branch boundaries incl p=1, p=0/q=1, p=0/q=0. p=.8 q=.5 yields shares 80/10/10 and mean .9775 for §8.1 bands; p=.4 q=.9 → 40/54/6. Independently check variance, threshold probabilities and seeded moments/shares with justified tolerances, indexed stream/CRN invariance, no changes to existing providers. Report feature gate.


This is the legacy two-gate mixture with separate stream contract, not the mandatory single-gate Beta/Beta/Lognormal router. Preserve that router and previous behavior. Explicit separate feature approval only.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
