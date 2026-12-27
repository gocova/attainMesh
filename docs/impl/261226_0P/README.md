# Stage 8 / Set 261226_0P — Real end-to-end integration and release

> Historical v0.4 stage. See the [v0.5 roadmap](../README-261227.md) and [migration matrix](../migrations/261227-world-aware-columnar/MIGRATION-MATRIX.md#v04-prompt-crosswalk) for the forward sequence and prompt dispositions.

**Prerequisite:** Set 0M accepted.

**Gate:** Real worker + accepted authoring UI, full browser gates, lightweight bundle/interaction regression, privacy and original numerical benchmark.

Use the [candidate specification](../../initial_specs/attainmesh-spec-v0.4.md) and [revised common prompt](../COMMON-PROMPT-261226.md). Read this README and relevant original acceptance anchors; accept each increment before the next. An increment may not claim the stage gate passed until all required increments and tests have passed. Record evidence in this folder’s STATUS.md using the common prompt.

## Ordered increments

1. [Join existing workbench to actual worker execution](01-real-worker-integration.md)
2. [Integrate real data, table and graph execution](02-model-import-and-editor.md)
3. [Implement scenario profiles, policy editor and reuse-aware workflow](03-scenarios-and-policy-controls.md)
4. [Implement results view and reproducible project export](04-results-trace-and-export.md)
5. [Verify full client-only workflow and MVP gate](05-end-to-end-privacy-and-release-gate.md)
