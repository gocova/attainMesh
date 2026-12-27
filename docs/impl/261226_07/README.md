# Stage 2 / Set 261226_07 — Kernel contracts and deterministic VM

> Historical v0.4 stage. See the [v0.5 roadmap](../README-261227.md) and [migration matrix](../migrations/261227-world-aware-columnar/MIGRATION-MATRIX.md#v04-prompt-crosswalk) for the forward sequence and prompt dispositions.

**Prerequisite:** Set 04 accepted.

**Gate:** Confirm one TypeScript-like WASM-first target (AssemblyScript preferred); pass original deterministic ABI/VM/commercial golden on selected runtime.

Use the [candidate specification](../../initial_specs/attainmesh-spec-v0.4.md) and [revised common prompt](../COMMON-PROMPT-261226.md). Read this README and relevant original acceptance anchors; accept each increment before the next. An increment may not claim the stage gate passed until all required increments and tests have passed. Record evidence in this folder’s STATUS.md using the common prompt.

## Ordered increments

1. [Finalize kernel contracts and prove TypeScript-like WASM bridge](01-kernel-contracts-wasm-bridge.md)
2. [Complete portable kernel scaffold and test harness](02-scaffold-and-test-harness.md)
3. [Complete runtime contracts and unchanged deterministic golden fixture](03-schema-fixtures-and-stage-gate.md)
4. [Implement fixed register memory and sealed constant segment](04-register-memory-and-constants.md)
5. [Implement deterministic typed VM primitive execution](05-typed-instructions-and-masks.md)
6. [Implement typed external LOAD/STORE for commercial intermediates](06-indexed-external-storage.md)
7. [Compile commercial DAGs into scoped typed node programs](07-dag-compiler-and-lowering.md)
8. [Execute the worked enterprise-state commercial fixture](08-commercial-golden-and-stage-gate.md)
