# Prompt 03 · Add just-in-time guidance and accessibility

Add learnability to the compact token canvas and lazy Text mode without giving up the expert workflow. Guidance is shown next to the focused token or on demand. It must not add permanent rows, rewrite formulas as prose, or turn editing into a wizard.

Start from the completed [Prompt 01](01-compact-token-canvas.md) and [Prompt 02](02-keyboard-editing-and-text-mode.md) implementations. Reuse the formula operations metadata, compatible-column/global filters, type inference, and diagnostics already used by [`calculated-column-inspector.tsx`](../../../src/ui/calculated-column-inspector.tsx).

## Focused-token guidance

- When a token is focused or empty, show the smallest useful context in place: what kind of value is allowed, the inferred type or currency, and the current preview value where available. For example: `Pick a money (USD) column or enter a number`.
- Completion lists include only compatible columns, globals, or operations for the focused slot. If an existing reference is incompatible, keep it visible and explain why rather than silently replacing it.
- The operator chooser is a searchable teaching menu. Each option shows its symbol or keyword, plain-language name, and a short example. Incompatible operations may be listed as disabled with the reason (for example, `requires a Boolean result`), but the menu must not offer them as selectable.
- Keep diagnostics attached to the exact token or row they belong to. Format errors as plain-language messages with the offending reference/value and a concrete correction when known, in addition to any character-span information required for accessibility. Do not move the formula or hide the affected row while showing an error.
- Add a single on-demand keyboard and formula help affordance, labelled clearly and reachable by keyboard (for example a `?` button with an accessible name). It may show the key map, bracket/reference syntax, operator examples, and current-row debugging explanation. It must be dismissible and must not replace the empty/token guidance permanently.
- Do not add a permanent “Beginner / Expert” mode, tutorial modal, inline example block, or sentence-style formula rewriting. Help appears on focus, on empty slots, after an error, or when requested.

## Accessibility and layout

- Keep every control reachable and operable with the keyboard in a logical order. Preserve visible focus indication on tokens, popovers, value chevrons, mode toggle, help, menu, Cancel, and Apply.
- Give tokens, composite groups, value tags, expansion chevrons, and focused editors accessible names that expose position and meaning without showing `Left`/`Right`/`Operand` text in the visual interface.
- Announce diagnostics, clipboard messages, and loading/error state changes through appropriate status/alert roles without stealing focus. Restore focus to the originating token after closing a picker, applying an edit, or toggling expansion.
- Keep the formula readable at the Inspector’s narrow width with long column labels, wrapped formulas, and deep nesting. The right-hand value rail must remain aligned with its row and must not obscure editable tokens.
- Preserve existing preview states: null, awaiting input, loading, skipped, warnings, and errors. Preserve the active-draw behavior for world-varying columns.

## Acceptance

- Create a formula as a first-time user would: focus an empty operand, see the type-aware placeholder, open the operator chooser, see plain-language operation names and examples, choose a compatible column, and correct a currency/type mismatch using the diagnostic.
- Verify an incompatible column/global is not selectable, and an existing incompatible reference remains visible with an explanatory error.
- Open and close the help affordance with the keyboard, verify all shortcuts are listed, and verify focus returns to the formula.
- Check keyboard-only operation through a nested `If / else` or `Range switch`, including focus after expanding a chevron, changing the preview row, copying, pasting, and final Apply.
- Check narrow Inspector width, long labels, and a deeply nested formula for horizontal overflow, clipped tokens, clipped value tags, and unreachable controls.
- Run `yarn typecheck`, `yarn test`, `yarn build`, `yarn measure:bundle`, and the affected Playwright suites. Record exact commands, counts, bundle sizes, and any remaining unverified paths in the stage handoff.
