# Stage 7 / Set 261226_0M — Mandatory product extensions

> Historical v0.4 stage. See the [v0.5 roadmap](../README-261227.md) and [migration matrix](../migrations/261227-world-aware-columnar/MIGRATION-MATRIX.md#v04-prompt-crosswalk) for the forward sequence and prompt dispositions.

**Prerequisite:** Set 0J accepted.

**Gate:** Real headless Gaussian, branch/router, sparse/group/MAX, generic model and Quick numerical gates.

Use the [candidate specification](../../initial_specs/attainmesh-spec-v0.4.md) and [revised common prompt](../COMMON-PROMPT-261226.md). Read this README and relevant original acceptance anchors; accept each increment before the next. An increment may not claim the stage gate passed until all required increments and tests have passed. Record evidence in this folder’s STATUS.md using the common prompt.

## Ordered increments

1. [Compile reusable generator assets into addressed provider plans](01-provider-assets-plan.md)
2. [Implement Gaussian with explicit optional clamp](02-gaussian-clamp.md)
3. [Implement configurable scaled Beta and shifted Lognormal branches](03-beta-lognormal-branches.md)
4. [Implement reusable Uniform → branch routing and diagnostics](04-hierarchical-router.md)
5. [Lower general grouping, sparse allocation and MAX to the single VM](05-group-sparse-max.md)
6. [Verify Quick and configurable commercial model end to end headlessly](06-generic-product-fixtures.md)
7. [Gate numerical MVP extensions and actual worker API readiness](07-mandatory-extension-gate.md)
