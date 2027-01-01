# Formula editor improvements — implementation prompt

Implement the [interaction and engineering plan](01-unified-formula-editor.md). Work in the existing calculated-column inspector and preserve its typed formula language, preview and saved command contract. Record implementation decisions, exact verification results and outstanding issues in a progress file in this directory.

The [270101_0b follow-up](../270101_0b/README.md) specifies shared pickers, streamlined Text and Undo, consistent Inspector headers, and the JSON editor treatment in the rail.

## Stage status

- **Prompt 01 — Implemented and independently reviewed.** The formula canvas
  now ties each part of the displayed expression to the corresponding controls.
  Users can choose values, build calculations with unfinished inputs, apply or
  remove operations explicitly, and edit text in a separate session. See the
  [progress and review ledger](01-progress.md) for verification and performance
  evidence.

Read first: [compact token canvas](../261231_07-formula_editor_ui/01-compact-token-canvas.md), [keyboard and text mode](../261231_07-formula_editor_ui/02-keyboard-editing-and-text-mode.md), [guidance and accessibility](../261231_07-formula_editor_ui/03-inline-guidance-and-accessibility.md), [formula canvas](../261231_03-draw_and_formula_improvements/03-formula-canvas.md), [expression preview](../261231_03-draw_and_formula_improvements/04-expression-preview.md), and [formula contract](../261230_12/formula-contract.md). This prompt supersedes the earlier prohibition on a visible per-selected-node operation action and the old presentation of three competing inline selectors. The newer 261231_07 artifacts already supersede the older 261231_03 per-slot source selectors and local Apply controls; this prompt does not restore them. Other existing contracts remain in force unless specifically revised here. The user-approved design takes precedence over earlier mockups in the conversation.
