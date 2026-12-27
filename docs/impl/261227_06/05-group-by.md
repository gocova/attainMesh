# Set 06 · Prompt 05 · Author grouped views and verify the integrated workflow

## Objective

Make grouping discoverable from the table editor and produce a reproducible view with a new row grain.

## Prerequisites and reuse

[Prompt 04](04-add-columns.md) accepted. Reuse the typed table registry, preview and commit flow, immutable graph revisions, and calculated-output protections.

## Scope

- Put a labeled **Group by** action in the table editor toolbar. Let users choose one or more grouping columns and one or more named aggregations. Support row count, numeric sum, and numeric average. Preview the resulting schema and sample rows, then publish one `GROUP BY` node on **Apply**. Persist the ordered grouping columns, aggregation functions, input column IDs where required, and stable output column IDs.
- Infer grouping column types, aggregate units, and output grain before execution. Count includes every row in the group and is a dimensionless whole number. Sum and average preserve the input numeric unit and ignore null values. An all-null measure produces null for sum and average. Keep zero distinct from null. Reject incompatible aggregate types and duplicate output names before publishing.
- Group by typed value tuples, with null separate from empty text and no dependence on display sort order. Use deterministic group ordering from the input revision and stable row identities from unambiguous typed tuples. Provide a unique text key for the grouped output using the existing table contract. Check that tuples which differ only by delimiters or null versus empty text get distinct keys. An empty input yields an empty grouped output with the inferred schema.
- Treat grouped output as read-only for direct entry, row actions, and clipboard writes, including through subsequent transforms. Allow users to sort, export, and build further transformations on the selected view. Keep the grouping configuration accessible through its node and use the immutable sibling behavior when revising it.

## Acceptance

1. Group a fixture with multiple key columns, repeated keys, null and empty grouping values, and numeric values including zero and null. Check exact group rows, unique key and row identities, count, sum, average, and all-null outputs against hand calculations. Check empty input and invalid aggregation configuration.
2. Run the same group node through materialization and registry replay. Check output schema, units, row identities, and values. Verify that display sorting never changes group membership, model order, or keys. Export the grouped view and check its exact schema and values. Attempt direct edits, insertion, removal, and a paste and verify read-only enforcement.
3. In the built application, import a CSV through the assistant, insert and edit a source row, sort, reorder columns, filter, add a calculation, and group. Inspect the original and each output through the breadcrumb and graph, compare CSV exports, and verify alignment between the selected node, path, and grid. Check one node and immutable output per successful edit or transform and unchanged lineage after display actions, invalid input, or cancellation. Open and close the results dock during the workflow and verify selection and editor visibility.
4. Run the applicable root Yarn typecheck, model and service tests, production build, full browser suite, and bundle measurement. Verify lazy grid loading on Quick, local CSV processing, and the existing 100 KiB cold and 250 KiB full gzip JS budgets. Record actual results and remaining limitations before beginning Set 07.

## Completion report

Record grouping rules and identity behavior, independent expected results, integrated browser evidence, and bundle measurements in [STATUS.md](STATUS.md).
