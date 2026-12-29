# Set 0E · Prompt 01 · Create the Project variables sheet

## Objective

Give authors a spreadsheet surface for named scalar values that generator parameters can reuse.

## Prerequisites and reuse

Reuse the [workspace shell](../261227_06/01-workspace-shell.md), spreadsheet editing surface, typed value parsing where compatible, canonical project revisions, and [simulation snapshot](../261227_07/02-worker-and-replay.md). Add variable records to the project model so existing projects can load with an empty collection.

## Scope

- Add **Project variables** to the left sidebar. Selecting it opens the settings sheet directly in the spreadsheet editor. Edit values in the sheet and use the sidebar entry for navigation.
- Show exactly `variable_name`, `variable_type`, and `variable_value`. Support adding, editing, and deleting rows with fixed column names, types, and order. Start with Number, Percentage, Boolean, and Text as variable types and use the selected type to validate the value.
- Commit valid row changes directly to project settings. Keep the sheet outside the dataflow and operator input pickers. Nodes access individual variables through named scalar parameter bindings.
- When a referenced variable is deleted or its type changes, list affected nodes before applying the edit. Indicate which bindings would become invalid. If the edit goes ahead, surface unresolved or incompatible bindings at the affected nodes and block their execution until corrected.

## Technical contracts

Each row has a stable internal variable ID separate from its display name. Require a trimmed, nonempty, unique name and a value that conforms to its declared type. Reject an invalid row atomically. Preserve zero, false, and empty text as their declared values. Persist references by ID so renames retain bindings and creating another variable with a previously used name cannot silently retarget one.

Successful changes advance the project settings revision and create zero table revisions or graph nodes. Capture the referenced IDs, types, and values in the immutable simulation snapshot. Replay resolves them from the snapshot taken for that run. Coordinate the generator usage list and end-to-end replay check with [Prompt 02](02-generate-column.md) and [Prompt 03](03-world-preview.md).

## Acceptance

1. Open the sheet from the sidebar. Verify the three fixed columns, row editing, and absence from graph input pickers. Add, edit, and delete valid rows and verify that the graph node and table revision counts stay the same.
2. Reject a blank or duplicate name and a malformed value without partially updating the record. Round-trip typed values, including zero, false, and empty text.
3. Bind a node to a variable. Rename it and verify that the same ID resolves to the new name. Attempt deletion and a type change and verify that the affected nodes are listed. After an incompatible edit, verify an actionable diagnostic on each broken binding.
4. Capture a run, edit a referenced value in the draft, and replay the captured snapshot. Verify the original typed value is used and a fresh run uses the edited value.

## Completion report

Record the sheet, validation, reference, and snapshot evidence in [STATUS.md](STATUS.md). Record pending integration checks as open until the dependent prompt verifies them.

## Implementation handoff

Project variables use the workspace spreadsheet with fixed columns, a typed form for adding rows, and direct cell and clipboard edits. Percentage values display as decimal fractions. The value editor accepts either a fraction such as `0.25` or a percent such as `25%`. Successful changes advance the settings and draft revisions.

The existing `generator.draw` Inspector provides end-to-end binding and replay coverage for this prompt. It stores stable variable IDs and expected types for individual distribution fields, including fields in routing branches. Numeric fields accept Number or Percentage, and Boolean fields accept Boolean. Per-source overrides take precedence over the resolved node defaults. A completed run stays available in memory and is marked as a previous run after a settings edit. Its worker replay uses the captured values.

Prompt 02 owns these bindings in the Generate column Inspector and their use in downstream tables. Prompt 03 owns replay in the table world preview. See the [independent review](STATUS.md#prompt-01-independent-review) for verification.
