# Formula editor UI

Refine the Calculated column Inspector’s formula editor into a compact, keyboard-first token canvas. Keep the typed formula engine, structured editing, and the one-level evaluation trace. Remove the repeated per-slot form chrome that makes the canvas crowded, and make expert editing fluid while keeping guidance available at the moment it is needed.

Start from the existing [collapsible formula canvas](../261231_03-draw_and_formula_improvements/03-formula-canvas.md), [expression preview](../261231_03-draw_and_formula_improvements/04-expression-preview.md), and [formula contract](../261230_12/formula-contract.md). The main files are [`calculated-column-inspector.tsx`](../../../src/ui/calculated-column-inspector.tsx), [`formula-canvas.tsx`](../../../src/ui/formula-canvas.tsx), [`formula-text.tsx`](../../../src/ui/formula-text.tsx), and [`style.css`](../../../src/ui/style.css).

| Prompt | Deliverable | Verification gate |
| --- | --- | --- |
| [01. Build the compact token canvas](01-compact-token-canvas.md) | One symbolic formula line per level, a single focused editing placeholder, explicit grouping, and the preserved one-level value trace | Browser journeys for nested expansion, grouping, value tags, row preview, and removal of per-slot form controls |
| [02. Add keyboard-first editing and lazy text mode](02-keyboard-editing-and-text-mode.md) | Direct token typing, operator wrapping, undo/redo, clipboard shortcuts, and a lazily loaded CodeMirror Text mode | Keyboard-only authoring and diagnostics, text-mode round trips, and unchanged cold JS bundle |
| [03. Add just-in-time guidance and accessibility](03-inline-guidance-and-accessibility.md) | Type-aware placeholders, a teaching operator menu, plain-language diagnostics, on-demand help, and accessible focus behavior | Focused-token help, type/currency guidance, help overlay, narrow-layout and keyboard accessibility checks |

Work through the prompts in order. Run `yarn typecheck` and the affected suites at each gate. At the final gate, run `yarn typecheck`, `yarn test`, `yarn build`, `yarn measure:bundle`, and the affected Playwright suites. Record what ran and any verification still outstanding.

## Design contract

These decisions are fixed for this set:

- **The structured view is the default.** It is not a beginner mode and not a wizard.
- **Notation stays symbolic and compact.** The default does not rewrite `[Revenue] + [Cost]` into a sentence such as “Add Revenue and Cost.”
- **Grouping is explicit and safe.** Composite operands keep visible parentheses. `[Revenue] + [Cost] ÷ [Units]` means Revenue plus the quotient; the sum-then-divide formula is `([Revenue] + [Cost]) ÷ [Units]`.
- **An open binary expression uses vertical rows:** left operand, operator, right operand. This is an evaluation trace, not form sprawl.
- **Expansion is one level per chevron action.** Opening the root does not also open a composite child.
- **Every visible expression row keeps its value tag at the right edge.** Composite tags keep their chevron. The row picker stays at the top of the canvas.
- **Only one token is editable at a time.** There are no per-slot **Apply** rows, permanent **Add operation** buttons, or visible `Left` / `Right` / `Operand` / `Expression` labels. Accessible names may still use positional descriptions.
- **Expert flow comes first.** Novice guidance is ambient and contextual: focused-token placeholders, compatible suggestions, plain-language diagnostics, and on-demand help. It does not add permanent rows or slow down keyboard editing.
- **CodeMirror is an optional lazy Text mode**, not the default editor and not part of the cold bundle.

The intended trace shape is:

```text
Formula                                                = 12 ratio ▾

([Revenue] + [Cost])                                 120 ratio ▾
÷
[Units]                                                10 ratio
```

Opening the composite operand reveals exactly its immediate children:

```text
([Revenue] + [Cost])                                 120 ratio ▾
  [Revenue]                                           100 ratio
  +
  [Cost]                                               20 ratio
÷
[Units]                                                10 ratio
```

## Stage status

- **Prompt 01 — Implemented and independently reviewed.** See [verification commands and performance evidence](01-progress.md).
- **Prompt 02 — Implemented and independently reviewed.** Shared draft undo/redo and invalid Text recovery passed review. Cold JavaScript is 129,200 B gzip, one byte below baseline. Fixture A retains its 147.0× peak charged-backing reduction, and the 100× elapsed gate remains open. [Prompt 02 verification and performance evidence](02-progress.md)
- **Prompt 03 — Implemented and independently reviewed (uncommitted).** Added focused type-aware guidance, a searchable teaching operator chooser with disabled incompatibility reasons, enriched per-token diagnostics with corrections and spans, keyboard-accessible help with focus restoration, and narrow/deep layout coverage. Keyboard-only preview-row selection remains unverified. Cold JavaScript remains 129,200 B gzip; CodeMirror stays in the lazy 104,494 B gzip chunk. [Prompt 03 verification, browser/replay and bundle evidence](03-progress.md)

Generator parameter editing remains in the Inspector through `GeneratorEditor` and `GenerateColumnInspector`; it is not moved into the formula canvas.
