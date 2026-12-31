# Prompt 03 · Build the collapsible formula canvas

Give Calculated column one surface for reading and editing the formula in the Inspector. Build on the current [Inspector authoring behavior](../261230_12/03-inspector.md), [formula syntax](../261230_12/formula-contract.md#typed-formula-syntax), and the compatible input rules from [Prompt 02](02-formula-inputs-and-arithmetic.md).

## Canvas and editing

- Render the saved expression tree as the compact formula. Reuse the same tree in the guided controls and keep incomplete slots in draft state. Support unary and binary operations, If / else, and Range switch at the root and wherever a nested expression is valid. Keep existing create, edit, input revision, cancel, and save handoffs.
- Use colored `[column]` references for ordinary and generated columns, `{global}` references for project values, directly displayed typed literals, and distinctive operations. Keep the notation legible through delimiters, glyphs, and text as well as color. Use a monospace font for formula text and the regular Inspector font for controls.
- Align opening and closing parentheses at the same depth and indent the group's contents one visual step. Keep the group indentation when opening a part. For an open binary expression, show the left operand, operator, and right operand on separate rows. Fit long names, deeply nested formulas, and inline controls in the Inspector without making the active controls inaccessible.
- Give each open operand a source or type selector, the appropriate value field or picker, and a local **Apply**. A successful local Apply folds that operand in place. For example, after applying the left operand of multiplication, show compact `[quota]` above `*` while the other operand can remain open. Make the operator editable in place. Preserve operands when changing an operator or wrapping an operand where possible, and show any resulting incompatibility where it occurs.
- Give compact expressions visible hover and keyboard focus cues. Opening a completed group reveals only its immediate level and leaves nested groups compact. Opening a leaf reveals its inline controls. Keep focus on the edited part or move it to the next required slot after it is applied.
- Let users reach and operate all controls with the keyboard. In a focused slot, provide `[` and `{` shortcuts for column and project-value selection where compatible. When a picker is open, `Enter` chooses its highlighted option. With that picker closed, `Enter` applies the focused slot. `Tab` follows focus order. Escape first dismisses the active picker or exits the local edit. Save the full calculation through the Inspector's final **Apply** after validating the whole tree.

## Copy and paste

- Support copying the full formula and copying a focused part. Write canonical formula text that preserves grouping, escaping, typed literals, and stable disambiguation of references. Provide clearly labeled ways to invoke both actions and support the platform clipboard shortcuts in the canvas.
- Paste a complete formula into the canvas or a subexpression into the selected slot. Parse and bind against the selected input revision and project settings. Use the same compatibility checks for internal and external paste. A successful paste becomes structured, collapsible content in place. A failed parse, bind, type, or slot check leaves the existing draft intact and reports the issue near the target.
- Respect normal clipboard behavior inside literal inputs and pickers. The formula canvas focuses on structured local editing and paste, with grouping produced by the operations the user chooses.

## Acceptance

- Build and reopen a nested multiplication with a generated column and a project value. Verify compact notation, local Apply, keyboard focus, independent folding, and the whole-formula Apply. Edit an operator without losing compatible operands.
- Create and edit a Boolean condition, a nested If / else, and a Range switch with fixed and global cutoffs. Check compatible picker options, validation on incompatible changes, and existing legacy calculations opened in the new canvas.
- Round-trip a full formula and a nested part through plain text. Cover escaped or duplicate labels, explicit currency, and malformed or incompatible paste. Verify failed local actions leave the draft available for correction, and cancelling the Inspector leaves the saved formula intact.
