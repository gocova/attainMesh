# Operator editor addendum

Operators are represented as nodes in the shared node editor, including GROUP BY and other table transformations. The Inspector owns their configuration. The node editor provides an icon toolbar for creating each supported operator. Creating an operator selects it immediately, opens the Inspector, and makes its configuration available. The toolbar, Inspector, table view and graph share the canonical project and revision identities.

Incomplete operator drafts must remain explicit and must not publish a materialized result until their required inputs and parameters validate. Editing a completed operator preserves the existing lineage and revision behavior. Generator parameters remain editable in the Inspector. The selected world stays available while navigating nodes.

The toolbar derives its 36 entries from the unified operator registry. Group by uses a dedicated form. The other table revision commands use JSON and show the selected input's column IDs. On Apply, they create a validated table revision under the draft node ID and select it in the path, node editor and grid. Changes to an existing table command branch from its original input.

Program operators use selectors for the program, table, upstream ports and generator asset, with JSON for structured parameters. A Table view node can supply an additional table input. Apply checks the candidate project and runs the selected node for one world before saving. The bindings use the run's selected revision for the active table and capture the current head for each additional table.

Unapplied drafts live in the current editor selection. The Inspector keeps the selected world index visible without showing another node's output for the draft. Program table outputs can be consumed within the executable graph. Showing those outputs in the grid is part of the Prompt 02 workflow. See the [independent review](STATUS.md#prompt-01-independent-review).

## Inspector authoring requirement

Use one Inspector editor per operator for both new drafts and saved nodes. Show its input and output context, offer typed controls for supported parameters, and put the preview, validation, and Apply or Cancel next to those controls. The JSON editors described above record the Prompt 01 implementation. Prompt 02 covers the transition to typed authoring for the commercial workflow.

The spreadsheet filter icon opens the Filter editor in the Inspector with the column preselected. Open or highlight the Inspector and move keyboard focus to the editor. Make the handoff clear with a visible heading and a cue that works with reduced motion. Show the input, configure the column, comparison, and value, and preview the matching row count before Apply. Selecting a saved Filter node opens the same editor with its original input and saved predicate. The column ellipsis is for column management actions. When those actions require node parameters, open the applicable Inspector editor.

## Proposal for toolbar input defaults

When creating a toolbar operator, capture the selected node or table revision before selecting the draft. If its output identifies one compatible input, prefill that binding and show it in the Inspector as an editable default. A table transformation would use the selected materialized revision. A program operator would use an explicit output port with compatible type and grain.

Leave ambiguous inputs for the user to resolve in the Inspector. Source operators have no upstream input. For an operator with several inputs, ask the user to fill any other required bindings. Validate the final bindings on Apply. Review the matching rules for operators with several compatible inputs or outputs before adopting this default.
