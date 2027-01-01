# Prompt 03. Align editable Inspector headers

Apply the [shared Inspector header contract](../261227_0A/OPERATOR-EDITOR-ADDENDUM.md#inspector-authoring-requirement) across the editable Inspector views. Keep the current views and entry points.

## Work

1. Inventory the pending and saved editor branches in `src/ui/inspector.tsx` and the table transform, filter, grouping, operator, calculated-column, generated-column, and generator editors. Record each draft's current Apply and Cancel behavior. Include the input-selection state when an operator opens before an input is chosen. Inspect `OperatorInspectorHeader` and the sticky header CSS.
2. Reuse the shared **Cancel | Title | Apply** header for every editable Inspector draft. Place it at the top of the active editor and keep it visible during Inspector scrolling. Migrating an editor to the shared header should remove its duplicate final action row. Preserve each view's accessible form name, title, validation focus, pending and saved states, and submit/discard paths. Keep secondary actions such as **Generate new draw** and **Apply as branch** distinct from final Apply.
3. Move Calculated column and Generate column to the shared header. For standalone Generator settings, give the active asset, variable-binding, or source-override draft the same header while keeping each existing commit boundary and action meaning. Keep already-wired immediate assignments and preview controls in their current workflow. When several independent drafts are available, the header must clearly identify the active one. Applying one draft must not save another, and canceling it must not discard another.
4. Keep the current editor selected by each toolbar, grid, graph, or saved-node entry point. Keep JSON parameter editing in its current Inspector where used. Leave read-only Inspector views and current grid-local editing workflows in place. Record how existing alternate entry points continue to reach their current editors.

## Acceptance and focused verification

- Confirm the three-part sticky header across the editable inventory, including narrow and stacked layouts, without overlap around long titles and diagnostics. Exercise keyboard order and reachable focus while scrolling.
- Verify Apply, failed validation, Cancel, and reopening in Calculated column, Generate column, and the editable Generator settings. Verify that independent generator drafts retain their original commit boundaries. Confirm headers already using the shared component still submit and cancel through their original paths.
- Check that formula Text actions and Undo remain local to the editor, and that generated-column redraw and branch creation retain their current behavior.
- Run the affected cases from `calculated-column-12.spec.ts`, `formula-editor-unified-07.spec.ts`, `generators-07.spec.ts`, `world-formula-03.spec.ts`, `operator-inspector-0a.spec.ts`, `group-by-06.spec.ts`, `table-transforms.spec.ts`, and `workspace-shell-06.spec.ts` as indicated by the final diff. Use the [stage verification instructions](README.md) and record the inventory, commands, and results in the ledger and tracker.
