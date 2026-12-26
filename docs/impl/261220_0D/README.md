# Stage 4 — Fixed and lognormal stochastic provider

**Entry:** Stages 0–3 accepted; commercial VM/policies work on fixed inputs.

**Exit gate:** Provider registry and versioned indexed streams; fixed route equals deterministic reference; validated lognormal parameters/theory; seed, ordering, width and CRN invariance, only independent sources populate R1.

Read [the common prompt](../COMMON-PROMPT.md) and [the specification](../../initial_specs/attainmesh-spec-v0.3.md). Run these prompts sequentially. Stop after each increment for review; the final prompt verifies the whole stage.

| Order | Prompt | Objective |
|---:|---|---|
| 01 | [01-providers-and-indexed-randomness.md](01-providers-and-indexed-randomness.md) | Implement provider registry and stable addressed random streams |
| 02 | [02-lognormal-and-diagnostics.md](02-lognormal-and-diagnostics.md) | Implement first stochastic distribution with theoretical diagnostics |
| 03 | [03-source-binding-reproducibility-gate.md](03-source-binding-reproducibility-gate.md) | Integrate providers into commercial world execution and prove invariance |
