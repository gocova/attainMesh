# Stage 0 — Contracts and harness

**Entry:** Repository inspected; no kernel implementation assumed.

**Exit gate:** Approved contracts/decisions, strict build/typecheck/test harness, valid minimal versioned model and independent golden fixture; structured validation errors for duplicate IDs, invalid units and nonfinite configuration.

Read [the common prompt](../COMMON-PROMPT.md) and [the specification](../../initial_specs/attainmesh-spec-v0.3.md). Run these prompts sequentially. Stop after each increment for review; the final prompt verifies the whole stage.

| Order | Prompt | Objective |
|---:|---|---|
| 01 | [01-contracts-and-decisions.md](01-contracts-and-decisions.md) | Review and agree architectural contracts |
| 02 | [02-scaffold-and-test-harness.md](02-scaffold-and-test-harness.md) | Establish strict kernel scaffolding and test commands |
| 03 | [03-schema-fixtures-and-stage-gate.md](03-schema-fixtures-and-stage-gate.md) | Implement versioned contracts, validation and the golden fixture |
