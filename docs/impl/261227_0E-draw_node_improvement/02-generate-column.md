# Set 0E · Prompt 02 · Author a Generate column node

## Objective

Generate one value for each input row in each simulated world and expose it as a column in the table and graph.

## Prerequisites and reuse

[Prompt 01](01-project-variables.md) provides the variable model and sheet. Reuse the revision-aware workspace, [Inspector authoring rules](../261227_0A/OPERATOR-EDITOR-ADDENDUM.md), [generator distributions and addressed streams](../261227_07/01-stochastic-providers.md), and [unified operator registry](../OPERATOR-LIFECYCLE-261227.md).

## Scope

- Add **Add column → Generate column** in the table and a corresponding graph action. Open the same Inspector from either entry point and from an existing node. Starting from the table preselects its current revision as **Input A**.
- Configure the input revision, output column name, distribution, and each parameter in the Inspector. Offer **Fixed value**, **Input column**, or **Project variable** for each field. List compatible columns from Input A and compatible project variables. Reuse the existing distribution fields, including fields in routing branches.
- Apply creates one selectable graph node linked to Input A and one derived table revision. Show the resulting schema in the workspace and expose the generated column as read-only. Keep the reusable generator asset and existing standalone `generator.draw` paths available for saved projects.

## Technical contracts

Persist the recipe and output column identity in the table lineage. Infer the output schema without drawing values. At runtime, carry world-varying numeric columns in bounded column buffers alongside shared table data. Include those buffers in execution budgeting. Extend numeric projection to preserve the generated column's row and world axes for downstream arithmetic. Validate downstream operators that cannot yet handle world-varying values.

Resolve fixed values and project variables as scalars. Resolve column parameters by stable column ID for the current input row and, for world-varying columns, the current world. Validate typed references and distribution constraints. Report missing or invalid data at the parameter and input row, including the world for a world-specific failure. Cached and prepared values must use the same validation as replay.

Use actual Input A rows after upstream transforms. An empty input produces zero values per world and retains the output schema. Address draws with the existing seed, generator binding and stream, input row identity, and world identity. Keep legacy `generator.draw` stream behavior compatible. Use the same draw kernel for one world and for batches.

## Acceptance

1. Create a Generate column node from the spreadsheet and from the graph. Verify the Input A default, Inspector bindings, lineage, and selectable output. Reopen the saved node from the graph. Confirm Cancel and invalid Apply leave the draft unchanged.
2. On a two-row roster with expected attainment of 80% and 120%, bind Gaussian center to that column and standard deviation to a zero-valued project variable. Verify exact outputs of 80% and 120% in multiple worlds. Project the generated column and use it in arithmetic. Exercise a fixed numeric field, a boolean field, and an upstream world-varying parameter.
3. Exercise incompatible types, a removed variable, a missing cell, and a parameter outside its valid range. Verify precise diagnostics and atomic failure. Confirm a filtered or empty input determines the output size.
4. Compare the same row and world after reordering rows, filtering other rows, and changing batch size. Run existing standalone generator, asset, and Quick fixture checks.

## Completion report

Record the authoring, inference, execution, and compatibility evidence in [STATUS.md](STATUS.md).

## Implementation handoff

Generate column stores its recipe and output column ID in the table revision graph. Apply runs a one-world preflight through the same registry used by batch execution and replay. Scalar constraints validate even on an empty input. Constraints involving input columns validate against the corresponding row and world.

Invariant cell edits and column operations carry generated buffers forward. Filtering by an invariant column retains only matching rows in those buffers. To use generated values in arithmetic, project the numeric column into the graph. Join, Resize, and Group by require inputs without generated columns.

The existing World replay Inspector can show up to 100 numeric values from a generated column. This provided an end-to-end worker check for Prompt 02. Prompt 03 owns the spreadsheet world picker and paged table output. See the [stage ledger](STATUS.md#prompt-02-independent-review) for review evidence.
