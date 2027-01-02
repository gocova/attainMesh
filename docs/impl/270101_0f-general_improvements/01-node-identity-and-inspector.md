# Prompt 01 — Node badges, Inspector header, and graph input picking

Follow the [stage plan](README.md). Start with the project and table-history models, the node canvas in `src/ui/table-workspace.tsx`, and the shared `OperatorInspectorHeader`. Trace both node creation paths and both revision and program input pickers.

## Node numbers

- Give committed program and table lineage nodes a shared project-wide positive integer, including table source nodes. Persist the assigned number and a monotonic allocator as project metadata. Keep execution IDs, revision IDs, and ports as the references used by the model. The number is read-only display metadata.
- Assign numbers in commit order and backfill legacy projects deterministically in a documented order. Keep the same number on reload, node rename, reposition, and in-place repair. A new sibling or copy gets its own number. Deletion, cancellation, restore, and reload must never cause a committed number to be reassigned to a different node. Pending nodes get a number on commit.
- Place the badge immediately after the operator icon at the top-left of each node. Give both similar visual weight. Use a compact rounded non-teal badge with legible contrast and room for multiple digits. Use a non-teal selection treatment in the graph and reserve a distinct warning treatment for input problems.
- In input options show `#12 · Filtered roster` or the equivalent short label. Make table, revision, and port details available where useful. Include the number in accessible names and support finding an input by number. Preserve valid filtering by type, port, table, and revision.

## Inspector header and picking

- Fold the separate Inspector title row into the existing shared sticky header. Use `Cancel | Inspector: <title> | Apply` for editable drafts and `Close` for informational views. Keep buttons legible, fully clickable and keyboard reachable. On narrow widths or long titles, preserve the action buttons and give the operator name priority over the prefix. If the title extends behind a button, clip or fade it beneath the opaque button area and retain the full accessible heading.
- Add **Pick from graph** to eligible input fields. Activate or reveal the existing canvas as needed, distinguish compatible nodes, and route the pick to that field's local draft. For nodes with multiple compatible outputs, ask which port to use. Reuse the ordinary picker's validation and keep the ordinary control available. Escape exits picking without discarding Inspector edits. Return focus to the input control after pick or cancel. Apply commits the binding.

## Verify

Cover mixed legacy projects, new nodes of both kinds, label collisions, reloaded assignments, non-reuse after deletion where available, and old saved references. Exercise keyboard and pointer picking, incompatible and cyclic candidates, cancellation, multiple ports, and routing for either input of a two-input operator. Check nested Inspectors, narrow layouts, and long titles. Measure selection and option rendering on a large graph and confirm metadata edits do not allocate table buffers or cause a redraw.
