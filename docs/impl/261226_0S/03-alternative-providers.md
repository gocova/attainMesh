# Stage 9 / Increment 03 — Optional alternative distribution/fitted provider contracts

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** Set 0P accepted; explicitly approve this feature and any feature-specific prerequisites below. Other optional increments need not be completed.

**Specification anchors:** §§7.1, 8.1–8.3, 11.4.

## Feature preflight
Select exactly one distribution or fitted provider and agree its mathematical parameterization, support, diagnostics, estimation boundary and domain policy before coding. Set 0P accepted (includes Stage 6 kernel gate); do not implement all candidates. A triangular mixture band requires accepted mixture; a variant of the already required Gaussian requires an explicitly distinct domain/conditioning contract; do not duplicate the default provider.

## Task
Extend registry without changing VM. Validate parameters and domain, deterministic indexed draw addressing, finite outputs and theoretical diagnostics when known. If fitting from repeated observations is chosen, keep estimation separate from sampling, document data assumptions and avoid hiding empirical bias or predictive uncertainty. For transformed/clamped/truncated normal, differentiate underlying mean/SD from realized moments. No implicit rescaling, arbitrary fitting or distribution claims.
## Acceptance
Provider-specific independent analytical/known-value tests, degenerate and boundary cases, invalid inputs, seeded moments/quantiles/thresholds with statistical tolerance, row/batch/seed invariance and cache identity. Demonstrate fixed/lognormal regressions. Document limitations and exact chosen model; if fitting not approved, leave it deferred.


Keep required MVP behavior unchanged; separate explicit feature approval, benchmarks where applicable.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
