# Operator editor addendum

Operators appear as nodes in the shared graph, including Group by and other table transformations. The vertical operator rail creates drafts and the Inspector owns their configuration. Creating a draft selects it and opens the Inspector. The rail, Inspector, spreadsheet, and graph share the canonical project and revision identities.

Incomplete operator drafts must remain explicit and must not publish a materialized result until their required inputs and parameters validate. Editing a completed operator preserves the existing lineage and revision behavior. Generator parameters remain editable in the Inspector. The selected world stays available while navigating nodes.

The toolbar covers all 36 entries in the unified operator registry. Group by and Filter use dedicated forms. The other table revision commands use JSON and show the selected input's column IDs. On Apply, they create a validated table revision under the draft node ID and select it in the path, node editor and grid. Changes to an existing table command branch from its original input.

Program operators use selectors for the program, table, upstream ports and generator asset, with JSON for structured parameters. A Table view node can supply an additional table input. Apply checks the candidate project and runs the selected node for one world before saving.

Unapplied drafts live in the current editor selection. The Inspector keeps the selected world index visible without showing another node's output for the draft. Program table outputs can be consumed within the executable graph. Showing those outputs in the grid is part of the Prompt 02 workflow. See the [independent review](STATUS.md#prompt-01-independent-review).

## Inspector authoring requirement

Use one Inspector editor per operator for both new drafts and saved nodes. Show its input and output context, offer typed controls for supported parameters, and place preview and validation near the controls they describe. The JSON editor inventory above records the original Prompt 01 implementation.

Every editable Inspector draft uses the shared sticky **Cancel | Inspector: Title | Apply** header. The title identifies the active draft, including the active editing scope in Generator settings. Apply validates and commits through the editor's existing path. Cancel discards the active draft through its existing path. Editors with multiple independent drafts preserve their commit boundaries. Informational Inspector views use the same shared header with **Close**. Keep local formula editing actions, preview actions, redraw, and branch creation with the controls they affect. Read-only views and grid-local edits keep their current workflows. Existing entry points continue to open their current editors. [Header alignment prompt](../270101_0b/03-inspector-headers.md) and [node identity / header prompt](../270101_0f-general_improvements/01-node-identity-and-inspector.md)

Eligible revision and program input fields also offer **Pick from graph**. Picking reveals and focuses the node canvas, highlights compatible nodes, disables incompatible or cyclic candidates, updates only that field's local draft, supports Escape cancellation with focus return, and asks for a port when a node exposes several compatible outputs. Apply still commits through the ordinary editor path; the ordinary picker remains available. Committed program and table lineage nodes share persisted project-wide `#N` display numbers and badges. [Prompt 01 evidence](../270101_0f-general_improvements/01-progress.md)

In a saved Join, graph picking offers inputs for updating that Join in place. For **Apply as branch**, the ordinary picker also offers revisions that depend on the current Join. Choosing the current input again preserves its match rules and selected columns. [Prompt 01 independent review](../270101_0f-general_improvements/01-progress.md#independent-review)

In Generator settings, project variable bindings have their own section and header. The preview source selects either Asset defaults or the named source override. Each draft keeps its own fields, feedback, and Apply and Cancel actions. On a stacked layout, the Inspector scrolls within the same height limit as the other operator editors. Generate column focuses and describes an invalid output name at the field.

The spreadsheet filter icon opens the Filter editor in the Inspector with the column preselected. Open or highlight the Inspector and move keyboard focus to the editor. Make the handoff clear with a visible heading and a cue that works with reduced motion. Show the input, configure the column, comparison, and value, and preview the matching row count before Apply. Selecting a saved Filter node opens the same editor with its original input and saved predicate. The column ellipsis is for column management actions. When those actions require node parameters, open the applicable Inspector editor.

## Toolbar input defaults

The toolbar captures the current graph selection before it selects the new draft. A program operator prefills a binding when the selected node has exactly one compatible output-to-input match. For example, a selected Table view can fill the single table input of Numeric source. Multiply has two numeric inputs, so the Inspector lets the user choose which one receives the selected numeric output. An entity-level operator also checks that a selected numeric output has an entity axis before prefilling it.

The Inspector lets the user replace a prefilled port, choose among compatible ports in the program, and fill remaining inputs. Apply validates the complete bindings, units, and grain. A table transformation prefills the selected materialized revision when eligible and offers an **Input revision** selector. That selection sets the parent of the resulting table revision.

An explicit revision binding on a program operator pins that revision for later runs and replay. A table binding without an explicit revision uses the run's selected revision for the active table and the current head for another table.

## Left rail and shared SVG icons

The operator rail sits to the left of the main Table and Graph workspace. It stays available when the graph pane is minimized and sticks near the top as the workspace scrolls. The rail scrolls independently when the viewport is too short to display all 42 operators.

The rail follows the supplied SVG sheet's order and colors. Its groups are **Sources and output**, **Math**, **Logic**, **Allocation and lookup**, and **Rows and columns**. The app bundles the SVG artwork as a local sprite with one symbol per operator ID. The operator catalog supplies the group, label, and color. [SVG sprite](../../../src/ui/operator-icons.svg) · [Operator catalog](../../../src/ui/operator-catalog.ts)

The same symbols appear on draft and saved graph nodes, in breadcrumbs and Inspector headings, and on corresponding spreadsheet controls. The Filter funnel, for example, uses the same symbol in the rail, on a Filter node, and in the column header. Quick and the project tree also reuse the matching table and generator icons. Icons are decorative where the control or surrounding text already provides an accessible name.

A rail button gets a darker background when its current creation flow exposes editable JSON parameters, including editors that also have typed controls. Classify the button by the editor reached after any required input selection. Preserve its icon, accessible name, enabled state, and route. The tooltip and accessible description explain **Uses JSON parameters**. Keep the keyboard outline legible against both button backgrounds. Older saved program nodes still expose their applicable default or saved parameters in the program Inspector.

A short bar on the leading edge of a rail button identifies an operator that opens the Program Inspector. The tooltip and accessible description name that destination. The bar and the JSON background can appear together. In the Program Inspector, **Program kind** appears when the user chooses **New program**. [JSON rail prompt](../270101_0b/04-json-operator-rail.md)

## Verification

Browser coverage checks all five groups, SVG rendering, rail access with the graph minimized, unique and ambiguous input matches, and overriding a materialized revision in the Inspector. The model regression checks that a pinned revision replays through shared lineage. Typecheck, production build, 65 unit tests, and 37 Chrome tests passed. The six affected Chrome tests passed again after the final binding checks.
