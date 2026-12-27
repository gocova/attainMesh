# Set 0A · Prompt 02 · Author the synthetic commercial model in the UI

## Objective

Author the synthetic commercial model in the UI.

## Prerequisites and reuse

Commercial kernels and deterministic goldens pass. Reuse the [table and node workspace](../261227_05/01-table-node-workspace.md), Table/Graph commands, operator registry, and world inspector.

## Scope

Expose calculated columns, filters, joins, aggregation, allocation, and publication configuration through Table and Graph. Populate downstream selectors from inferred schemas and locate validation errors at their nodes or inputs. Wire Quick roster and distribution configuration to the real simulation service.

## Out of scope

No baked-in company logic, parallel editor model, or policy comparison release gate.

## Technical contracts

Use the same serialized project and operator configuration across views. Preserve selection and world context, expose lineage, and allow changing upstream inputs without losing valid downstream configuration.

## Acceptance

Author the synthetic commercial walkthrough from imported roster, generator parameters and weight tables through the UI, then build an equivalent graph through the explicit graph workflow. Compare typed outputs, per-world inspection, lineage, and validation. Complete the beginner roster-to-results flow.

## Completion report

Record the change, commands and results, limitations, and remaining gate items in the stage STATUS.md.
