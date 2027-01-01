# Prompt 04 · Resize the Inspector

Add a visible desktop divider on the Inspector’s left edge. Dragging it horizontally changes the Inspector’s width and gives or takes space from the main workspace. Match the interaction and visual treatment of the [existing node/table divider](../../../src/ui/table-workspace.tsx), adapted to the desktop [workspace grid](../../../src/ui/style.css) and [Inspector shell](../../../src/ui/main.tsx).

- Use pointer capture while dragging and handle interruption or release through the existing pointer lifecycle. Make the divider keyboard focusable with Left and Right arrows and a visible focus indicator. Expose a named vertical ARIA separator with the current, minimum, and maximum size. Keep the direction consistent with moving the divider and use a horizontal resize cursor.
- Set responsive bounds that keep both the Inspector and the main workspace usable. Preserve the chosen width when switching Inspector content and when collapsing and reopening it in the same workspace session. Disable the native corner resize for the Inspector once the divider is active. Keep the narrow stacked layout usable without a desktop width handle, and keep the node/table height divider independent.
- Apply resizing through the workspace layout so Structured and Text controls reflow and the table grid and node editor retain access to their controls and scroll areas. Preserve the active formula draft, focused input when feasible, and current workspace selection during resize.

## Acceptance

- Drag in both directions, exercise keyboard resizing and both bounds, and confirm that the main workspace changes width with the Inspector. Collapse and reopen, switch Inspector contents, and check a narrow viewport. Verify that the original node/table divider still changes the two editors’ heights independently.
- Resize during a Structured and a Text formula edit, then apply the draft. Check the separator’s accessibility and ensure it leaves the tab order when collapsed or unavailable. Extend the [workspace shell browser tests](../../../tests/browser/workspace-shell-06.spec.ts) and run the affected formula editor suite.
