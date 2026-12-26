# Stage 6 / Increment 03 — Optional alternative distribution/fitted provider contracts

Apply `docs/impl/COMMON-PROMPT.md` and this prompt. Work from the repository root.

**Specification anchors:** §§7.1, 8.1–8.3, 11.4.

## Feature preflight
Select exactly one distribution or fitted provider and agree its mathematical parameterization, support, diagnostics, estimation boundary and domain policy before coding. Stage 5 required; do not implement all candidates. A triangular mixture band requires accepted mixture; direct normal requires explicit negative-attainment and any truncation/clamping convention.

## Task
Extend registry without changing VM. Validate parameters and domain, deterministic indexed draw addressing, finite outputs and theoretical diagnostics when known. If fitting from repeated observations is chosen, keep estimation separate from sampling, document data assumptions and avoid hiding empirical bias or predictive uncertainty. For transformed/clamped/truncated normal, differentiate underlying mean/SD from realized moments. No implicit rescaling, arbitrary fitting or distribution claims.
## Acceptance
Provider-specific independent analytical/known-value tests, degenerate and boundary cases, invalid inputs, seeded moments/quantiles/thresholds with statistical tolerance, row/batch/seed invariance and cache identity. Demonstrate fixed/lognormal regressions. Document limitations and exact chosen model; if fitting not approved, leave it deferred.

Stop after this increment. Follow the common prompt’s verification and handoff requirements.
