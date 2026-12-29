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
| [02 · Generate column](02-generate-column.md) | Complete and independently verified. |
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

The completed snapshot is held in memory for the current session. At the close of the Prompt 01 review, Prompt 02, Prompt 03, and the stage benchmark with a generated column remained pending. Dedicated bundle sizing was outside that review.

## Prompt 02 implementation plan

1. Trace the table operator lifecycle, world-aware table representation, generator kernels, Inspector handoffs, and worker replay before implementing the increment.
2. Add a persisted Generate column recipe and schema inference, then support bounded world-varying column execution and parameter resolution using stable row, column, variable, and world identities.
3. Add table and graph actions that open the same Inspector, including editable distribution fields and bindings, validation, cancellation, and reopen behavior.
4. Verify exact draws, invalid cases, downstream arithmetic, replay and batch invariance with focused unit and browser coverage. Run applicable Yarn checks and record actual performance and limitations. Leave Prompt 03 pending.

### Prompt 02 discovery (historical)

CodeGraph reported 80 indexed files and an up-to-date index. `commitTableCommand` currently materializes an `InputTable` during authoring, while `UnifiedValue` holds either a table or a numeric column and `table.column` projects only invariant row cells. Generate column therefore requires coordinated changes to schema inference, table values, downstream operators, buffer accounting, and snapshot replay. The existing `generator.draw` sampler and project-variable resolution can provide addressed draws and scalar values, but the current source override representation does not provide per-world parameter columns.

Implementation and browser/replay verification have not yet been performed. All Prompt 02 acceptance checks remain open. The existing Prompt 01 results above are historical and do not establish Generate column behavior.

Continuation investigation confirmed that `executeUnified` budgets only outputs whose schema is a numeric column, and dynamically re-infers table schemas from materialized `InputTable` rows. A generated-column implementation must preserve world-column schema and buffer ownership across that reinference, account for those buffers before allocation, and prevent operators that read only invariant cells from silently consuming world-varying data. `yarn typecheck` passed on the unchanged production code. No Generate column implementation or browser/replay evidence was produced in this continuation; Prompt 02 remains pending.

## Prompt 02 implementation and acceptance

- The table’s Add column menu and the graph toolbar open the same Inspector. Input A starts on the current revision. The Inspector supports fixed values, compatible input columns and typed project variables for distribution parameters, including routing branches. Applying creates a selectable node and one revision with the generated output column marked read-only. Selecting the saved node reopens its recipe. Applying a changed recipe creates a sibling when Input A stays on the original parent.
- The lineage stores the recipe and stable output column ID. Schema inference marks the output as world-varying and allocates no draw buffers. Apply validates and preflights one world through the shared registry before publishing the new revision. Shared table rows and metadata stay separate from runtime Float64 values and validity buffers. Numeric projection reuses the generated buffer and preserves both axes. Subsequent generators can reference a generated parameter at its current row and world.
- Batch planning accounts for generated buffers and potential copies when a filter retains invariant row membership. Worker metrics count actual unique buffers. Filtering by an invariant input, selecting columns, renaming and removing columns preserve applicable world buffers. Operators requiring invariant cells reject unsupported world inputs. Use numeric projection and graph arithmetic for calculations involving generated columns.
- The manifest captures referenced variables from the requested lineage and related table inputs. Settings warn before breaking a generated binding. A new run checks generated references before launch, so a removed variable leaves the earlier captured run available for replay.
- Unit coverage checks exact 80% and 120% draws, a Boolean column binding, fixed values, an upstream generated parameter, projection and arithmetic, incompatible or missing inputs, negative volatility, atomic rejection, empty and filtered inputs, memory limits, and addressed draw equality across world batches and reordered input rows.
- The existing replay Inspector displays bounded numeric results for a generated table. The spreadsheet exposes its schema and read-only column. Selecting and rendering a world in the spreadsheet belongs to Prompt 03. Saved run snapshots are held in memory for the current session.

### Prompt 02 initial verification (historical)

- CodeGraph found 80 indexed files before implementation. Symbol exploration traced table lineage, generator resolution, and execution. The refreshed index contains 84 files.
- `yarn typecheck`, `yarn test` (79/79), `yarn build`, and `git diff --check` passed. Dedicated bundle sizing was skipped.
- `CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' yarn test:browser --workers=1` passed 49/49 in 52.3 seconds, including standalone generator, asset, Quick fixture, and table regression cases.
- Chrome verified the preselected Input A, both authoring actions, atomic rejection of a blank name, cancellation, one linked revision on Apply, and reopening the stored binding. In a two-row roster, a zero-volatility Gaussian and a second generator reading that output both returned 0.8 and 1.2. A projection fed a multiplication node and replay returned 0.6400000000000001 and 1.44. After deleting the referenced volatility variable, the earlier run still replayed 0.8 and 1.2 and the fresh run reported the broken binding.
- In Chrome, a 40-row generated Gaussian column over 10,000 worlds at batch size 256 used 92,160 peak column-buffer bytes and 71.7 ms of worker time. Wall time was 222.1 ms, with a 20 ms maximum gap on a 10 ms UI timer. All 40 outputs of the final world matched exactly between the completed batch, an explicit single-world replay, and a fresh run at batch size 97.

Prompt 03 remains pending.

## Prompt 02 independent review

The shared Inspector, one-world Apply preflight, and bounded output in the existing replay Inspector provide production coverage for both authoring routes and the worker. The [Prompt 02 handoff](02-generate-column.md#implementation-handoff) records how this fits with the next prompt.

- Fixed scalar validation on empty inputs. A negative standard deviation fails even when a different parameter is supplied by a column and there are zero rows. Constraints that need row data still report the failing parameter or distribution rule with row and world context.
- Fixed filter budgeting to reserve memory for actual retained rows before allocating their buffers. Numeric projection still shares the generated buffer. Unit coverage checks both sides of the filter-copy budget boundary and verifies that per-world values from a stochastic upstream generator feed a downstream parameter.
- Restored editing of invariant data in derived revisions. Generated cells stay read-only. Filter, calculation, resize, and join validation rejects unsupported uses before interpreting empty grid cells as values. Reopening a node with a deleted variable shows the broken binding in its Inspector.
- Browser coverage checks both entry points, invalid Apply, cancellation, read-only cells, exact worker replay, and a broken binding on the reopened node. The benchmark checks that all 40 finite values match across batch sizes and explicit replay. Benchmark instrumentation lives in the Playwright spec. Review found no test-only code in the production diff.

### Review commands

```sh
yarn typecheck
yarn build
yarn node --experimental-strip-types --test tests/unit/{generated-column,unified,generators,simulation,table-graph,table,calculated-column,group-by,variables,allocation-0a}.test.mjs
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' yarn test:browser --workers=1 \
  generated-column-0e.spec.ts generators-07.spec.ts variables-0e.spec.ts simulation-07.spec.ts fixture.spec.ts \
  spreadsheet.spec.ts operator-inspector-0a.spec.ts commercial-0a.spec.ts add-columns-06.spec.ts \
  table-transforms.spec.ts group-by-06.spec.ts
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' yarn test:browser --workers=1 \
  add-columns-06.spec.ts -g 'typed blank columns use the toolbar'
git diff --check
```

Typecheck, production build, and 66 affected unit tests passed. Chrome passed 29 of the 30 affected cases on the first run. Chrome timed out opening a page before the blank-column test ran. That case passed on its isolated retry.

The 40-row, 10,000-world generated-column run at batch size 256 took 76.6 ms in the worker and 238.9 ms wall time. Peak column buffers used 92,160 bytes. A 10 ms UI timer saw a maximum gap of 40.8 ms during execution. All 40 final-world values matched an explicit replay and a fresh run at batch size 97. This measures timer responsiveness during simulation.

The spreadsheet world picker, paged output, and world-picker responsiveness remain Prompt 03 gates. Dedicated bundle sizing was outside this review.
