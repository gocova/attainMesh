# Stage 5 — Monte Carlo, replay and financial reporting

**Entry:** Stage 4 accepted; fixed and lognormal execution, independent policy VM and immutable snapshot boundaries verified.

**Exit gate:** Bounded multi-policy runs, correct snapshot identity/reuse, independent risk and paired statistics, auditable deterministic replay/export, batch cancellation, measured 50,000×40 benchmark; all mandatory kernel gates.

Read [the common prompt](../COMMON-PROMPT.md) and [the specification](../../initial_specs/attainmesh-spec-v0.3.md). Run these prompts sequentially. Stop after each increment for review; the final prompt verifies the whole stage.

| Order | Prompt | Objective |
|---:|---|---|
| 01 | [01-bounded-runner-and-snapshots.md](01-bounded-runner-and-snapshots.md) | Implement bounded multi-world/multi-policy execution |
| 02 | [02-snapshot-identity-and-reuse.md](02-snapshot-identity-and-reuse.md) | Implement deterministic semantic identities and cache-safe reuse |
| 03 | [03-financial-statistics.md](03-financial-statistics.md) | Implement independent exact empirical risk reporting |
| 04 | [04-paired-comparison-and-scenario-matrix.md](04-paired-comparison-and-scenario-matrix.md) | Implement paired policy/scenario comparisons and robustness reporting |
| 05 | [05-api-replay-audit-and-export.md](05-api-replay-audit-and-export.md) | Expose the public kernel API, trace and reproducible export/import |
| 06 | [06-benchmark-and-kernel-stage-gate.md](06-benchmark-and-kernel-stage-gate.md) | Run the staged integration suite and observe performance |
