# Calculated column interaction

The formula describes what the calculated column returns. A formula can be as simple as a column reference or can have several steps. Name the steps with familiar actions such as Add, Divide, or Convert currency. Keep operation descriptions, examples, and actionable type, currency, and reference guidance available in the chooser, contextual messages, or help.

This specification updates the [unified formula editor design](../270101_07-formula_editor_improvements/01-unified-formula-editor.md). The existing [formula contract](../261230_12/formula-contract.md) governs typing, evaluation, and saved formulas. The [shared Inspector specification](../261227_0A/OPERATOR-EDITOR-ADDENDUM.md#inspector-authoring-requirement) governs the top actions.

## Choosing an input

An unfinished input opens the same picker as the source tag on a filled input. Offer **Column**, **Fixed value**, **Global**, and **Use formula…** through that picker, with the choices appropriate to the selected position. The trigger can say **Choose input** when empty and show the current source when filled. The same editor controls select references and edit fixed values in either state. Keep the current value until the user chooses the new value. If the user cancels or dismisses the picker, return focus to its trigger. Reopening the source picker from the operation chooser closes the chooser. Range cutoffs retain their Fixed and Global control and interval checks. Switching either way retains the current cutoff until a replacement is entered or selected.

Place a small, focusable info control beside an unavailable source choice. A click, tap, or keyboard activation reveals the reason. An unavailable Global choice can explain that none of the project's globals match the required type. Keep a visible, located diagnostic if the formula already contains an incompatible reference. A blank prompt in a picker is guidance and cannot be selected as a value.

## Building a formula

**Use formula…** opens a single operation chooser. From an empty position, start the chosen step with unfinished inputs. From a filled position, keep the entire selected value or formula as the first input and leave any additional inputs unfinished. Select and focus the next unfinished input. For a completed one-input step, select the new step. Each change has one Undo entry.

- **Inside out.** Choose Revenue, then **Use formula… → Subtract**. Revenue stays first. Choose Cost for the next input. Select the whole difference and choose **Use formula… → Divide**. The difference stays first. Choose Units for the next input.
- **Outside in.** Choose **Use formula… → Divide** from an empty position. In its first input choose **Use formula… → Subtract**, then fill Revenue and Cost. Fill Units in the second input of Divide. Both paths produce `([Revenue] - [Cost]) / [Units]`.

Selecting an existing operator opens the same chooser to change that operation with its current inputs. For example, change Subtract to Add while keeping Revenue and Cost in order. If a change would drop a filled input, require an explicit choice of what to keep. Keep operation removal and Undo as separate actions. Operation choices explain compatibility and show the affected formula before and after, including any unfinished inputs. Currency conversion requires a money amount and a ratio rate. Show a known incompatible input even while another input is unfinished.

## Selection and preview

Highlight the selected part in the formula and mark its corresponding row quietly. Use a distinct focus outline and understated hover. Keep one clear next control for the selected input. Keep the full formula, one-level expansion, and existing conditional and range labels.

Display results in a consistent position at the right edge of the formula and its rows, using the selected preview row. Use clear states such as **Awaiting input**, **Skipped**, and **Unavailable**. Keep type and warning detail accessible from that result. Use inline guidance when it helps choose an input or correct a problem. Keep the existing five-row output preview for checking the whole formula across rows. An unfinished calculation cannot be saved, and its dependent results stay at **Awaiting input**.

## Text and Undo

Place one pencil button beside the formula, with the accessible label **Edit formula text**. In Text, **Done** occupies that location. Put **Discard text changes** in the formula actions menu when there are edits. **Done** and the existing mode shortcut validate and return to guided editing. Invalid text remains editable and focus moves to the error. Discard returns to the entry state and restores a useful selection.

Keep one visible Undo in the same toolbar position. In Text it undoes local text changes, including **Paste formula**, and stays disabled when local history is empty. In guided editing it undoes changes to the column draft. Redo follows the same history. The column name and other fields outside the formula keep their native text editing shortcuts. A changed text session accepted with **Done** creates one draft history entry. Entering and leaving without changes or discarding text adds no entry.

The Inspector's **Apply** validates any open text edit and saves the column directly. If saving fails, the open text session and draft history remain available. The Inspector's **Cancel** discards the whole Inspector draft. Unfinished guided inputs keep their existing handoff to the first unfinished input when Text is requested.
