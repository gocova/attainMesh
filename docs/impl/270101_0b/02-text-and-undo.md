# Prompt 02. Simplify Text and Undo

Implement the [Text and Undo interaction](formula-interaction.md#text-and-undo) after Prompt 01. Keep the existing lazy CodeMirror session and the distinction between editing the formula and saving the column.

## Work

1. Replace **Structured**, **Text**, and **Edit formula text** with one focusable pencil beside the formula. Give it the accessible name **Edit formula text**. During a text edit, put **Done** in that position and show **Discard text changes** in the formula actions menu when the text differs from the entry state. Use existing app icons and controls. Keep `Mod+E` working from the same places.
2. Validate **Done** and `Mod+E` through the same path. Invalid text stays visible and editable with a useful diagnostic and focus. Valid changed text applies once to the Inspector draft and returns to guided editing. Discard restores the entry state. Restore the selected part or a valid nearby selection and return focus to the formula. Preserve reliable text spans even when references repeat.
3. Keep one visible Undo in a stable toolbar position, with its action and enabled state reflecting the current editing surface. In Text it uses the current session's CodeMirror history. In guided editing it uses the Inspector draft history. Route Redo and keyboard shortcuts to the same history as Undo. Neither Undo nor Redo can cross from a text session into earlier guided edits. A changed session accepted with **Done** is one guided Undo step. A discarded or unchanged session adds none.
4. Preserve normal text caret, selection, paste, completion, and lazy-load recovery. Keep the last committed preview during local text edits. Final Inspector Apply validates open text and saves once, or focuses errors and keeps editing. Final Inspector Cancel discards all unsaved column edits. Keep the current block and focus handoff when unfinished guided inputs cannot be represented as valid formula text.

## Acceptance and focused verification

- Verify the pencil and **Done** work by keyboard, pointer, and touch. Verify current-context Undo and Redo, new sessions with empty local history, whole-session Undo after **Done**, and no history entry after discard or unchanged exit.
- Verify invalid exit, correction, dirty discard through the formula menu, final Apply and Cancel in Text, clipboard and completion, repeated reference selection, and incomplete structured input handoff. Verify the lazy chunk stays outside static entry imports and the lazy-load failure leaves guided editing usable.
- Run affected `formula-keyboard-07.spec.ts` and `formula-editor-unified-07.spec.ts` cases and related text, focus, validation, or saved-calculation cases touched by the change. Use the [stage verification instructions](README.md) and record the commands and results in the ledger and tracker.
