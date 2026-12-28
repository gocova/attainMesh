# Set 0D · Prompt 01 · Compare policies across immutable commercial worlds

## Objective

Compare policies across immutable commercial worlds.

## Prerequisites and reuse

The commercial workflow and published outputs are verified. Reuse the policy program kind, simulation service, and typed registry.

## Scope

Add configurable payout curves and policy authoring, read-only publication consumption, Quick linear commission, two-policy comparison, and aggregate results with P10/P25/P50/P75/P90 and paired deltas. Show the difference between unique revenue and attributed amounts.

Open policy nodes in the Inspector for configuring publication bindings, payout curve references and applicable node parameters. Quick starts the authoring flow and opens the relevant Inspector controls. Follow the [shared Inspector contract](../COMMON-PROMPT-261227.md#architecture-and-product-gates).

## Out of scope

No hardcoded company payout rules, policy-to-commercial feedback, or release deployment.

## Technical contracts

Use immutable published outputs keyed by compatible scenario, revision, and world identities. Define interval and extrapolation rules, missing commission behavior, undefined ratio counts, and percentile convention. Compute paired deltas per world before summarizing.

## Acceptance

Reproduce the v0.4 deterministic monetary golden and Quick commission checks including zero revenue and missing amounts. Prove policies cannot mutate outputs, payout-only edits do not redraw worlds, and misaligned worlds cannot be paired.

Verify policy node settings can be created, validated, and revised in the Inspector through Quick and Graph, leading to the expected paired results.

## Completion report

Record the change, commands and results, limitations, and remaining gate items in the stage STATUS.md.
