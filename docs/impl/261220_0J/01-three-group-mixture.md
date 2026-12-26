# Stage 6 / Increment 01 — Optional pluggable three-group mixture distribution

Apply `docs/impl/COMMON-PROMPT.md` and this prompt. Work from the repository root.

**Specification anchors:** §§8.1, 7.1, 7.4, 11.4.

## Feature preflight
Ask for explicit approval of this optional feature and conditional band/provider configuration. Require accepted Stage 5 and keep default fixed/lognormal behavior unchanged.

## Task
Add mixture to registry: indexed group_gate u1, extreme_gate u2, within_group u3; normal if u1<p, else top if u2<q, else bottom. p=share_normal, q=share_top/(share_top+share_bottom), canonical .5 if p=1. Support conditional/unconditional inputs with validation, nonoverlapping ordered half-open bands; initial fixed and uniform conditional distributions. Optional categorical diagnostics outside numeric R0/R1 business meaning. No exact cohort count enforcement, normal group is not Gaussian, no automatic mean/SD-to-prior conversion.
## Acceptance
Injected uniforms test branch boundaries incl p=1, p=0/q=1, p=0/q=0. p=.8 q=.5 yields shares 80/10/10 and mean .9775 for §8.1 bands; p=.4 q=.9 → 40/54/6. Independently check variance, threshold probabilities and seeded moments/shares with justified tolerances, indexed stream/CRN invariance, no changes to existing providers. Report feature gate.

Stop after this increment. Follow the common prompt’s verification and handoff requirements.
