# Prompt 01 progress · Node badges, Inspector header, and graph input picking

[Prompt](01-node-identity-and-inspector.md) · [Prompt set](README.md) · [Stage ledger](STATUS.md)

## Plan (saved before implementation)

- Record the stage-start commit and comparable baseline evidence before editing. Preserve unrelated work, skip bundle sizing, and do not commit or start Prompt 02.
- Add project-level node numbering metadata with a monotonic allocator and a deterministic legacy backfill order. Allocate on commit for both program and table lineage nodes, keep existing numbers on rename/reopen/in-place repair, and keep retired numbers out of reuse. Resolve numbers through indexed maps rather than repeated scans.
- Show compact non-teal badges immediately after the operator icon on committed program and lineage nodes. Include numbers in accessible node names and in revision and program input options, without changing execution IDs, revision IDs, ports, run keys, or table buffers. Use a non-teal graph selection treatment and reserve a distinct warning treatment for input problems.
- Fold the separate Inspector title row into the shared sticky header: `Cancel | Inspector: <title> | Apply` for editable drafts and `Close` for informational views. Keep actions fully clickable and keyboard reachable, clip/fade long titles under the opaque action area, prioritize the operator title over the prefix, and keep the full heading accessible.
- Add **Pick from graph** beside eligible table-revision and program-input controls. Reveal the canvas when needed, mark compatible and incompatible candidates, reject cyclic program connections, ask for a port when several outputs are compatible, update only the field's local draft, keep the ordinary picker, exit on Escape, return focus to the input control, and commit only through Apply.
- Reuse existing indexes/maps for labels, compatibility, and cycle checks; avoid rescans and avoid allocating table buffers or invalidating draws for display-only metadata changes. Add focused unit and Chromium coverage for numbering, backfill, reload, collisions, picker validation, keyboard/pointer picking, multiple ports, cancellation, narrow/long Inspector layouts, and captured replay. Record exact commands, observed results, performance evidence, limitations, and generator parameter placement in this file, the stage ledger, and the tracker.

Generator parameter editing remains in the Inspector through the existing Generator settings workflow (`GeneratorEditor` / `GenerateColumnInspector`), as directed by the stage pack.

## Initial checkpoint

- Stage-start commit: `98cd9ef` (`docs(workspace): plan the first round of editor improvements`).
- Working tree was clean before implementation; unrelated ignored files were left untouched.
- CodeGraph status reported an up-to-date index: 185 files, 3,940 nodes, 20,857 edges (`node:sqlite`, 25.82 MB). The index reports an earlier engine warning; symbol, caller, and blast-radius checks were verified against source.
- Node v26.7.0, Yarn 1.22.22, Google Chrome 159.0.8154.113.

## Baseline captured before code changes

Node controls at `98cd9ef` (saved under the approved temporary directory):

| Control | Stage-start baseline |
| --- | --- |
| Active draw, 10,000 rows, 5 trials | initial 12.9707 ms (12.5363–16.8267); scoped redraw 7.535 ms (7.1581–9.351) |
| Workspace, 100,000 rows, 1,000 ordinary edits, 3 trials | median 0.6083 ms (0.5156–1.2597); peak RSS 163,643,392 B |
| Fixture A, 64 rows × 1,537 worlds, batch 768, 3 runs | warm median 15.489 ms (13.5112–16.3505); cold 19.1672 ms; peak 9,042 B; replay matched; oracle saved |
| Fixture S, 10,000 rows × 1,537 worlds, batch 128, 2 runs | warm run 1,315.6672 ms; peak 293,319 B; replay worlds checked; oracle saved |

## Implementation

- **Node numbering model.** Added `NodeNumbering { next, numbers }` to `Project` metadata in `src/model/node-numbers.ts`. `nodeNumber` reads the indexed record in O(1); `ensureNodeNumbering` backfills legacy projects deterministically and idempotently; `allocateNodeNumber` advances the monotonic allocator. Legacy backfill order is documented in the module: table lineage nodes in `tableGraph.nodes` order (source nodes then committed commands), followed by program nodes in `projects.programs` and node order. Existing numbers and retired entries are preserved; new nodes never reuse a retired number.
- **Commit paths.** `seedTableGraph` numbers new table source nodes, `commitTableCommand` numbers new table command nodes, and `workspace.publish` normalizes program/table node numbers on every commit. Program saves get their number through publication; rename, reload, `restoreTableRevision`, set-head browsing, and in-place `updateTableJoin` keep the existing identity's number. Pending operators have no number until Apply. The synthetic fixture signature ignores numbering so display metadata does not block the fixture.
- **Badges and accessible labels.** Committed program and table lineage nodes show a compact rounded non-teal badge immediately after the operator icon (visual order via CSS; accessible name includes the shared project-wide `#N`). Badge styling has legible contrast, multiple-digit room, indigo selection treatment distinct from the previous teal, and an amber warning treatment on `[data-input-warning="true"]` reserved for missing inputs. Revision input options use `#N · <table> · <node/command> · Revision M`; program input options use `#N · <node> · <port>`. Table, revision, port, and lineage details remain available. Labels are built in one pass per graph.
- **Shared Inspector header.** Removed the separate Inspector title row. `OperatorInspectorHeader` now renders `Cancel | Inspector: <title> | Apply` for editable drafts and `Close` for informational views (node details, saved table-transform settings, and cell-batch views). The visible prefix is clipped/hidden by container width before the operator title; the title clips under the opaque action buttons while retaining the full accessible heading. Buttons have 32 px minimum height, remain fully clickable, and stay keyboard reachable. Close collapses the Inspector.
- **Graph picking.** Added `src/ui/graph-picking.ts`, `src/ui/graph-pick-button.tsx`, and controller wiring in `src/ui/main.tsx`/`src/ui/table-workspace.tsx`. **Pick from graph** is available on program input fields, revision pickers (filter, group, calculated column, JSON table commands, generated column), and sort/join/resize/concat inputs. Starting a pick reveals and focuses the canvas, highlights compatible candidates, disables incompatible ones, and shows a status bar with Cancel and Escape handling. Picks update only the local draft field; Apply commits. Escape cancels without discarding Inspector edits and returns focus to the ordinary control (with a fallback lookup if a draft remount replaced the original element). Program compatibility mirrors the ordinary picker (same program, compatible output type/port, excludes self and the downstream closure), and the ordinary picker also excludes cyclic candidates. When a node has multiple compatible outputs, the banner asks which port to use. Source-only row operations continue to exclude derived revisions. The transformed row-selection and transform pickers use the same indexed accepted-revision set.
- **Performance-oriented structure.** Number lookup is O(1) by map; `revisionsById` is memoized; accepted revision sets, downstream closures, and bound program inputs are built once per transaction/edit; label generation is single-pass. Backfill/normalization does not touch table rows, columns, revisions, or draft revision numbers when metadata is complete, and rename/join-preservation tests confirm shared table buffers remain the same references.
- **Tooling.** Updated `scripts/measure-browser-journey-stage4.mjs` to select numbered revision labels by option text and pass `--bypass-lock` so a pre-existing Vite preview process on another port does not block the journey. Updated affected Chromium expectations for numbered labels/accessible names; no production test-only hooks were added.

## Verification

```sh
yarn typecheck
yarn build
yarn test
node --experimental-strip-types --test tests/unit/node-numbering.test.mjs
git diff --check
```

- `yarn typecheck` passed.
- `yarn build` passed (production Vite build).
- `yarn test` passed: 285 tests, 285 pass, 0 fail. This includes the 5 new tests in `tests/unit/node-numbering.test.mjs` covering deterministic mixed legacy backfill, idempotence, fixture eligibility, commit-order allocation for both node kinds, rename/reload/restore/retired-ID non-reuse, in-place join preservation, shared table-buffer preservation, label collisions, and program graph-picking type/port/self/cycle/multiple-output filtering.
- `git diff --check` passed.
- Bundle sizing was skipped as requested.

### Browser and replay evidence

- New Chromium spec `tests/browser/node-badges-and-picking-0f.spec.ts`: 4 tests passed. It verifies shared unique badges across program and lineage nodes, accessible names containing `#N`, metadata rename preserving the badge, pending drafts having no badge, numbered revision and program options, hidden-canvas activation, Escape cancellation preserving Inspector drafts and focus return, pointer and keyboard picks, local-draft routing for both inputs of Multiply, incompatible program nodes from another program and cyclic downstream/self candidates excluded from both controls, source-only row-operation filtering, Apply-only commit, informational `Close`, folded `Inspector:` headings, sticky headers, and narrow long-title action behavior.
- Final affected Chromium run (Chrome 159.0.8154.113, temp Playwright config on port 4191 with `--bypass-lock`, workers 2): 58 cases across 15 specs; 56 passed and 2 hit a transient `ERR_HTTP_RESPONSE_CODE_FAILURE` because `yarn build` ran concurrently and replaced `dist`. Re-running the two affected specs (`active-draw-03`, `concat-0e`) passed all 9 cases; all 58 cases pass across the final runs.
- Additional broad affected Chromium regression run: 38 cases across shell, spreadsheet, table, variables, operator rail, grid rows, add columns, generators, fixed broadcast, and formula editor/keyboard/guidance passed.
- Replay coverage in the final Chromium runs passed: `formula-preview-16.spec.ts` (including captured global-rate replay after a draft edit), `active-draw-03.spec.ts` (generator redraw/replay), `generated-column-0e.spec.ts` (exact replay across batch sizes), `world-preview-0e.spec.ts` (captured table replay and variable edit), `world-formula-03.spec.ts` (multi-world replay, generated draws, CONVERT), and `fixed-broadcast-16.spec.ts` (replay across batch sizes). `node-badges-and-picking-0f.spec.ts` also confirms the new UI paths do not change committed values and that Apply-only commits update grid results.
- Browser journey script `measure-browser-journey-stage4.mjs` completed all phases including captured replay on 3 fresh Chrome runs; assertions inside the journey passed.

## Performance evidence

### Stage-start vs current controls

Environment: Node v26.7.0, Yarn 1.22.22, same machine; baseline captured before any source edit at `98cd9ef`. Fixture A/S timings came from alternating comparable single-process runs; browser journey used 3 fresh Chrome processes per build.

| Metric | Stage-start `98cd9ef` | Current working tree | Result |
| --- | ---: | ---: | --- |
| Active draw 10k initial median | 12.9707 ms (12.5363–16.8267) | 13.0196 ms (12.4799–14.9455) | ranges overlap |
| Active draw scoped redraw median | 7.535 ms (7.1581–9.351) | 7.5283 ms (7.1218–7.8807) | unchanged |
| Workspace 100k/1,000 ordinary edits median | 0.6083 ms (0.5156–1.2597), peak RSS 163,643,392 B | 0.6860 ms (0.5184–1.2868), peak RSS 163,610,624 B | ranges overlap |
| Fixture A warm handler median | 15.489 ms (13.5112–16.3505), peak 9,042 B | 15.5252 ms (14.3839–17.1919), peak 9,042 B | ranges overlap; replay matched; current matched saved oracle |
| Fixture S reported warm run | 1,315.6672 ms, peak 293,319 B | 1,336.3689 ms, peak 293,319 B | backing unchanged; current matched saved oracle and replay worlds |
| Browser journey total median | 1,887 ms (1,845–1,953) | 1,895 ms (1,876–1,898) | ranges overlap; all assertions/replay passed |
| Browser journey peak RSS median | 691,840 KiB (687,888–692,480) | 685,568 KiB (684,864–692,000) | within noise |
| Browser journey renderer heap end median | 7,428 KiB (7,419–7,428) | 7,524 KiB (7,511–7,552) | within noise |

These are stage-start comparisons, not the frozen `aef1523` cumulative comparison (the historical fixture ratios remain documented in the prior performance review). No 100× claim is made for this prompt.

### Large graph metadata path

Node v26.7.0 synthetic project with 10,000 table lineage nodes/revisions and 10,000 program nodes (20,000 committed nodes):

- Legacy backfill: 6.859 ms
- Revision label map with numbers: 5.450 ms for 10,000 revisions
- 200,000 numeric lookups by `nodeNumber`: 20.707 ms total (~0.10 µs each)
- Idempotent `ensureNodeNumbering` on already-numbered project: 4.702 ms, returns same object
- Allocating one new node number: 7.502 ms (immutable record copy of 20,000 entries)

Numbering normalization alone does not allocate table buffers or bump the draft revision. Rename keeps the existing workspace revision and invalidation behavior and shares the same table buffers. Selection changes remain presentation-only.

## Remaining limitations

- Generator parameters remain in the Inspector as specified; no inspector relocation was proposed because the existing Generator settings workflow already covers them.
- The 100× full-path speed and whole-browser memory targets remain open. This prompt changed UI/metadata paths and does not establish a 100× end-to-end result.
- Multi-output port chooser logic is implemented and its compatibility/multiple-port filtering is unit-tested, but the browser fixture/UI only creates single-output program nodes, so the interactive port chooser was not directly exercised in Chromium.
- The warning treatment for input problems is implemented and styled, but normal UI authoring only creates valid committed nodes; disconnected/broken input states arrive in Prompt 02 and are not exercised here.
- Actual deletion is Prompt 02; non-reuse of a retired number was verified by removing the node from a numbered project in unit tests while retaining its number and allocator state.
- The application has no durable browser storage/project import yet; reload preservation was verified by JSON round-trip of the draft/project with metadata in unit tests.
- Node rename still follows the existing workspace publication path (invalidating runs as before) but does not allocate table buffers; metadata-only numbering and selection do not redraw. Full browser memory and physical touch devices/Safari/screen readers remain outside the automated environment.
- Bundle sizing was skipped as requested. No commit was made, unrelated work was preserved, and Prompt 02 was not started.

## Independent review

- Found that the new graph picker offered cyclic inputs when updating a saved Join, and choosing its current input cleared its configuration. The graph picker now excludes the Join's output and all downstream revisions. The ordinary picker retains those options for **Apply as branch**. Reselecting the same source preserves the draft rules and included columns. Canvas background panning works during picking while nodes stay in place.
- The incoming multi-output test exercised a duplicate helper that production did not call. The Inspector's ordinary picker and graph picker now share the tested port filter. The browser test for join editing asserts focus return, rejection of a cycle candidate, and retention of a configured key and enabled Apply. The narrow-title test now asserts actual overflow. Label-driven tests and the measurement journey match the preserved label with an optional numeric prefix and fail on an ambiguous result.
- The header fits its title in a dedicated grid track, keeps the actions independently clickable, and exposes the full operator heading to assistive technology. Existing operator descriptions, selection guidance, and preview messages remain available. The new user-facing text uses node, input, output, and revision language. Reviewed the production diff for test hooks, test-specific branches and test-only helpers. No such code remains.
- `yarn typecheck`, `yarn build`, and `git diff --check` passed. `node --experimental-strip-types --test tests/unit/{node-numbering,table-graph,workspace,fixture}.test.mjs` passed all 40 tests.
- Chromium passed 41 affected tests on local port 4192, using the production build and two workers. Specs covered node badges and picking, concat, generated columns, group by, the join timing case, operator Inspector, table transforms, workspace shell, world formulas, operator rail, active draw, and formula preview. The default port was already occupied, so review used a temporary Playwright config. No repo test configuration was changed.
- `JOURNEY_PORT=4193 node scripts/measure-browser-journey-stage4.mjs` with `CHROME_BIN` set to local Chrome passed all phases through captured replay. This smoke run reported 1,872 ms total and 690,320 KiB peak sampled Chrome RSS.
- The 100,000-row, 1,000-edit workspace case was repeated in two fresh processes per build, alternating stage start `98cd9ef` and the reviewed tree. Seven trials per process gave baseline medians of 0.459 and 0.463 ms and reviewed medians of 0.517 and 0.510 ms. Trial ranges overlap, and peak process RSS varied from 171 to 177 MiB across all four runs. These small-sample results do not settle the difference in workspace timing or the broader 100× gates. The review reused earlier Fixture A and S results and did not rerun those fixtures or bundle sizing.

## Revision picker follow-up

The Filter Inspector could show the placeholder after a graph pick while the rest of the form used the picked revision. The shared picker now keeps the option list stable when the draft selection changes and applies the selected value after the options render, including when changing the input remounts the Inspector. The browser tests check manual selection after a graph pick, both within one table and across tables with different columns.

All other graph-enabled dropdowns now use the same post-render selection binding. Chromium checks graph selection, focus return, and manual switching for Group by, Calculated column, Add row, Remove row, the table JSON editor, Generate column, Resize table, Sort rows, both Join and Concat inputs, and program inputs for table revisions and node outputs. Typecheck and build passed. All 42 affected Chromium cases passed across the suite and the focused Concat rerun. The rerun checks the displayed mapping label because CSV import assigns generated column IDs.

## Completion checklist

- [x] Save plan and stage-start checkpoint before implementation; use CodeGraph and record baseline.
- [x] Shared persisted node numbers with deterministic legacy backfill, monotonic allocator, and non-reuse.
- [x] Non-teal badges, accessible numbers, numbered input options, non-teal selection, warning treatment.
- [x] Folded sticky Inspector header for editable and informational views with narrow/long-title handling.
- [x] Pick from graph for revision and program inputs with compatibility, cycle, cancellation, focus, port choice, and Apply commit.
- [x] Focused unit and Chromium coverage including captured replay; record actual verification, performance, and limitations.
- [ ] Next prompt (Prompt 02) — not started, per instructions.
