# Set 04 · Prompt 02 · Represent table edits in the shared DAG

## Objective

Represent table edits in the shared DAG.

## Prerequisites and reuse

A working table import and edit flow. Reuse the table command path, project graph types, and operator registry.

## Scope

Represent each successful data-changing command as one new transformation node connected to the input view revision, with a new immutable output revision. A committed range edit is one command. Add graph navigation, inspection, and editing of the supported commands from both surfaces. Enable dependency tracking and revision navigation or undo/redo. Use one draft across Quick, Table, and Graph. Expose the input lineage and the materialized output for each table-producing node so [Set 05](../261227_05/README.md) can use them in the combined workspace.

## Out of scope

No separate table evaluator, general formula language, full relational palette, or advanced graph layout.

## Technical contracts

Stabilize row sets and versioned column references. Share untouched columns. Apply edits to the selected input revision according to the derived-table edit or override rules. An edit from an earlier revision creates a branch and preserves existing downstream revisions. Rejected edits and presentation-only actions create no transformation node or revision. Preserve unsupported nodes and prevent stale results on invalid drafts.

## Acceptance

Commit a range edit and a basic transform. Verify one new node and one output revision per command, the correct input links, and the resulting values. Edit from an earlier revision and verify that the original downstream path remains available. Verify column sharing, undo/redo, persistence across modes, and unchanged execution identity and node count after presentation-only actions or rejected edits.

## Completion report

Record the change, commands and results, limitations, and remaining gate items in the stage STATUS.md.
