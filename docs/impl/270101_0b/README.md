# Formula authoring and Inspector consistency

Start from the [unified formula editor](../270101_07-formula_editor_improvements/README.md) and [v0.5 common prompt](../COMMON-PROMPT-261227.md). The [formula interaction specification](formula-interaction.md) and [shared Inspector specification](../261227_0A/OPERATOR-EDITOR-ADDENDUM.md#inspector-authoring-requirement) define this follow-up.

| Prompt | Deliverable | Verification gate |
| --- | --- | --- |
| [01. Reuse formula pickers and clarify guided editing](01-shared-formula-pickers.md) | Shared input and operation pickers, inside-out and outside-in construction, clearer selection and previews | Both paths produce the same formula and results. Existing values survive as the first input. |
| [02. Simplify Text and Undo](02-text-and-undo.md) | One text entry control, a compact exit, and one visible Undo | Local text history, draft history, validation, and final Apply stay distinct. CodeMirror remains lazy. |
| [03. Align editable Inspector headers](03-inspector-headers.md) | Shared sticky **Cancel \| Title \| Apply** for every editable Inspector draft | New and saved workflows apply and cancel through their current editors and persistence paths. |
| [04. Distinguish JSON editors in the toolbar rail](04-json-operator-rail.md) | A darker button background for operators whose rail entry uses JSON parameter editing | JSON and typed examples open their current views. Every rail item is classified against its actual creation path. |

Run one prompt at a time in order. Use Yarn and run only affected tests, selecting files and cases based on the final diff. Run `yarn typecheck` and build before Chromium verification when application code changes. Keep test instrumentation in tests. Preserve the existing calculation, preview, revision, and operator routing contracts.

Record each executed prompt, exact commands and results, deviations, and any remaining checks in this set's `STATUS.md`. Update the [implementation tracker](../../implementation-tracker.md) after each prompt with its direct source link and observed results. For a documentation-only change, verify the changed links and run `git diff --check`.

**Status** — Prompt 01 is committed in `f113584`, Prompt 02 in `fc7cfce`, and Prompt 03 is implemented and independently reviewed in the working tree. Prompt 04 is pending. [Stage ledger](STATUS.md)
