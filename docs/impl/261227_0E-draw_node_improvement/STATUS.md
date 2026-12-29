# Set 0E · Stage ledger

This ledger records the approved stage plan and the evidence for each completed prompt. See the [stage plan](README.md).

## Prompt 01 initial implementation plan (historical)

1. Map the canonical project, workspace spreadsheet, validation, and snapshot/replay paths with CodeGraph and source inspection; preserve existing project compatibility.
2. Add stable typed project variables, atomic settings commands, reference diagnostics, and immutable snapshot capture. The initial pass deferred generator binding integration to Prompt 02.
3. Add the sidebar sheet with fixed columns and typed row editing, keeping it outside the graph and table revisions.
4. Verify focused model and browser behavior, snapshot/replay where the existing execution path supports it, and required Yarn checks. Record actual evidence and dependent integration limitations below; do not measure bundle size or proceed to another prompt.

| Prompt | Status |
|---|---|
| [01 · Project variables](01-project-variables.md) | Complete and independently verified. |
| [02 · Generate column](02-generate-column.md) | Pending |
| [03 · World preview](03-world-preview.md) | Pending |
| [04 · Sort rows](04-sort-rows.md) | Pending |
| [05 · Concat](05-concat.md) | Pending |

## Prompt 01 initial pass (historical)

The initial pass added typed records and an interim settings table. The continuation below replaces that surface with the shared spreadsheet and completes the binding, warning, and replay gates.

Initial verification: CodeGraph status reported 68 indexed files; `codegraph sync`, exploration and affected-test discovery were used. `yarn typecheck`, `yarn test` (74/74), `yarn build`, and `git diff --check` passed. Focused `CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' yarn test:browser --workers=1 variables-0e.spec.ts simulation-07.spec.ts` passed 4/4. The initial sandboxed browser attempt failed to bind 127.0.0.1:4180; the approved execution succeeded. The existing worker benchmark reported 40 rows × 10,000 worlds, 77.8 ms worker time, 92,520 peak column-buffer bytes, 211 ms wall time and 16.4 ms maximum sampled UI timer delay; its existing replay test compares batches. This benchmark does not exercise variable bindings or the future Generate column operator. Dedicated bundle sizing was skipped by request.

The full `CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' yarn test:browser --workers=1` suite also passed 46/46 in 47.1 seconds. Its repeated benchmark reported 78.3 ms worker time, 209 ms wall time and a 16.5 ms maximum sampled timer delay, with the same peak column-buffer count.

## Prompt 01 continuation plan

1. Bind scalar variables by ID in the existing draw Inspector, with compatibility checks and affected-node confirmation in settings.
2. Reuse the spreadsheet surface with fixed headers and atomic settings edits.
3. Capture referenced variables and verify completed-run replay after a settings edit, plus fresh execution and broken-binding recovery. Record evidence and leave Prompt 02 pending.

## Prompt 01 acceptance checklist

- [x] Open Project variables from the sidebar. The shared spreadsheet shows exactly `variable_name`, `variable_type`, and `variable_value` in fixed order. Add uses a typed row form, edits use cells or clipboard ranges, and deletion uses the shared row selection controls. The browser verifies unchanged graph node and table revision counts and checks that neither Join input picker offers the settings sheet.
- [x] Validate a final set of row values before publishing one settings revision. Browser checks cover duplicate and blank names, malformed values in a multi-cell paste, and zero, false, and empty text in the grid. Unit checks cover trimmed names, typed values, stable IDs, percentages stored as fractions, and legacy projects with no settings collection.
- [x] Bind existing `generator.draw` parameters in the Inspector. Numeric fields accept Number or Percentage, and boolean fields accept Boolean. The binding pins the declared type and stable variable ID. Existing per-source overrides still take precedence. Renames preserve the selection. The settings confirmation lists affected nodes and parameter paths before deletion or a type change. The Inspector and project diagnostics identify broken bindings, and simulation startup blocks until they are corrected. The browser verifies type-change cancellation, confirmation, deletion, and explicit reassignment after recreating a name.
- [x] Capture referenced IDs, types and values in the worker manifest. In Chrome, an existing draw with zero volatility returned `[1, 1]`. After renaming the center variable and changing its value to 2, worker replay of world 1 in the previous run still returned `[1, 1]`. The fresh run returned `[2, 2]`. A deleted and recreated variable required explicit rebinding before a fresh run returned `[3, 3]`.

The completed run stays available in memory after a settings edit and is labeled as a previous run. Prompt 02 owns Generate column authoring, column-sourced parameters, and its integration with downstream tables. Prompt 03 owns replay in the table world preview. Those stage gates remain pending.

## Continuation verification (historical)

- CodeGraph reported 76 indexed files at the start of the continuation. Sync, symbol exploration, and affected-test discovery guided the changes. The refreshed index contains 80 files.
- Yarn Classic 1.22.22 ran `yarn typecheck`, `yarn test` (74/74), and `yarn build`. All passed. `git diff --check` passed. Dedicated JavaScript bundle sizing was skipped.
- Focused Chrome acceptance passed 2/2. The final `CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' yarn test:browser --workers=1` passed 47/47 in 50.0 seconds. This includes spreadsheet, standalone generator, commercial worker, cancellation, and replay regressions.
- The two-row, four-world variable-bound run used a batch size of 2. The fresh run reported 1.5 ms worker time and 54 bytes of peak column buffers. Captured replay returned `[1, 1]` and the fresh run returned `[2, 2]`.
- The existing 40-row, 10,000-world worker regression passed its cross-batch replay checks. It reported 78.4 ms worker time, 209 ms wall time, 92,520 bytes of peak column buffers, and 16.4 ms maximum sampled UI timer delay. That benchmark uses the existing standalone draw with asset defaults. The Generate column benchmark remains part of later stage acceptance.

## Prompt 01 independent review

The [Prompt 01 acceptance criteria](01-project-variables.md#acceptance) call for a bound node and replay against its captured settings. Using the existing draw Inspector closes that gate in the production worker. The shared grid uses the existing typed parser for scalar values and commits edits to project settings without changing table or program artifacts.

- Fixed Home → Open workspace after visiting the sheet and kept its sidebar selection distinct from the previous program. Fixed keyboard focus entering and leaving the add-row form. The grid accepts a direct editing mode without supplying placeholder batch callbacks.
- Validated nested distribution paths and field identities so a dotted path segment or field cannot accidentally bind a different field. Invalid distribution constraints point authors back to the project variables and asset defaults. Source overrides retain precedence in the preview and worker.
- Labeled retained replay as a previous run in the Inspector. Chrome verified captured replay `[1, 1]` after the draft changed, then fresh execution `[2, 2]`. A type change blocked a new run while the older result remained replayable. Deleting and recreating the name left its original binding unresolved until explicitly rebound, after which a fresh run returned `[3, 3]`.
- Strengthened tests around atomic range rejection, unchanged table and program objects, settings revisions, exact nested paths, source override precedence, and filtering unreferenced settings out of cloned run manifests. The tests use the production commands, spreadsheet, Inspector, and worker. The changed production paths contain no test-only hooks or branches.

### Review commands

```sh
yarn typecheck
yarn build
yarn node --experimental-strip-types --test tests/unit/{variables,generators,simulation,table-graph,fixture,allocation-0a}.test.mjs
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' yarn test:browser --workers=1 \
  variables-0e.spec.ts simulation-07.spec.ts generators-07.spec.ts spreadsheet.spec.ts \
  grid-rows-06.spec.ts grid-operations-06.spec.ts commercial-0a.spec.ts shell.spec.ts
git diff HEAD --check
```

Typecheck and the production build passed. The focused unit set passed 50/50 and the affected headless Chrome set passed 22/22 in 26.3 seconds. The preview server required permission to bind to localhost. CodeGraph reported 80 indexed files and was refreshed after the review edits.

The existing 40-row, 10,000-world draw benchmark took 79.9 ms in the worker and 208 ms wall time, with 92,520 bytes of peak column buffers and a 16.7 ms maximum sampled UI timer delay. Its cross-batch replay checks passed. This run used asset defaults.

The completed snapshot is held in memory for the current session. Prompt 02, Prompt 03, and the stage benchmark with a generated column remain pending. Dedicated bundle sizing was outside this review.
