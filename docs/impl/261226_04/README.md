# Stage 1 / Set 261226_04 — Canonical interactive authoring

> Historical v0.4 stage. See the [v0.5 roadmap](../README-261227.md) and [migration matrix](../migrations/261227-world-aware-columnar/MIGRATION-MATRIX.md#v04-prompt-crosswalk) for the forward sequence and prompt dispositions.

**Prerequisite:** Set 01 accepted.

**Gate:** Real shared project, graph/table commands and sparse lookup round-trip; browser tests and visual lightweight baseline regression; fixture numerical service only.

Use the [candidate specification](../../initial_specs/attainmesh-spec-v0.4.md) and [revised common prompt](../COMMON-PROMPT-261226.md). Read this README and relevant original acceptance anchors; accept each increment before the next. An increment may not claim the stage gate passed until all required increments and tests have passed. Record evidence in this folder’s STATUS.md using the common prompt.

## Ordered increments

1. [Implement canonical draft and transactional graph commands](01-canonical-authoring-contracts.md)
2. [Implement guided table operations and general sparse fixed-value columns](02-table-authoring-commands.md)
3. [Connect the visual graph editor to shared commands](03-graph-editor-parity.md)
4. [Persist generator assets, override and commission mapping edits](04-generator-policy-mapping.md)
5. [Verify real authoring model and portable draft round trip](05-draft-roundtrip-authoring-gate.md)
