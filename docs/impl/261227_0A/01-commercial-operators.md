# Set 0A · Prompt 01 · Execute relational and allocation transformations

## Objective

Execute relational and allocation transformations.

## Prerequisites and reuse

The typed DAG, table revisions, and worker execution are available. Reuse schema inference, diagnostics, stable row keys, and prepared views.

## Scope

Implement column arithmetic and conditionals needed for the model, lookup and keyed join, selection/filter, grouped aggregation, weighted allocation, MAX and intermediate publication. Implement sparse fixed-value column behavior using a keyed source and join.

## Out of scope

No role-specific commercial engine, general SQL, or world-varying join cardinality.

## Technical contracts

Prepare immutable relationship indices outside the world loop. Validate duplicate and missing keys, allocation weights and explicit null behavior. Preserve separate source, rollup, and attributed values with lineage.

## Acceptance

Run the [v0.4 deterministic and product fixtures](../../initial_specs/attainmesh-spec-v0.4.md#115-new-product-acceptance-fixtures-independent-of-the-original-regression) for commercial outputs, including sparse 12/0/absent, duplicate keys, weighted allocation, explicit MAX and publication of both source ratio and amount. Compare manually derived outputs across two worlds.

## Completion report

Record the change, commands and results, limitations, and remaining gate items in the stage STATUS.md.
