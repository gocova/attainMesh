# Prompt 01 · Show the active draw in the table

Make one active draw visible during ordinary table authoring. Use the existing generator authoring and table execution paths. Preserve the multi-world engine, world counts, deterministic addressing, and completed and captured run replay.

Start at [`generated-column-inspector.tsx`](../../../src/ui/generated-column-inspector.tsx), [`table-workspace.tsx`](../../../src/ui/table-workspace.tsx), and the [table preview service](../../../src/application/table-preview.ts). Review the [current world preview](../../../src/ui/table-world-preview.tsx) for execution and replay behavior.

## Behavior

- On successful **Apply** of a new Generate column definition, show the first draw in the regular table for the saved output revision. A valid update to a generator definition refreshes its displayed result against the saved definition. Cancel, failed validation, and edits to an uncommitted definition leave the displayed draw alone. Opening a previously saved generated table with no active draw initializes one in place.
- Add **Generate new draw** to the committed generator's Inspector. It redraws the selected generator using its saved definition, refreshes dependent results, and preserves draws for independent generators. If a downstream generator consumes a changed value, recompute it with its existing random inputs. A redraw changes the authoring sample and leaves the authored recipe and graph revision intact.
- Render generated values in the regular table alongside the existing columns. Keep generated and calculated cells read-only and preserve existing editability for other cells. Preserve row identity, selection, paging, and authored column order when values arrive or refresh. Ordinary authoring should open directly in the regular table with its active draw. Keep completed-run inspection and captured replay reachable through the run workflow.
- Keep draw selection stable while navigating, paging, editing a formula, or reopening an Inspector. Share the active draw context across table targets that reference the same generator and expose it to the formula preview. Use stable generator and row identities and the existing deterministic sampler. A single authoring draw must leave normal multi-world requests and captured snapshots independent of authoring redraws.
- Associate asynchronous requests and results with the relevant project, revision, target, and draw selection. On failure, show the reason and allow retry. Keep an existing successful result when it still belongs to the displayed context. Superseded responses must never display values from a different context.

## Acceptance

- Create a generator through each existing authoring entry point. Verify the values appear after Apply without entering a separate table mode. Repeat for an existing generator edit, a cancelled draft, and a failed Apply.
- Use an input with two independent generators and one dependent result. Verify a scoped redraw against deterministic expected values, including unchanged independent draws and refreshed dependents. Verify that paging, reopening, and ordinary input edits use the intended draw and preserve editable cells.
- Verify empty tables, history navigation, failed requests, and rapid redraw or selection changes. Run affected generator and table-preview browser tests and the simulation tests. Verify completed and captured runs still replay their original worlds after a draft redraw.
