# Stage 6 / Set 261226_0J — Runner, reporting, replay and API

> Historical v0.4 stage. See the [v0.5 roadmap](../README-261227.md) and [migration matrix](../migrations/261227-world-aware-columnar/MIGRATION-MATRIX.md#v04-prompt-crosswalk) for the forward sequence and prompt dispositions.

**Prerequisite:** Set 0G accepted.

**Gate:** Original benchmark and exact reports/pairing, actual usable kernel, no real UI numerical gate yet.

Use the [candidate specification](../../initial_specs/attainmesh-spec-v0.4.md) and [revised common prompt](../COMMON-PROMPT-261226.md). Read this README and relevant original acceptance anchors; accept each increment before the next. An increment may not claim the stage gate passed until all required increments and tests have passed. Record evidence in this folder’s STATUS.md using the common prompt.

## Ordered increments

1. [Implement bounded multi-world/multi-policy execution](01-bounded-runner-and-snapshots.md)
2. [Implement deterministic semantic identities and cache-safe reuse](02-snapshot-identity-and-reuse.md)
3. [Implement independent exact empirical risk reporting](03-financial-statistics.md)
4. [Implement paired policy/scenario comparisons and robustness reporting](04-paired-comparison-and-scenario-matrix.md)
5. [Expose the public kernel API, trace and reproducible export/import](05-api-replay-audit-and-export.md)
6. [Run the staged integration suite and observe performance](06-benchmark-and-kernel-stage-gate.md)
