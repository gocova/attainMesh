# Set 0E · Prompt 03 · Inspect table output for a selected world

## Objective

Show a bounded, read-only table preview of one world in the spreadsheet editor using the simulation execution path.

## Prerequisites and reuse

[Prompt 02](02-generate-column.md) supplies a table output with world-varying columns. Reuse the [simulation worker, run manifest, and replay](../261227_07/02-worker-and-replay.md), revision selection, and spreadsheet editor.

## Scope

| Context | Spreadsheet behavior |
|---|---|
| Applied draft before a run | Show a read-only **Preview world** for the selected revision. Evaluate one world using the current draft and the seed and world-addressing rules of a run. |
| Completed run | Offer a world picker and show the selected table output, labeled with its world and visible row range, for example `World 37 of 10,000 · Rows 1–100 of 200`. Keep the selected world as the user moves across covered graph nodes and table revisions in that run. |
| Execution-relevant edit | Invalidate the active run preview and evaluate a draft preview against the edited revision. Replay of the captured snapshot continues to use the original graph, input data, and project variables. |

## Technical contracts

Extend table replay from a row count to a bounded page containing visible schema, stable row identities, total row count, and values for the requested world. Use the selected node and required upstream dependencies as the replay target. Evaluate the same registry and kernels used for batch execution. Label world numbers for users while mapping them consistently to the worker's stable world identities.

Keep the preview row and payload limits separate from the simulation's row and world counts. Enforce the batch memory budget for world-varying table buffers and retain only bounded preview data. Send page, node, revision, and world context with preview requests. Supersede earlier requests when that selection changes and discard late replies. Surface pending, empty, and failed states in the spreadsheet. Only a completed run can supply a completed-run preview.

## Acceptance

1. Open a draft preview from the table and from its graph node, then run a simulation on the same inputs. Compare the draft preview and the matching completed-run world, including null validity and row identity. Navigate between nodes and verify the world selection follows.
2. For a table longer than one preview page, verify page boundaries, total row count, and correct first and last rows. Verify the simulator evaluates the full table for every requested world. Compare a world replay against the same world from multiple batch sizes.
3. Change worlds, nodes, and pages in quick succession. Exercise cancellation and delayed replies. Verify old replies cannot overwrite the active preview and that stale values disappear after a semantic edit.
4. Change a project variable after a completed run. Verify that replay of the saved manifest uses the captured value while the draft preview uses the new value. Run 40 rows over 10,000 worlds and record elapsed time, peak column buffer use, and world-picker responsiveness.

## Completion report

Record preview parity, cancellation, snapshot, and browser benchmark evidence in [STATUS.md](STATUS.md).

## Implementation handoff

Use **Preview world** after selecting a table revision or its graph node. World numbers start at 1 and the picker reports out-of-range input. **Return to table** restores editing. The selected world follows navigation between covered revisions.

After a project edit, the preview uses the current draft. **Replay captured table** opens the completed snapshot on demand. If the current revision is outside that snapshot, replay uses the run’s original table revision and identifies it in the preview. Only the latest completed run is available in the current project session.

The worker evaluates all required rows and returns up to 100 visible rows, 512 visible columns, and 256 KiB of serialized data per page. Paging within a world reuses that output. Changing the world, node, or snapshot releases it. If a later page exceeds the payload limit, the neighboring pages remain reachable. Generator parameter authoring remains in the Inspector. See the [Prompt 03 review](STATUS.md#prompt-03-independent-review) and the [Prompt 04 paging follow-up](STATUS.md#prompt-04-independent-review).
