# Stage 6 / Increment 08 — Optional dispersion and sensitivity diagnostics

Apply `docs/impl/COMMON-PROMPT.md` and this prompt. Work from the repository root.

**Specification anchors:** §§9.1–9.2, 11.4.

## Feature preflight
Approve diagnostic definitions, metric scope/weighting and presentation before implementation; Stage 5 required. The MVP scenario×policy matrix is already available. Do not add automatic policy optimization or causal conclusions.

## Task
Implement Jensen diagnostic weighted_mean(f(A_i))−f(weighted_mean(A_i)) for compatible weights and common curve, with explicit scope and weighting. Report when comparison is inapplicable (different quota vs target-incentive weights, incompatible curves). Expand robustness summaries only as separately approved. If user wants decision-tree/Gini/entropy tail-driver attribution, first propose a separate contract (labels, features, leakage, validation, stability, noncausal interpretation); it is not specified as an MVP algorithm and must not be silently added.
## Acceptance
Equal weights A=.70,1.30 with f(x)=x up to 1, 1+1.5(x−1) above → individual mean factor 1.075, pooled 1, premium .075. Test linear curve zero premium, mixed/capped and unequal compatible weights; no assumption all curves convex, no changed payout. Verify scenario comparison semantics and noncausal labels. Report selected feature results only.

Stop after this increment. Follow the common prompt’s verification and handoff requirements.
