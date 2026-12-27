# Stage 4 / Set 261226_0D — Counterfactual policies and accounting

> Historical v0.4 stage. See the [v0.5 roadmap](../README-261227.md) and [migration matrix](../migrations/261227-world-aware-columnar/MIGRATION-MATRIX.md#v04-prompt-crosswalk) for the forward sequence and prompt dispositions.

**Prerequisite:** Set 0A accepted.

**Gate:** Original immutable snapshots/policy/accounting golden and linear Quick test.

Use the [candidate specification](../../initial_specs/attainmesh-spec-v0.4.md) and [revised common prompt](../COMMON-PROMPT-261226.md). Read this README and relevant original acceptance anchors; accept each increment before the next. An increment may not claim the stage gate passed until all required increments and tests have passed. Record evidence in this folder’s STATUS.md using the common prompt.

## Ordered increments

1. [Seal commercial published worlds and validate policy imports](01-immutable-snapshots-and-imports.md)
2. [Implement deterministic policy programs on the shared VM](02-payout-curves-and-policy-compiler.md)
3. [Implement explicit atomic revenue and payable accounting scopes](03-accounting-and-reference.md)
4. [Integrate two policy programs and prove snapshot isolation](04-policy-paired-golden-gate.md)
5. [Implement the Quick amount/rate linear policy template](05-quick-commission-policy.md)
