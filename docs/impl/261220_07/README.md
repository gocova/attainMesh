# Stage 2 — Joinable tables and binding

**Entry:** Stage 1 accepted; in-memory deterministic commercial program executes golden fixture.

**Exit gate:** CSV/JSON import and keyed joins, fieldwise overrides, stable entity/constant/source/slot bindings and lineage; imported golden equivalent to in-memory execution; joins out of VM hot loop.

Read [the common prompt](../COMMON-PROMPT.md) and [the specification](../../initial_specs/attainmesh-spec-v0.3.md). Run these prompts sequentially. Stop after each increment for review; the final prompt verifies the whole stage.

| Order | Prompt | Objective |
|---:|---|---|
| 01 | [01-portable-project-import.md](01-portable-project-import.md) | Implement canonical JSON and robust CSV ingestion |
| 02 | [02-join-override-resolution.md](02-join-override-resolution.md) | Implement keyed joins and separate scenario/policy overrides |
| 03 | [03-bindings-and-imported-golden-gate.md](03-bindings-and-imported-golden-gate.md) | Bind resolved tables to VM contracts and verify imported model |
