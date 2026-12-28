# Set 0A · Prompt 02 · Author the synthetic commercial model in the UI

## Objective

Author the synthetic commercial model in the UI.

## Prerequisites and reuse

Commercial kernels and deterministic goldens pass. Reuse the [table and node workspace](../261227_05/01-table-node-workspace.md), Table/Graph commands, operator registry, and world inspector.

## Scope

Expose entry points for calculated columns, filters, joins, aggregation, allocation, and publication in Table and Graph. Configure new and existing nodes in the Inspector with typed fields, input and output context, preview, validation, and Apply or Cancel. Route legacy spreadsheet configuration forms through the Inspector. The column filter shortcut preselects the column and hands off focus to the Inspector, where the same Filter editor serves the shortcut, the toolbar, and the saved node. Populate downstream selectors from inferred schemas and locate validation errors at their nodes or inputs. Wire Quick roster and distribution configuration to the real simulation service. See the [operator editor addendum](OPERATOR-EDITOR-ADDENDUM.md).

## Out of scope

No baked-in company logic, parallel editor model, or policy comparison release gate.

## Technical contracts

Use the same serialized project and operator configuration across views. Preserve selection and world context, expose lineage, and allow changing upstream inputs without losing valid downstream configuration.

Preserve the toolbar input default when extending authoring. Verify historical table revisions, multiple compatible ports, missing inputs, and source operators. Capture the upstream selection before opening a draft and prefill only a unique compatible match. Keep its binding editable in the Inspector.

## Acceptance

Author the synthetic commercial walkthrough from imported roster, generator parameters and weight tables through the UI, then build an equivalent graph through the explicit graph workflow. Compare typed outputs, per-world inspection, lineage, and validation. Complete the beginner roster-to-results flow.

Exercise new and saved node configuration through the Inspector from Table and Graph. Check the spreadsheet filter handoff with pointer and keyboard, the original-input preview when revising a filter, and the resulting breadcrumb, graph node, and materialized output after Apply. Verify that Cancel leaves lineage unchanged.

## Completion report

Record the change, commands and results, limitations, and remaining gate items in the stage STATUS.md.
