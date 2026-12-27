# Stage 3 / Set 261226_0A — Data resolver and binding

> Historical v0.4 stage. See the [v0.5 roadmap](../README-261227.md) and [migration matrix](../migrations/261227-world-aware-columnar/MIGRATION-MATRIX.md#v04-prompt-crosswalk) for the forward sequence and prompt dispositions.

**Prerequisite:** Set 07 accepted.

**Gate:** Real CSV/JSON, mappings, joins, stable manifests and imported golden.

Use the [candidate specification](../../initial_specs/attainmesh-spec-v0.4.md) and [revised common prompt](../COMMON-PROMPT-261226.md). Read this README and relevant original acceptance anchors; accept each increment before the next. An increment may not claim the stage gate passed until all required increments and tests have passed. Record evidence in this folder’s STATUS.md using the common prompt.

## Ordered increments

1. [Implement canonical JSON and robust CSV ingestion](01-portable-project-import.md)
2. [Implement keyed joins and separate scenario/policy overrides](02-join-override-resolution.md)
3. [Bind resolved tables to VM contracts and verify imported model](03-bindings-and-imported-golden-gate.md)
