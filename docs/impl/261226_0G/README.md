# Stage 5 / Set 261226_0G — Core stochastic layer

> Historical v0.4 stage. See the [v0.5 roadmap](../README-261227.md) and [migration matrix](../migrations/261227-world-aware-columnar/MIGRATION-MATRIX.md#v04-prompt-crosswalk) for the forward sequence and prompt dispositions.

**Prerequisite:** Set 0D accepted.

**Gate:** Original fixed/lognormal addressed randomness and diagnostics.

Use the [candidate specification](../../initial_specs/attainmesh-spec-v0.4.md) and [revised common prompt](../COMMON-PROMPT-261226.md). Read this README and relevant original acceptance anchors; accept each increment before the next. An increment may not claim the stage gate passed until all required increments and tests have passed. Record evidence in this folder’s STATUS.md using the common prompt.

## Ordered increments

1. [Implement provider registry and stable addressed random streams](01-providers-and-indexed-randomness.md)
2. [Implement first stochastic distribution with theoretical diagnostics](02-lognormal-and-diagnostics.md)
3. [Integrate providers into commercial world execution and prove invariance](03-source-binding-reproducibility-gate.md)
