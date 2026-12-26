# Stage 1 — Deterministic commercial VM

**Entry:** Stage 0 accepted, decisions and canonical fixture available.

**Exit gate:** Exact fixed ABI/constant round-trip; typed safe instructions and external storage; deterministic DAG compiler with row effects; worked R0 and commercial golden outcomes at S=1 and distinct multi-world batches; all §14.3 Stage 0–1 checks.

Read [the common prompt](../COMMON-PROMPT.md) and [the specification](../../initial_specs/attainmesh-spec-v0.3.md). Run these prompts sequentially. Stop after each increment for review; the final prompt verifies the whole stage.

| Order | Prompt | Objective |
|---:|---|---|
| 01 | [01-register-memory-and-constants.md](01-register-memory-and-constants.md) | Implement fixed register memory and sealed constant segment |
| 02 | [02-typed-instructions-and-masks.md](02-typed-instructions-and-masks.md) | Implement deterministic typed VM primitive execution |
| 03 | [03-indexed-external-storage.md](03-indexed-external-storage.md) | Implement typed external LOAD/STORE for commercial intermediates |
| 04 | [04-dag-compiler-and-lowering.md](04-dag-compiler-and-lowering.md) | Compile commercial DAGs into scoped typed node programs |
| 05 | [05-commercial-golden-and-stage-gate.md](05-commercial-golden-and-stage-gate.md) | Execute the worked enterprise-state commercial fixture |
