# Stage 9 / Increment 02 — Optional hierarchical correlated latent shocks

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** Set 0P accepted; explicitly approve this feature and any feature-specific prerequisites below. Other optional increments need not be completed.

**Specification anchors:** §§8.2, 7.4, 11.4.

## Feature preflight
Approve explicit correlation model, grouping assignments and coupling/version semantics; Set 0P accepted (includes Stage 6 kernel gate), mixture only if modifying mixture. Do not infer stochastic dependence from rollups.

## Task
Implement provider-level latent Gaussian construction Z_i=sqrt(rho_region)F_region+sqrt(rho_team)F_team(i)+sqrt(1−sum rho)epsilon_i using stable factor/source/stream IDs. Validate nonnegative shares totaling <=1 and unambiguous factor membership. Preserve lognormal marginals; if mixture explicitly included use Phi(Z) for independently addressed gate/draw factor streams. Factor correlation is latent, not necessarily final Pearson correlation. No full covariance matrix or behavior feedback.
## Acceptance
Independent statistical tests show appropriate latent within-team/region dependence and preserved marginal moments/thresholds, zero-correlation semantics, extreme shares bounds, reordered source/batch stability, CRN and analytical checks with justified tolerances. Report config/version and invalidation behavior; fixed/lognormal default unchanged. No correlated result claiming causal predictions.


Keep required MVP behavior unchanged; separate explicit feature approval, benchmarks where applicable.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
