# Set 0E · Stage ledger

This ledger records the approved stage plan and the evidence for each completed prompt. See the [stage plan](README.md).

## Prompt 05 implementation plan

1. Trace two-input revision capture, graph links, schema validation, world buffers, preview and existing Inspector workflows using CodeGraph and source inspection. Preserve current uncommitted work.
2. Implement persisted concat recipes with explicit stable-ID mappings and conflict resolutions. Validate types, units, realized row counts and size before publication; preserve row identities and deterministic lineage in append and positional side-by-side modes.
3. Execute both modes through the shared registry for preview, batch and replay. Use positional indexes and row-index maps where useful, share immutable buffers when safe, allocate and account for required world-column copies, and preserve null validity and world alignment.
4. Add the two-input Inspector with mode, mappings, unmatched/conflict controls, output shape and bounded pairing sample. Keep generator parameter editing in the Inspector and display sorting independent of committed order.
5. Verify independent row and value expectations, edge cases, graph links, cancellation, filtering, cross-world batch/replay, grid and CSV behavior with focused unit and browser coverage. Run applicable Yarn checks, record measured performance and limitations here, skip bundle sizing, and do not commit or begin another stage.

CodeGraph initially reported an up-to-date index of 86 files. The implementation and verification results are recorded below.

## Prompt 04 implementation plan (historical)

1. Use CodeGraph and source inspection to trace typed grid comparison, revision commands, registry execution, world-column buffer ownership, Inspector authoring, CSV export and replay.
2. Add a persisted stable-ID multi-key sort command with typed, null-last, stable comparisons; infer and execute the same row permutation across shared rows and every world buffer, rejecting world-varying keys.
3. Integrate Sort rows into the operator palette and shared Inspector with Input A, ordered keys, directions, validation, Apply and Cancel; retain generator parameter editing in the Inspector and grid sorting as presentation only.
4. Verify independent expected mixed-type order, identities, world values, invalid and cancelled authoring, downstream/export order and worker replay using focused tests and browser evidence. Run appropriate Yarn checks, record actual performance and limitations, skip bundle sizing, and leave Prompt 05 untouched.

CodeGraph initially reported 86 indexed files and an up-to-date index before implementation began.

## Prompt 01 initial implementation plan (historical)

1. Map the canonical project, workspace spreadsheet, validation, and snapshot/replay paths with CodeGraph and source inspection; preserve existing project compatibility.
2. Add stable typed project variables, atomic settings commands, reference diagnostics, and immutable snapshot capture. The initial pass deferred generator binding integration to Prompt 02.
3. Add the sidebar sheet with fixed columns and typed row editing, keeping it outside the graph and table revisions.
4. Verify focused model and browser behavior, snapshot/replay where the existing execution path supports it, and required Yarn checks. Record actual evidence and dependent integration limitations below; do not measure bundle size or proceed to another prompt.

| Prompt | Status |
|---|---|
| [01 · Project variables](01-project-variables.md) | Complete and independently verified. |
| [02 · Generate column](02-generate-column.md) | Complete and independently verified. |
| [03 · World preview](03-world-preview.md) | Complete and independently verified. |
| [04 · Sort rows](04-sort-rows.md) | Complete and independently verified. |
| [05 · Concat](05-concat.md) | Complete and independently verified. |

## Prompt 05 completion ledger (initial implementation)

- [x] **Append:** Explicit mappings use stable IDs and enforce matching types and money currencies. The default requires all visible columns to be mapped; opt-in includes unmatched columns with nulls for the absent side. Independent unit expectations cover different column order, duplicate data and colliding input row IDs, null versus empty text, empty inputs and incompatible types/currencies. A rows precede B rows; B gets distinct deterministic identities and the business-key designation is cleared. Chrome checked mappings, the opt-in, four output rows and reopening the saved configuration.
- [x] **Side by side:** The Inspector supports omission and renaming of B columns and shows a bounded positional sample. Unit tests cover differing row IDs, preserved A identities, unequal and empty inputs, and an upstream filter whose realized count differs; failure publishes no output. Chrome sorted both inputs by employee ID, verified the resulting pairs, changed grid-only sorting and checked committed CSV order. Existing Join Tables browser regression passed and still checks business-key matching.
- [x] **Worlds and lineage:** One Apply records both input revision links, a node and output revision. Tests exercise generated columns on either or both sides, invariant numeric broadcasting, null validity and hidden legacy cells. Unit tests compare batch values with individual-world replay in both modes and verify downstream projection. Side-by-side reuses backing buffers and existing row-index layouts. Append allocates budgeted output buffers for combined segments. Chrome checked generated side-by-side output in draft and completed selected-world preview and reopened the saved append configuration. Inspector samples show shared cells. Generated cells are shown after Apply in world preview.
- [x] **Stage acceptance:** The preceding prompt evidence covers project-variable generator binding, downstream numeric arithmetic, captured-variable replay and batch invariance. This increment adds append and sorted positional composition. The current Chrome regression suite includes those generator, variable, table, Join, sort and preview cases. The generated-column benchmark and concat benchmark results are below.
- [x] **Verification:** `yarn test` passed 88/88; `yarn typecheck`, `yarn build --emptyOutDir false` and `git diff --check` passed. The full Chrome suite passed 61/61 in 65.35 seconds. After a final legacy hidden-cell validity fix, the focused concat unit file passed 4/4, typecheck and build passed again, and the concat and generator Chrome suite passed 6/6 in 8.5 seconds. An earlier focused run had two locator failures; both passed after fixing the test locators. CodeGraph was synced and affected-test discovery covered the table, generator, simulation and browser paths. Dedicated bundle sizing was skipped.
- [x] **Performance:** The final side-by-side benchmark used 40 rows, a generated column, 10,000 worlds and batch size 256. Chrome reported 74.4 ms worker time and 92,160 peak column-buffer bytes; selecting world 37 through verified rendering took 118 ms including Playwright overhead. The two selected inputs were the same generated revision, so their world values shared the same backing buffers. The separate generated-column benchmark reported 85.6 ms worker time, 92,160 peak bytes and a 16.9 ms maximum sampled UI timer gap. These are individual observations, not a statistical comparison.

World preview remains read-only and saved run snapshots are session-local. The bounded Inspector sample does not evaluate generated values; it points to world preview after Apply. Authoring CSV export retains shared-row order and does not materialize generated world values. Append clears key metadata conservatively even if a particular result could have unique business keys. No subsequent stage was started and no commit was created.

## Prompt 05 independent review

The bounded Inspector sample and generated side-by-side buffer reuse are useful parts of the implementation. The [Prompt 05 handoff](05-concat.md#implementation-handoff) records where generated values appear and how the two modes consume them.

- Restored Input A’s business-key metadata when every realized key is visible, nonempty, and unique. The decision uses the full output even when the Inspector samples only the first five rows. Duplicate keys still produce distinct row identities and clear the business key.
- Kept world-varying columns out of shared cells, including when append broadcasts an invariant input into part of a generated column. Hidden Input B cells become null in copied shared data. Replay tests verify exact positional values from the sorted input and both values and validity for mixed append.
- Fixed in-place Join refresh when a downstream Concat consumes an independently generated revision. Refresh follows that revision’s pinned lineage and preserves the Concat output identity. Existing Join matching continues to use business keys.
- Reserved unique default output names and IDs and retained edits when switching modes for the same inputs. Browser checks verify conflict resolution, selected columns, committed CSV order after grid sorting, and the retained business key.
- Checked the production paths for test-only code. Playwright owns the benchmark timing, while unit and browser tests call the shared planner, model, and worker paths.

### Review commands

```sh
yarn typecheck
yarn build
yarn node --experimental-strip-types --test tests/unit/{concat-0e,table,table-graph,unified,generated-column,generators,simulation,group-by,calculated-column,allocation-0a,variables}.test.mjs
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' yarn test:browser --workers=1 \
  concat-0e.spec.ts world-preview-0e.spec.ts generated-column-0e.spec.ts generators-07.spec.ts variables-0e.spec.ts \
  table-transforms.spec.ts operator-inspector-0a.spec.ts commercial-0a.spec.ts simulation-07.spec.ts
git diff --check
```

Typecheck, the production build, 75 affected unit tests, and 31 affected Chrome tests passed. The Chrome run completed in 33.4 seconds. Dedicated bundle sizing was outside this review.

### Stage verification

- The focused browser suite rechecked project-variable bindings, deterministic roster draws, downstream arithmetic, previous-run replay after variable edits, and stochastic parity across batch sizes. The concat cases checked duplicate rows, unmatched columns, positional pairing after committed sorts, and exact CSV order after grid sorting.
- The 40-row, 10,000-world Concat benchmark used the same generated revision for both inputs at batch size 256. The worker took 74.3 ms and used 92,160 bytes of peak column buffers. Picker input to verified grid rendering for world 37 took 115 ms, including Playwright overhead.
- The standalone Generate column benchmark used 73.5 ms of worker time and 92,160 bytes of peak column buffers. It reproduced all 40 final-world values across explicit replay and batches of 256 and 97 worlds. The sorted generated-table benchmark also reproduced the same selected-world page across those batch sizes.

## Prompt 04 completion ledger (initial implementation)

- [x] **Model and export:** Sort rows is a table operator with ordered, distinct stable column IDs and directions. Typed comparisons keep nulls last in both directions and retain input order for ties. Independent unit expectations cover negative and zero numbers, leading-zero and empty text, booleans, nulls, mixed directions and ties, including the exported CSV sequence. One Apply publishes a node and revision even when order is unchanged; invalid keys publish neither.
- [x] **Inspector and grid:** The palette opens the Inspector with Input A, ordered key controls and Apply/Cancel. The Inspector identifies the individual world-varying key as incompatible. Chrome checked invalid and cancelled drafts, a two-key mixed-direction Apply, one additional graph node, and CSV order after header sorting. The unit test checks the matching revision count. Header sorting remains a grid presentation setting. Generator parameters remain editable in the Inspector, as already specified by the operator editor addendum.
- [x] **Replay and downstream:** A sorted table keeps the original row identities and applies the same permutation to each generated value and validity buffer. The unit test compares two worlds against their unsorted row-addressed values, an individual-world replay, the downstream numeric projection and its entity axis, and the buffer budget boundary. Chrome compared row identities and values in draft and completed worker previews. The benchmark compared all 40 rows of world 37 across batch sizes 256 and 97.
- [x] **Verification:** CodeGraph started with 86 indexed files, guided exploration and affected-test discovery, and was synced after implementation. `yarn typecheck`, `yarn test` (83/83), `yarn build`, and `git diff --check` passed. After adding the downstream assertion, the focused generated-column unit file passed 6/6 and typecheck passed again. The Chrome suite `world-preview-0e.spec.ts generated-column-0e.spec.ts operator-inspector-0a.spec.ts grid-operations-06.spec.ts table-transforms.spec.ts` passed 19/19 in 22.6 seconds. The initial sandboxed browser attempt could not bind localhost; the permitted run succeeded. Dedicated bundle sizing was skipped.
- [x] **Performance:** With 40 rows, one generated column, 10,000 worlds and batch size 256, the sorted browser benchmark reported 82.0 ms worker time and 184,320 peak column-buffer bytes. Selecting world 37 through verified grid rendering took 116 ms including Playwright overhead. The additional buffer is the reordered world column; the execution budget accounts for the copy. This is a single observed run, not a statistical performance characterization.

World-varying sort keys are deliberately unsupported. CSV export follows the committed shared-row order; generated values remain available through world preview rather than materialized into the authoring CSV. Saved run snapshots remain session-local. Prompt 05 remains pending and was not implemented.

## Prompt 04 independent review

The memory follow-up shares typed row-index maps and reuses a single evaluated world for spreadsheet paging. A sort or filter composes its logical rows into the original backing offsets. This avoids copying each generated column for every world. The buffer budget and worker metrics include the shared maps.

- Reused the grid comparator for committed sorting and kept indexed diagnostics for invalid and duplicate keys. Browser checks cover reopening saved keys, cancelling the edit, and sorting the grid without altering CSV order.
- Fixed same-world paging so a delayed reply cannot hold up a newer page. The worker correlates page replies and errors by request ID. Changing the world, target, or snapshot releases the retained result. A payload error leaves the evaluated output available for neighboring pages.
- The regression tests exercise the production worker and registry. They check shared backing buffers, composed maps, validity, projection, and one-world replay. Browser instrumentation holds an obsolete page reply while a later page renders. No test-only code was found in the production diff.

### Review commands

```sh
yarn typecheck
yarn build
yarn node --experimental-strip-types --test tests/unit/{columnar,unified,table,table-graph,generated-column,generators,simulation,allocation-0a,calculated-column,group-by}.test.mjs
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' yarn test:browser --workers=1 \
  world-preview-0e.spec.ts generated-column-0e.spec.ts operator-inspector-0a.spec.ts grid-operations-06.spec.ts \
  grid-rows-06.spec.ts table-transforms.spec.ts spreadsheet.spec.ts simulation-07.spec.ts commercial-0a.spec.ts
git diff --check
```

Typecheck, the production build, 74 affected unit tests, and 33 affected Chrome tests passed. The Chrome run completed in 37.7 seconds. Prompt 05 remains pending. Dedicated bundle sizing was outside this review.

### Memory and paging measurements

Re-ran the local Node worker harness against the initial copy-based sort and the reviewed implementation. Simulation medians use five measured runs per version after two warm-ups. Paging medians sample pages from five repetitions after one warm-up.

| Workload | Median before → after | Peak backing buffers before → after |
| --- | --- | --- |
| 40 rows, 10,000 worlds, one generated column and sort | 72.16 → 67.22 ms | 184,320 → 92,320 B |
| 2,000 rows, 1,024 worlds, four generated columns, sort and filter | 1,447.13 → 1,136.26 ms | 51,609,600 → 18,446,400 B |
| 5,000 input rows, four generated columns, sort and filter, subsequent same-world pages | 72.43 → 0.61 ms | 504,000 → 216,000 B |

Both simulations used a batch size of 256. The harness compared final batch previews to single-world replay and compared the first 10 pages of the 4,000-row filtered output, including row identities, order, values, and nulls. The first page took 72.97 → 68.04 ms. Page timings stop at the worker reply. The retained preview holds 196,000 bytes of typed backing storage between pages in this workload, plus table data and metadata. For the larger simulation, median peak process RSS was 274.0 → 165.2 MiB across three fresh processes per version.

Chrome reported 76.4 ms in the worker and 92,320 bytes of peak backing buffers for the sorted 40-row, 10,000-world case. Picker input to verified rendering took 115 ms, including Playwright overhead. All 40 rows of world 37 matched between batch sizes 256 and 97.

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

## Prompt 03 implementation plan

1. Trace the existing worker replay, manifest coverage, selection and spreadsheet interfaces with CodeGraph. Preserve numeric Inspector replay and parameter editing in the Inspector.
2. Add a bounded table-page request to the shared worker. Resolve the selected revision and ancestors, page only after full evaluation, and enforce independent row and payload limits.
3. Add read-only world preview to the spreadsheet with one-based world selection and paging. Preserve selection across covered revisions, cancel obsolete requests and switch to the edited draft when the run is stale. Keep captured replay available through the existing Inspector.
4. Verify page boundaries, draft and completed replay parity, stable row identities and nulls, rapid selection changes, captured variables and the browser benchmark. Record results and limitations here.

## Prompt 03 implementation and acceptance

- The table editor’s **Preview world** opens the shared spreadsheet in read-only mode for the selected table revision. The browser verifies reopening from the graph, preserving the displayed world through covered revisions, and returning to normal editing. Generator parameters continue to use the shared Inspector from Prompt 02.
- Draft and completed previews evaluate the selected target and its upstream dependencies with the same addressed draws and buffer limits as simulation. The worker checks table, revision, node, world and page context, then pages the resulting table. Visible schema, stable row keys and numeric validity are included. Chrome verified null and empty text remain distinct in the worker reply and checked 205 rows across three pages, including the final five rows.
- The 205-row test checked full-table buffer allocation for batches of two and three worlds. All 100 values on the first page of world 3 matched draft preview and the worker’s completed batch values for both batch sizes.
- The preview clears obsolete values while loading and terminates the previous worker when selection changes. Chrome held a reply in transit, then changed the node, world and page. Delivering the old reply after termination left the active page unchanged. The preview also shows empty and invalid-world states.
- Changing the captured project variable from 1 to 2 switched the active table to the draft preview with value 2. Explicit replay of the captured table still returned 1. Replaying a captured table outside its covered revisions uses the run’s original table revision.
- Pages are limited to 100 rows, 512 visible columns and 256 KiB of serialized preview data. Oversize pages show an error. Page size and payload limits are independent of simulation limits. The latest completed run remains available in memory for the current project session. Each page is evaluated on demand and the spreadsheet preview is read-only.

### Prompt 03 initial verification (historical)

- CodeGraph reported 84 indexed files before implementation. Symbol exploration and affected-test discovery covered replay, the worker, workspace selection and spreadsheet rendering. The index was synced after the changes.
- `yarn typecheck`, `yarn test` (81/81), `yarn build`, and `git diff --check` passed. Bundle sizing was skipped.
- The focused Chrome suite passed 4/4. The final `CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' yarn test:browser --workers=1` passed 53/53 in 57.9 seconds.
- The 40-row, 10,000-world generated table used 73.3 ms of worker time and 92,160 bytes of peak column buffers at batch size 256. Changing the picker to world 37 took 117 ms from the Playwright input action to verified grid rendering. All 40 rows of world 37 matched exactly in the completed previews at batch sizes 256 and 97. The picker measurement includes browser automation and assertion overhead.
- The preview covers table revisions in the lineage. Program nodes continue to use the Inspector’s existing replay views. Saved preview snapshots are session-local, and world preview is read-only. Prompt 04 remains pending.

## Prompt 03 independent review

The explicit **Replay captured table** action is a useful addition to the draft and completed preview workflow. It keeps captured replay available after an edit. When the selection falls outside the snapshot, the app identifies the original run revision it replays. The [implementation handoff](03-world-preview.md#implementation-handoff) records this behavior and the page limits.

- Fixed out-of-range world input. The preview clears the previous page and reports the valid range before sending any request.
- Fixed the graph shortcuts for editing a saved calculation or grouping. They leave preview and open the table editor form. Returning to the table restores focus to **Preview world**.
- Reloading the synthetic sample now selects its source table and clears the previous capture. The captured replay choice is scoped to the selected revision and run.
- Preserved visible key metadata and retained pagination controls after a later page exceeds the payload limit. The worker counts serialized UTF-8 bytes and validates page, target, revision, and world.
- Added real worker tests for mismatched context and oversized payloads, and browser coverage for keyboard focus, replay fallback, sample replacement, and navigating past an oversized page. Delayed replies and timing measurements are instrumented in Playwright. The production audit found no test-only hooks.

### Review commands

```sh
yarn typecheck
yarn build
yarn node --experimental-strip-types --test tests/unit/{simulation,table-graph,generated-column,generators,variables,unified,allocation-0a}.test.mjs
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' yarn test:browser --workers=1 \
  world-preview-0e.spec.ts generated-column-0e.spec.ts simulation-07.spec.ts variables-0e.spec.ts spreadsheet.spec.ts \
  group-by-06.spec.ts add-columns-06.spec.ts shell.spec.ts table-graph.spec.ts commercial-0a.spec.ts
git diff --check
```

Typecheck, the production build, 54 affected unit tests, and all 30 affected Chrome tests passed. The final Chrome run completed in 36.9 seconds. Prompt 04 remains pending. Dedicated bundle sizing was outside this review.

The 40-row, 10,000-world benchmark at batch size 256 took 75.3 ms in the worker and used 92,160 bytes of peak column buffers. Picker input to verified grid rendering for world 37 took 116 ms, including Playwright overhead. All 40 rows of that world matched at batch sizes 256 and 97.

## Full-run execution optimizations

- Compile the captured graph once per run. Reuse world-invariant outputs needed by later batches, prepared table transforms, and a bounded cache of eligible row samplers. Sorts and filters share generated-column backing arrays through row-index maps.
- Release each intermediate after its last consumer, including consumers that share a view of its buffers. Reuse a bounded pool of scratch buffers across nodes and batches. Keep the captured inputs and bounded final-world summaries for replay.
- For eligible graphs, resolve full-table row geometry first and run row-local operators on tiles of up to 128 row identities per table. Shared identities stay in the same tile across branches. Assemble final-world summaries in each node’s full output order.
- The current tiling path requires an initial world batch above 32 and a source table and tileable row domain above 512 rows. World-invariant table operations can run on the full table before tiling. Unsupported world-dependent operators, including cross-row lookups, allocations, and generated joins or concats, keep the untiled path. Ineligible or unresolved tile plans also use untiled execution.

The [exact replay contract](../../initial_specs/attainmesh-spec-v0.5.md#4-simulation-and-replay) applies to both paths. See [preview execution and fallbacks](03-world-preview.md#implementation-handoff) and the [full-run row-tiling benchmark](06-row-tiling-benchmark.md) for timings, memory, and reproduction steps.
