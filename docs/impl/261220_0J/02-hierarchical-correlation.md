# Stage 6 / Increment 02 — Optional hierarchical correlated latent shocks

Apply `docs/impl/COMMON-PROMPT.md` and this prompt. Work from the repository root.

**Specification anchors:** §§8.2, 7.4, 11.4.

## Feature preflight
Approve explicit correlation model, grouping assignments and coupling/version semantics; Stage 5 required, mixture only if modifying mixture. Do not infer stochastic dependence from rollups.

## Task
Implement provider-level latent Gaussian construction Z_i=sqrt(rho_region)F_region+sqrt(rho_team)F_team(i)+sqrt(1−sum rho)epsilon_i using stable factor/source/stream IDs. Validate nonnegative shares totaling <=1 and unambiguous factor membership. Preserve lognormal marginals; if mixture explicitly included use Phi(Z) for independently addressed gate/draw factor streams. Factor correlation is latent, not necessarily final Pearson correlation. No full covariance matrix or behavior feedback.
## Acceptance
Independent statistical tests show appropriate latent within-team/region dependence and preserved marginal moments/thresholds, zero-correlation semantics, extreme shares bounds, reordered source/batch stability, CRN and analytical checks with justified tolerances. Report config/version and invalidation behavior; fixed/lognormal default unchanged. No correlated result claiming causal predictions.

Stop after this increment. Follow the common prompt’s verification and handoff requirements.
