# Prompt 04. Distinguish JSON editors in the toolbar rail

Give each operator button in the toolbar rail a darker background when its current creation workflow exposes editable JSON parameters. This change affects the rail's presentation. Keep each operator opening its current Inspector and keep its existing creation, input selection, apply, and cancel flows.

## Work

1. Audit the rail catalog in `src/ui/operator-catalog.ts` against `OperatorToolbar`, the routing in `src/ui/main.tsx` and `src/ui/inspector.tsx`, and the JSON field visibility in `src/ui/operator-inspector.tsx`. Classify all rail entries using the authoring surface reached after any existing input-selection step. Include an editor that mixes typed controls with an editable JSON field. Use the rail's new-draft flow as the classification basis when saved data can expose JSON conditionally.
2. Ground classification in the existing editor decision or shared catalog metadata used by it. Avoid a separate styling allowlist that can drift from what the editor actually presents. Numeric source and Constant are starting examples for program JSON, and Select columns is a starting example for table JSON. Calculated column, Generate column, Filter, and Group by keep their standard background when their current flows contain no JSON field.
3. Apply a darker background only to the relevant operator buttons. Retain the existing icon art, group colors, labels, contrast, focus indication, hover and disabled semantics. Provide a short discoverable explanation such as “Uses JSON parameters” for hover and assistive technology while preserving the button's accessible action name. Keep the rail's dimensions, grouping, scrolling, shortcuts, and draft routing.

4. Mark every operator that opens the Program Inspector with a separate leading-edge bar. Use the same creation routes as the rail click handler. Add shows the bar with the standard background. Constant shows both the bar and the darker JSON background. Select columns shows only the darker background. Include the Program Inspector destination in the tooltip and accessible description.

## Acceptance and focused verification

- Record the audited JSON entries and their existing destinations in the stage ledger. Verify that JSON buttons are visibly darker than the standard buttons in the same rail, with legible icons and distinguishable hover, keyboard focus, and disabled states.
- Exercise both program and table JSON examples. Confirm that the current JSON field can still be edited after opening from the rail, and that Apply and Cancel retain their behavior. Exercise typed controls in representative entries, including Calculated column and Filter, plus a program operator with no JSON field in its new-draft flow. Confirm that the same views open and use the standard background. Cover an entry with an input-selection handoff.
- Run the affected rail and Inspector cases in `operator-inspector-0a.spec.ts` and any affected workspace tests. If classification is shared in an existing catalog unit, run its affected tests. Follow the [stage verification instructions](README.md), update the ledger, and update the tracker.
