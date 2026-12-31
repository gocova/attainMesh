# Draw and formula improvements

Show one active draw in the regular table during authoring. Generate it when the user applies a generator definition and allow the user to redraw that generator from its Inspector. Keep the multi-world simulation and captured-run paths available for simulation and replay.

Bring compact formula display, direct text entry and guided controls together in a collapsible canvas in the Calculated column Inspector. Support generated columns, whole-formula and partial copy and paste, and value tags for the selected expression on one chosen row.

Start from the existing [operator lifecycle](../OPERATOR-LIFECYCLE-261227.md), [formula contract](../261230_12/formula-contract.md), [Generate column authoring](../261227_0E-draw_node_improvement/02-generate-column.md), and [formula-aware table preview](../261230_16-memory_perf/03-formula-aware-preview.md). The prompts below extend those contracts for world-varying formula inputs and the new authoring surfaces.

| Prompt | Deliverable | Verification gate |
| --- | --- | --- |
| [01. Show the active draw in the table](01-active-draw.md) | First draw on generator Apply, scoped redraw from its Inspector, and the result in the regular table | Apply and redraw through both generator entry points, with independent draws and captured runs preserved |
| [02. Support generated formula inputs and typed arithmetic](02-formula-inputs-and-arithmetic.md) | World-varying formula operands and shared operation-specific numeric compatibility | Exact single- and multi-world results, consistent currency checks, and legacy replay |
| [03. Build the collapsible formula canvas](03-formula-canvas.md) | One structured editor with progressive expansion, keyboard editing, and copy and paste | Create, edit, paste, apply, and reopen nested formulas through normal Inspector entry points |
| [04. Preview the selected expression](04-expression-preview.md) | A `Row n` picker and expandable value tags for the chosen part using the table's active draw | The table and Inspector agree for different rows, local edits, and redraws |

Work through the prompts in order. Run `yarn typecheck` and the affected suites at each gate. At the final gate, run `yarn typecheck`, `yarn test`, `yarn build`, and the affected Playwright suites. Record what ran and any verification still outstanding.

## Stage status

- **Prompt 01 — Implemented and independently reviewed.** The regular table shows a deterministic draw after Generator Apply. The committed Inspector can redraw a generator, and the checked table lineage carries those values through joins and concats. [Prompt 01 review and verification](01-progress.md)
- **Prompt 02 — Implemented and independently reviewed.** Calculated columns use the selected revision’s active draw in the Inspector and the requested worlds in simulation and replay. The review verified nullable projections, ordinary edits, and the existing invariant preview path. Fixture A retained its peak backing reduction and the 100× elapsed gate remains open. [Prompt 02 review and evidence](02-progress.md)
- **Prompt 03 — Implemented and independently reviewed.** The Calculated column Inspector now uses one collapsible formula canvas with tokenized compact display, independent slot Apply/folding, keyboard editing, and full/selected-part copy and paste with checked validation. Fixture A retained its peak backing reduction and the 100× elapsed gate remains open. [Prompt 03 progress and evidence](03-progress.md)
- **Prompt 04 — Implemented and independently reviewed.** The canvas previews the selected row from the active draw and shows values, lazy skips, warnings and diagnostics beside the relevant expressions. The A-primary fixture retained its peak backing reduction and the 100× elapsed gate remains open. [Prompt 04 progress and evidence](04-progress.md)
