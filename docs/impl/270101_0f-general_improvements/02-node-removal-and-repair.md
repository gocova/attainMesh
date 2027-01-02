# Prompt 02 — Node removal and consumer repair

Follow the [stage plan](README.md). Trace uses through program edges, table lineage `input` and `inputB`, program table bindings, table heads and navigation, explicit revision references, and capture and replay. Use the node and port IDs to resolve dependencies and use badge numbers to identify them in the UI.

## First increment — Unused nodes

- Add **Delete node** to a quiet footer near the bottom of the selected committed node's Inspector. Open an Inspector confirmation identifying the node by badge and name. Explain any visible consequence, including the fallback revision when deleting an active leaf. Cancel or Escape returns focus without a commit.
- Allow deletion of unused program nodes and unused table lineage nodes. Block deletion when there is a consumer and name the consumers in the Inspector. Handle source nodes explicitly. Deleting a table's sole source must not implicitly delete the table or leave a dangling head. Direct the user to the table-level workflow when applicable.
- In the commit, remove only the selected live node. Resolve the selected revision, active head and navigation tip to a valid deterministic fallback where affected. Preserve historical revision and completed-run data required to browse history or replay. Update graph selection, diagnostics and derived display state from the same committed change. Revalidate dependencies at confirmation so a stale Inspector cannot delete a newly used node.

## Follow-up — Remove first, reconnect afterward

- Enable the same action for nodes with consumers. Show the direct consumers and affected input fields before confirmation, plus the downstream impact when relevant. On confirm, remove only the selected live node and record disconnected input state for each direct consumer. Keep enough information to explain the missing binding and propose compatible sources, including the removed badge and expected input type. Keep other nodes and their settings, positions, badges, and unaffected bindings.
- Use a warning border, background, and visible icon or label distinct from the normal selected-node state. Keep direct consumers highlighted until their missing inputs are repaired. Show transitively blocked nodes with a status that identifies the upstream issue. Make selection and warning state distinguishable even when they coincide.
- Expose repair in each consumer's Inspector with the ordinary input picker and **Pick from graph**. Validate type, schema, port, and cycle constraints before Apply. Commit successful repairs individually and refresh only the affected downstream closure. A node with several missing inputs remains blocked until all required fields are repaired. Do not infer a replacement from the removed node's parent.
- Keep disconnected steps visible in the authoring graph and surface actionable diagnostics when a draft operation or new run requires them. Prevent stale table results from appearing as live outputs of blocked nodes. Preserve usable paths that do not depend on the disconnection. Never resolve a broken live input from archived revision data by accident. Completed result replay uses its captured inputs.
- Keep disconnected edges and table inputs explicit in saved or durable draft state, with defined behavior across reopening. Validate or reconcile latest graph state on commit. Reuse dependency indexes, planner checks, and bounded authoring execution where applicable. Preserve history via existing revision and capture contracts and verify that archived lineage does not reappear as a live node.

## Verify

Cover source-node constraints, head and off-head leaves, table and program nodes, cross-table and second inputs, multiple and transitive consumers, selected nodes with warnings, stale confirmations, cycles and schema rejection, reconnection in more than one order, unrelated branch usability, and captured replay before and after removal. Confirm the deleted badge remains retired and that neither removal increment cascades. On a branched large graph, verify that repair refreshes the affected closure and does not rebuild unrelated outputs.
