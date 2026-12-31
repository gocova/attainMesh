# Computed column

Extend the existing Calculated column operator with three Inspector modes, structured editing, and typed formula text. One step reads one table revision and appends one named, read-only column. Keep the authored command kind `calculate-column` and runtime ID `table.calculate-column` so existing projects and captured executions continue to load.

- **Expression** builds unary and binary operations. Its operands can be fixed values, columns, globals, or nested expressions.
- **If / else** accepts a Boolean column or a Boolean expression as its condition. An expression can combine comparisons, Boolean operators, and nested conditionals. The two results use the same input controls as Expression.
- **Range switch** compares one input against strictly increasing inclusive cutoffs. Cutoffs accept fixed values and globals. Each result and Otherwise can use fixed values, columns, globals, or nested expressions.

The [formula contract](formula-contract.md) defines the saved representation, types, syntax, and evaluation. Implement the following prompts in order.

| Prompt | Deliverable | Verification gate |
| --- | --- | --- |
| [1. Typed formula engine](01-typed-formula-engine.md) | Parse, bind, format, check, and evaluate the same expression tree from both editors | Node tests for parsing, types, dependencies, lazy evaluation, and malformed input |
| [2. Operator, revisions, and replay](02-operator-and-replay.md) | Integrate the engine through the existing table operator, authoring path, globals, and captured execution | Operator conformance, revision and global-edit tests, and exact replay parity |
| [3. Inspector editing](03-inspector.md) | Add the three guided layouts, formula bar, preview, and existing entry points | Browser journeys through create, type, edit, reopen, and invalid drafts |

Initial scope covers row-local formulas on ordinary table columns. Tables may contain unrelated generated columns and should preserve them. Inputs that vary by simulation world require a later capability. Use existing table value types, currency and percentage conventions, table preview, and project variables. Preserve saved legacy recipes and history without a bulk migration.

At each gate run type checking and the relevant test suites. Before considering the feature complete, run the full Node suite, the affected browser journeys, and a production build. Record any outstanding verification separately from implementation status.

Prompts 01 and 02 passed independent review. Prompt 03 adds one Calculated column Inspector with guided and typed authoring, a five-row preview, and the existing workspace revision handoffs. The [Prompt 03 review](03-progress.md) records corrections, affected tests, and the isolated preview benchmark. On the 100,000-row fixture the preview was 238× faster and process peak RSS was 1.92× lower. The 100× end-to-end speed and peak-memory targets remain open.
