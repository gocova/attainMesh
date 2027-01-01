# Prompt 02 · Add keyboard-first editing and lazy text mode

Make the compact token canvas from [Prompt 01](01-compact-token-canvas.md) fast to use without a mouse, and add a global Text mode backed by a lazily loaded CodeMirror editor for users who want to type or paste a complete formula. Preserve the structured editor as the default and keep CodeMirror out of the cold bundle.

Start at [`calculated-column-inspector.tsx`](../../../src/ui/calculated-column-inspector.tsx), [`formula-text.tsx`](../../../src/ui/formula-text.tsx), [`style.css`](../../../src/ui/style.css), [`vite.config.ts`](../../../vite.config.ts), and [`package.json`](../../../package.json). Review the existing `FormulaTextField` completion behavior and the formula parser, formatter, and preparation APIs in `src/core/formula.ts`.

## Structured keyboard editing

- Support keyboard-only navigation across the token canvas: arrow keys move between visible operands/tokens, `Tab`/`Shift+Tab` follow a predictable focus order, `Enter` edits the selected token, and `Escape` closes the token editor or returns focus to the formula line.
- While a token is selected, typing `[` opens compatible column completion, `{` opens compatible global completion, a valid number replaces a numeric literal, and an operator symbol/keyword wraps the selected operand in that operation. Typing in a picker filters or selects according to the existing completion behavior.
- Removing an operator or clearing a composite child unwraps or removes only that part while preserving the compatible sibling operand where possible. Invalid drafts remain visible with an inline diagnostic and are never silently discarded.
- Add draft-level undo and redo for the current Inspector edit session. Undo and redo must cover guided token edits, text edits, wrapping/unwrapping, and clipboard replacements. Preserve drafts when switching between structured mode and Text mode.
- Preserve copy/paste behavior: copying with a token focused copies that token’s canonical formula text; copying with no token focused copies the whole formula. Pasting replaces the selected token when one is focused, otherwise the whole formula. Keep platform clipboard behavior normal inside real text inputs. Keep accessible, clearly labelled clipboard actions in the overflow/context menu.
- Keep a visible but compact keyboard hint line near the formula. It must not add permanent form rows or hide the formula. Show the active token’s context, not a full tutorial, while editing.

## Text mode

- Add one canvas-level mode control: `Structured` and `Text`. Provide the keyboard shortcut `Mod+E` (`⌘E` on macOS, `Ctrl+E` elsewhere) to toggle. Do not add per-slot “Edit as text” buttons.
- Remove the always-visible `Formula` textarea beneath the compact formula display. Show exactly one formula editing surface at a time. Structured mode shows the compact token canvas and its focused token editor when active. Text mode replaces that surface with the full-formula CodeMirror editor.
- Load CodeMirror dynamically only when the user first activates Text mode. Use modular CodeMirror packages (`@codemirror/state`, `@codemirror/view`, `@codemirror/commands`, `@codemirror/autocomplete`, `@codemirror/lint`, and `@codemirror/language` if needed); do not import the `codemirror` meta package or its `basicSetup`. Pin exact dependency versions consistently with `package.json` and update `yarn.lock`.
- The Text mode editor must use the existing formula grammar and formatter, syntax highlighting for columns, globals, literals, operations, and groups, and completion for `[` column references and `{` globals. Diagnostics must come from the existing parse, bind, and prepare pipeline and appear with accurate source spans where available.
- Editing text must update the same draft and tree used by the structured view when valid. Invalid text stays in the editor with a located error; switching back to Structured mode must not lose the last valid formula or the invalid text. Cancel leaves saved history untouched and final **Apply** still validates through the existing formula preparation path.
- If the CodeMirror chunk fails to load, remain in Structured mode, show the failure near the mode control, and keep the draft editable. Do not break the canvas or silently discard the draft.
- Keep the existing preview row, root and child value tags, warnings, clipboard actions, and final Apply behavior available from the canvas. Text mode may show the root value and diagnostics in a compact status area, but the structured view remains the row-by-row evaluation trace.
- The cold JavaScript gzip size must not increase because of CodeMirror. Verify that CodeMirror is emitted in a lazy chunk loaded only on first Text mode activation. Record the exact before/after output from `yarn measure:bundle` in the stage handoff.

## Acceptance

- Author and edit a nested formula using only the keyboard: navigate tokens, choose a column with `[`, choose a global with `{`, enter a literal, wrap a leaf with an operator, unwrap it, undo, redo, copy, paste into a selected token, and save with final Apply.
- Verify that invalid token edits remain visible with a located diagnostic and that valid edits update the preset row, root value, child value tags, type, and preview.
- Verify Structured mode opens by default with the compact token canvas and no always-visible `Formula` textarea. Open Text mode and verify the token canvas is replaced by a single full-formula editor and CodeMirror is loaded on demand. Edit the formula as text, paste a nested formula, then switch back and verify the text editor is hidden and the structured tree, explicit parentheses, one-level expansion, and value tags match the saved expression.
- Verify invalid text in Text mode is preserved with an error, does not overwrite the last valid formula, and can be corrected or cancelled. Verify a failed dynamic import fallback.
- Verify `Mod+E`, the accessible mode control, and focus movement work without a mouse.
- Run `yarn typecheck`, the affected unit tests, the affected Chromium suites, and `yarn measure:bundle`. Confirm the pre-change cold JS gzip total is unchanged and record the lazy Text mode chunk size.
