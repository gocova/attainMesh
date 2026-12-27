# Set 05 · Prompt 01 · Edit and navigate table views in one workspace

## Objective

Open a table view in a stacked workspace with the breadcrumb at the top, the node editor canvas in the upper pane, and the selected node's materialized table in the lower spreadsheet pane. Give the spreadsheet the larger share of the editor height on entry.

## Prerequisites and reuse

Set 04 accepted. Reuse the table editor, graph commands, shared draft, and revision-aware materialization from [Set 04 Prompt 02](../261227_04/02-logical-graph.md). Establish the workspace and shared selection with the existing editor in this increment. [Prompt 02](02-spreadsheet-table-editor.md) replaces that lower-pane editor with the RevoGrid adapter.

## Scope

- Use the vertical pane arrangement in the [workbench reference](../../../generated_images/exec-e6a2c9df-7680-4ee3-af45-e78c8fa90d82.png). Keep the breadcrumb above both panes and the node canvas above the spreadsheet. Open both panes expanded and give the lower pane more height than the upper pane. Use the reference's lower pane for the selected node's materialized data rows and columns. [Prompt 02](02-spreadsheet-table-editor.md) adds spreadsheet interactions to this pane.
- Route the existing Table and Graph entry points for table authoring through the same workspace. Opening a table selects its current revision or restores the last valid selection for that table. Preserve CSV import and mapping, Quick's project flow, and existing program inspection. Draw the supported table lineage as selectable nodes and dependency connections in the upper canvas. Preserve sibling branches for navigation.
- Let users minimize, maximize, and restore either editor. A minimized editor keeps a visible header and restore control. Maximizing one editor minimizes the other. Minimizing the only expanded editor expands its counterpart so at least one editor body is always visible. Keep the breadcrumb visible in every layout state.
- Show the active node path in the breadcrumb, from the source through each transformation to the current path tip. Mark the selected node in both the breadcrumb and the node editor. Selecting an earlier segment keeps the later segments available. Selecting a node on another path updates the breadcrumb to that path. When a node has multiple inputs, use the current lineage context to show the active path. Keep its other dependencies available in the node editor.
- Selecting a table-producing node in the node editor or clicking a breadcrumb segment shows that node's materialized view, including its rows and columns, in the table editor. If the table editor is minimized, expand it so the selected output is visible. Update all three surfaces from the same selection.
- When the user commits a data change in the table editor, use the shared command to append a transformation node to the selected view revision. Show the node in the node editor, extend the breadcrumb to the new path tip, select the new node, and show its materialized output. When editing an earlier revision, follow the new branch and keep the old branch available in the node editor.

## Technical contracts

Use stable node and revision IDs to connect breadcrumb segments and graph nodes to materialized outputs. Track the active path tip separately from the selected revision so browsing an ancestor keeps its descendants in the breadcrumb. Derive the path from DAG lineage. Feed the lower pane the selected revision's schema and data. When a selected program node has no materialized table output available, show that state explicitly and disable table edits for that selection. Selection and panel controls change presentation state only. Each successful data-changing command creates one node and one immutable output revision. Rejected edits and presentation changes such as sorting create neither.

## Acceptance

Browser-test the following with an imported table and a transformation that produces distinguishable outputs at each step.

1. Open the table view at a desktop viewport. Verify that the breadcrumb and both editor bodies are visible together. Check their rendered bounds to confirm that the breadcrumb is above the node canvas, the canvas is above the spreadsheet, and the lower editor pane is taller than the upper pane. Verify that the spreadsheet displays the selected node's materialized column headers and data values.
2. Commit a range edit and then a basic transform. Verify that each command adds exactly one connected node and one breadcrumb segment, selects the new node, and displays the expected materialized rows and columns. Verify that a rejected edit and a presentation-only sort leave the path and revision unchanged.
3. Click an earlier graph node and then a different breadcrumb segment. Verify the selected state in both navigation surfaces and the exact rows and columns from each selected revision. Verify that the later breadcrumb segments remain available and that selecting an earlier step alone adds no node or revision. Switch between the Table and Graph entry points and verify that both show the same selected revision. If a program node without a table output is selectable, verify that its state is explicit and the previous grid cannot be edited under that selection.
4. Apply an edit from an earlier revision. Verify that the breadcrumb follows the new branch and that the original branch is still selectable in the node editor with its original output.
5. Minimize, maximize, and restore each editor. Verify that the breadcrumb and both editor headers remain visible and at least one editor body is visible after every action, including an attempt to minimize the only expanded editor. With the node editor maximized, select a node and verify that the lower spreadsheet pane opens and shows its output. Restore the default layout and verify that both editor bodies and the current selection are visible, with the node canvas above the taller spreadsheet pane.

## Completion report

Record the change, commands, browser results, and remaining gate items in the stage STATUS.md.
