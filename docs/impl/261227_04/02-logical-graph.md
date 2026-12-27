# Set 04 · Prompt 02 · Represent table edits in the shared DAG

## Objective

Represent table edits in the shared DAG.

## Prerequisites and reuse

A working table import and edit flow. Reuse the table command path, project graph types, and operator registry.

## Scope

Represent each committed data-changing action as an immutable logical table revision. Add graph navigation, inspection, and editing of the supported commands from both surfaces. Enable dependency tracking and revision navigation or undo/redo. Use one draft across Quick, Table, and Graph.

## Out of scope

No separate table evaluator, general formula language, full relational palette, or advanced graph layout.

## Technical contracts

Stabilize row sets and versioned column references. Share untouched columns. Define derived-table edit routing or explicit overrides. Preserve unsupported nodes and prevent stale results on invalid drafts.

## Acceptance

Commit a range edit and a basic transform, inspect resulting graph nodes and values, and verify column sharing, undo/redo, persistence across modes, and unchanged execution identity after presentation-only edits.

## Completion report

Record the change, commands and results, limitations, and remaining gate items in the stage STATUS.md.
