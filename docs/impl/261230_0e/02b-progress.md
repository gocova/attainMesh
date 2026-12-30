# Prompt 2b progress · Workspace actions beyond cell batches

[Prompt 2b](02b-workspace-actions.md) moves the remaining project mutations, revision selection, and the publication policy out of the app shell. The implementation plan was written before any change; the record below replaces its pending sections. Nothing was committed and Prompt 3 was not started.

## Implementation plan (written before implementation)

Starting revision: `6a18175` (Prompt 2 committed; working tree clean). Cumulative baseline: `d4a6c1c` where equivalent workloads exist. Use Yarn, the synced CodeGraph index, and the existing test commands. Do not run bundle sizing, commit, or implement Prompt 3.

1. **Workspace boundary** (`src/application/workspace.ts`): a stateful workspace owning the draft and the logical selection (active table, per-table selected revision, per-table path tip). Injected ports: `makeId`, `runs.invalidate(retain?)`, and execution limits for program saves. One publication transition per commit: `seedTableGraph`, selection reconciliation (reset on project replacement, follow added/removed tables), optional reveal (selection, path tip, active table), and exactly one run invalidation. `retain: 'captured-completed'` keeps a captured completed run for variable edits. Actions: `attachTable`/`createTable`, `renameTable`/`renameNode`, `applyTableCommand` (grid and inspector commands, sibling branches, replace intents, observed-basis freshness, authoritative no-op equality), `saveJoin` (in-place refresh through Prompt 2's authoring execution), `selectRevision` (browsing, path tips, delete undo/redo head restoration), `applyCellBatch` (same publication policy), `saveProgram` (capture, planning, validation, and commit through Prompt 2's compiler), `prepareVariables`/`commitVariables` (binding impacts and stale prepared-change rejection), `saveGenerator`, `replaceProject`, and the `entityUpstream` read query used by operator creation.
2. **Join freshness** (`src/application/join.ts`): replace the conservative whole-draft identity check with explicit preconditions — the observed join node object and the observed input revision objects must still be current. Unrelated draft changes no longer block a join save; a refreshed input under the same revision ID or a replaced join node does. Update `tests/unit/join-boundary.test.mjs` for the refined contract.
3. **Shell migration** (`src/ui/main.tsx`): the App mirrors workspace state through `observe` and routes every draft write and head change through the actions. Solid keeps dialogs, focus, navigation resets, CSV parsing, the batch prompt, and simulation/replay presentation. Preserve `editTable`'s returning-table contract for sparse grid patching and the inspector's throwing save contracts. `ProjectVariables` uses the prepare/commit actions with the impact dialog in Solid.
4. **Tests**: new `tests/unit/workspace.test.mjs` with deterministic IDs and a fake runs port covering the acceptance list; D1 extended to the new entry point and a UI write-boundary check that no view imports the model's draft-write symbols.
5. **Verification**: `yarn typecheck`, `yarn test`, `yarn build`, then the existing browser flows.
6. **Performance**: `scripts/benchmark-workspace-stage2b.mjs` for selection, command validation and commit, publication, and materialization on the 100,000-row fixture plus a deep, branched history; a browser benchmark for import/open through Apply to rendered output with history navigation and a sparse cell edit.

Following the audit’s proposal, **generator parameter editing stays in the Inspector** — the generator editor edits asset distributions, the binding inspector edits source overrides and variable bindings, and both now save through the workspace `saveGenerator` action. This keeps the editing surface unchanged while the commit policy, no-op detection, and invalidation become Node-testable; a separate editing surface would add navigation cost without improving freshness or publication guarantees.

## Implementation record

- `src/application/workspace.ts` is the single application boundary for live draft writes and head changes. `createWorkspace({ makeId, runs, limits })` holds the draft and logical selection and notifies observers. Publication seeds the graph, reconciles selection (reset on project replacement, follow added or removed tables, drop a missing active table), optionally reveals an output revision (selection, path tip, and active table for commits; selection only for delete undo/redo, which manages tips through the on-path rule), and invalidates runs exactly once per committed publication. No-ops, rejections, and selection-only transitions never invalidate.
- Table commands: `applyTableCommand(table, command, intent)` resolves the input from the explicit picker choice or the logical selection, checks the observed basis (revision object identity for explicit inputs and grid replaces), checks equality for reopened commands against their observed output and inputs, while leaving new commands and deliberate branches available, maps replace intents to the model's replace options, and publishes with a reveal on commit. The outcome returns the output table so the grid patches affected rows as before.
- Joins: `saveJoin` composes `application/join.ts`, which now takes an explicit `JoinEditBasis` (the observed join node plus both observed input revisions). Identity checks detect an in-place refresh under the same revision ID and a replaced join node; unrelated draft changes no longer block a save. The pinned join editor settings in `table-transform-inspector` supply the basis. The previous whole-draft check's browser expectation changed messages accordingly.
- Revisions: `selectRevision` walks the browsed path from the tip, switches the tip only for off-path targets, moves the committed head when stepping across a deletion (undo to the parent, redo to the removed child) through one head-moving publication, and reports whether the revision carries a command so the view can open the inspector. Cell batches route through the same publication policy; the Prompt 01 `applyCellBatch` keeps its direct entry point with an optional runs port.
- Programs: `saveProgram` merges the node and edges into the observed program, rejects a stale program basis, and runs Prompt 2's capture → plan → validate → targeted-execute orchestration before committing. Variable edits prepare and commit separately: `prepareVariables` returns the change with generator- and generate-column binding impacts (the impact dialog stays in Solid), and `commitVariables` rejects a prepared change whose observed draft moved and publishes with the captured-run retain flag. Generator saves, renames, table creation/attachment, and sample replacement complete the migrated set; `entityUpstream` replaces the shell's direct compiler call for entity-input checks.
- The shell (`src/ui/main.tsx`) mirrors the workspace through `observe`, resets project-scoped preview state on project identity change, and keeps dialogs, focus, navigation resets, CSV handling, batch prompting, and run presentation. `ProjectVariables` receives the prepare/commit actions. `src/model/variables.ts` exports its `VariableEdit` type for the boundary. No test-only code was added to production paths.

## Completion ledger

- [x] Workspace boundary with unified publication policy and explicit outcomes
- [x] Table, revision, join, program, variable, generator, rename, and sample-replacement actions
- [x] Shell migration; every draft write and head change routes through the application boundary (D1 UI check)
- [x] D1 extended; Node acceptance suite with deterministic IDs and fake runs port
- [x] Typecheck, Node suite, build, and browser flows verified
- [x] Performance evidence recorded; open targets reported honestly

## Verification

`yarn typecheck` passed. `yarn test` passed all 125 Node tests, including the 14 new workspace acceptance tests and the extended D1 checks. `yarn build` passed. The full browser suite passed 67 Chromium tests (66 existing, one updated join expectation, plus the new benchmark), run with the installed Chromium for Testing via `CHROME_BIN` and a local Vite preview server.

The new Node tests cover the acceptance list with deterministic IDs and a recording fake runs port: first table and sample replacement; history browsing without invalidation; delete undo/redo moving the committed head once each way; a sibling branch; an in-place join refresh under stable IDs; stale inspector saves (replaced join node, refreshed input materialization, moved replace selection); a rejected program save (missing execution binding, stale program basis) with a valid re-save committing once; variable changes with the captured-run retain flag, impact reporting, and stale prepared-edit rejection; exactly-once invalidation for every commit; zero invalidations for no-ops, rejections, and selection-only transitions; and late run replies that cannot publish after a commit or a replacement (deferred fake run client bound to the workspace draft). The D1 closure walk now includes `application/workspace.ts`, and a new UI check verifies no view imports the model's write entry points (`commitTableCommand`, `seedTableGraph`, `renameTable`, `renameGraphNode`, `restoreTableRevision`, `updateTableJoin`, `commitGeneratorCommand`, `editVariables`, `replaceTable`, `applyIndexedCellEdits`, `saveJoin`, `applyCellBatch`) or `model/table-graph.ts` at all; pure per-table kernels stay available to views.

```sh
yarn typecheck
node --experimental-strip-types --test tests/unit/{workspace,workspace-actions,join-boundary,table-graph,table,variables,generators,simulation,unified,calculated-column,generated-column,group-by,concat-0e,join-generated,allocation-0a,columnar,fixture}.test.mjs
yarn build
CHROME_BIN='<installed chromium_headless_shell-1234>/chrome-headless-shell' yarn test:browser --workers=1
```

Browser coverage: table and revision operations (`table-graph`, `spreadsheet`, `workspace`), transforms and joins including the updated stale-save message (`table-transforms`), project settings (`variables-0e`), program saves (`operator-inspector-0a`, `commercial-0a`), generators (`generators-07`), replay and preview (`simulation-07`, `world-preview-0e`, `join-stage2-benchmark`), and the new `workspace-stage2b-benchmark` control. Bundle sizing was outside this stage as instructed.

## Performance

Commands (Node v26.7.0): `node --experimental-strip-types scripts/benchmark-workspace-stage2b.mjs`; use `WORKSPACE_BENCH_ROWS`, `WORKSPACE_BENCH_CASE`, and `WORKSPACE_BENCH_TRIALS`. These are the original implementation measurements. Each process ran five warm-up and seven measured trials in the commit cases, with parity checks at the end of each case. The report used the median of three fresh-process medians. The original cell-edit values labeled cold below were collected after warm-up. The independent review records actual first-call results. The baseline is the stage-start revision `6a18175` run in a scratch worktree with the same script; cases that only the candidate can execute are labeled. Setup (fixture construction and seeding) is excluded from warm operation times and reported separately for cold cases. Peak RSS is the whole-process high-water mark after that sequential case and includes earlier cases; it is not an isolated delta.

### Command validation, commit, and publication (100,000-row keyed table)

| Case (edits) | `6a18175` ms | Candidate ms | Ratio | Candidate peak RSS |
| --- | ---: | ---: | ---: | ---: |
| Model commit, ordinary (1) | 0.0232 | 0.0209 | 1.11× | 147.4 MiB |
| Model commit, ordinary (1,000) | 0.6625 | 0.6715 | 0.99× | 250.9 MiB |
| Model commit, key (1) | 0.0920 | 0.1095 | 0.84× | 307.4 MiB |
| Model commit, key (1,000) | 2.2113 | 2.2167 | 1.00× | 322.0 MiB |
| Batch apply, ordinary (1,000) | 0.4230 | 0.4150 | 1.02× | 268.8 MiB |
| Batch apply, key (1,000) | 2.0633 | 2.1109 | 0.98× | 326.4 MiB |
| Shell seed after apply (1,000) | 0.0003 | 0.0003 | 1.00× | 268.8 MiB |
| Idempotent graph seed | 0.0002 | 0.0003 | 0.67× | 362.9 MiB |
| Affected-row materialization (1,000) | 0.0320 | 0.0281 | 1.14× | 383.2 MiB |

The single-edit key-commit ratio (0.84×) is a 0.017 ms difference at the bottom of both ranges' noise; every other case is within ±2% or faster. The ~0.0003 ms value measures idempotent graph seeding. The standalone publication policy, including selection reconciliation and run invalidation, has no separate timing in this run.

### Original workspace commit measurements

The workspace path is the full boundary: validation, commit, seeding, selection reveal, and invalidation. The comparable baseline quantity is the baseline's batch apply plus its shell seed.

| Case (edits) | Candidate median ms | Range | First measured warm ms | Setup ms |
| --- | ---: | ---: | ---: | ---: |
| Workspace commit, ordinary (1) | 0.0153 | 0.013–0.016 | 0.030 | ~10 |
| Workspace commit, ordinary (1,000) | 0.4133 | 0.408–0.414 | 0.455 | 8.2 |
| Workspace commit, key (1) | 0.0975 | 0.096–0.098 | 0.101 | 8.0 |
| Workspace commit, key (1,000) | 2.0171 | 1.969–2.053 | 2.108 | 8.1 |

The workspace commit for 1,000 ordinary edits (0.4133 ms) is within noise of the baseline model apply (0.4230 ms), so the Prompt 01 sparse-edit gains are preserved behind the new boundary.

### Selection on a deep, branched history

A 56-revision history (one source, three five-step branches, a 40-step main path) browsed through a seven-step route (root → branch tips → head → root → head). Median per browse 0.0055 ms (0.005–0.006 across processes), first browse 0.079 ms, history setup 2.7 ms. The independent review below corrected the topology of this fixture and distinguishes first-call from warmed timings. Browsing never published or invalidated. The baseline cannot run this case: the selection policy was embedded in the app shell, which is unavailable to Node. That unavailability is the measurement motivation for moving it.

### Browser path

Command: `CHROME_BIN='<installed chromium_headless_shell-1234>/chrome-headless-shell' yarn test:browser tests/browser/workspace-stage2b-benchmark.spec.ts --workers=1 --repeat-each=5`. Five fresh pages per variant imported a 10,000-row CSV into the production application, applied a descending sort, browsed to the source revision and back to the head, and applied a sparse cell edit. Timings run from the initiating click to verified rendered output and include Playwright interaction overhead. Heap figures are the renderer's JS heap sampled over CDP performance metrics; worker memory is not attributed separately here.

| Step (10,000 rows) | `6a18175` median ms | Candidate median ms | Range (candidate) |
| --- | ---: | ---: | ---: |
| Import to rendered | 226.5 | 229.2 | 218–266 |
| Sort Apply to rendered | 73.3 | 58.8 | 57–75 |
| Browse source to rendered | 58.5 | 59.6 | 58–60 |
| Return to head rendered | 69.9 | 69.2 | 50–70 |
| Sparse edit to rendered | 37.3 | 36.9 | 32–38 |
| Renderer heap after import | 6,475 KiB | 6,513 KiB | 6,461–6,519 |
| Renderer heap after edit | 12,491 KiB | 12,509 KiB | 12,241–12,988 |

Sort-apply and return-to-head timings were bimodal (52–75 ms) in both variants; the differences are within trial variation and are treated as inconclusive. The imported-table renderer heap grew by roughly 3 MiB in both variants. The existing 1,100-row sparse-edit and grid regression specs in the full suite are the sparse-edit regression controls and passed.

### Target status

The affected commit workloads preserved the Prompt 01 sparse-edit gains within trial variation. Measured browser timings also overlapped across variants. The 100× speed and whole-path peak-memory targets that remained open after Prompts 01 and 02 stay open and are carried to the final cumulative report.

## Remaining limitations

- A table rename replaces revision objects, so a pinned join editor still reports that its inputs changed. Grid column and group assistants also check materialization identity. Some reactive Inspector forms, including the group editor, read input settings from the live view. Program forms capture the observed program and conservatively ask the user to reopen after any change to that program.
- The column and grouping assistants in `src/ui/table.tsx` still compile their local previews directly through the shared kernels. They are read-only and not draft writes; migrating them behind application preflights (the Prompt 2 join pattern) remains follow-up work.
- The workspace owns the logical selection; navigation-only UI state (pending operator, selected node, dialogs, focus) deliberately stays in the shell.
- Browser heap evidence covers the renderer only; renderer/worker attribution and whole-path peak memory remain open from earlier stages. Incremental allocation peaks during isolated steps were not sampled; Node RSS figures are cumulative process high-water marks.
- The fixture example run's response acceptance (`acceptsResponse`) remains at the composition root next to the injected run client; only the simulation run lifecycle is behind the application port.


## Independent review

The review fixed workspace deduplication that could silently skip a newly authored transform when its settings and parent matched the selected transform. Reopened commands use their observed output for freshness and equality, and an unchanged save returns that output for the grid. Grid calculation and group replacements carry the observed revision object, which detects same-ID materialization refreshes. Opening a cell editor uses selection without moving the committed head or path tip. Program saves keep the observed program while the form is open, reject changes made since it opened, and skip a publication when the node and incoming edges are unchanged.

The UI uses one workspace state signal for the draft, heads, and selection. Empty-table creation now exercises the same workspace action from the live UI and Node. The narrower join freshness rule is an improvement over the stage-start behavior: unrelated changes can coexist with a join save, while replacements of the join node or either input still reject before publication. The review found no test or benchmark hooks in production. The D1 guard checks direct UI imports and the application dependency closure. The tests also exercise observable outcomes such as the rendered sibling sort, preserved history, stale-save rejection, and cancellation of late replies even when a variable edit retains a completed capture.

TypeScript, the production build, and 125 Node tests passed. The targeted Chromium run passed 57 checks covering table and revision flows, settings, program authoring, replay, and the browser benchmark. A follow-up run passed 10 transform and program checks, including the new sibling-sort regression. The final workspace state reader passed a further five simulation and variable checks. The review covered 58 distinct Chromium checks across these runs.

```sh
yarn typecheck
node --experimental-strip-types --test tests/unit/{workspace,workspace-actions,join-boundary,table-graph,table,variables,generators,simulation,unified,calculated-column,generated-column,group-by,concat-0e,join-generated,allocation-0a,columnar,fixture}.test.mjs
yarn build
CHROME_BIN='<installed chrome-headless-shell>' yarn test:browser tests/browser/{workspace,workspace-shell-06,table-graph,table-transforms,grid-rows-06,add-columns-06,group-by-06,spreadsheet,variables-0e,operator-inspector-0a,commercial-0a,generators-07,generated-column-0e,concat-0e,simulation-07,world-preview-0e,workspace-stage2b-benchmark}.spec.ts --workers=1
```

### Rechecked performance

Node v26.7.0, 100,000 rows and 1,000 ordinary edits, compared with stage start `6a18175`. Each case used three separate processes, with the first call timed before five warm-ups and seven timed samples. Edited rows are checked on every trial, and workspace trials check the revealed head and invalidation count. Fixture setup and staging are outside the commit timer. Peak RSS includes setup, warm-up, and measured iterations for that process.

| Case | Baseline | Reviewed workspace | Baseline ÷ workspace |
| --- | ---: | ---: | ---: |
| Median warm commit | 0.480 ms apply, plus <0.001 ms seed | 0.477 ms including publication | ~1.01× |
| Range of process medians | 0.470–0.542 ms | 0.470–0.558 ms | |
| Median first commit, excluding fixture setup and staging | 25.82 ms | 25.28 ms | 1.02× |
| Median fixture setup | 15.33 ms | 14.43 ms | 1.06× |
| Median process peak RSS | 171.2 MiB | 169.5 MiB | 1.01× |

The timing and RSS differences are small relative to trial variation. Selection on a corrected 56-revision fixture with four paths from the root took 0.0062 ms per browse. Its first browse took 0.109 ms median and history setup took 3.58 ms median. The earlier fixture started its main path on a side branch. The updated benchmark asserts the four branch roots and preserves the head through each browse. Baseline selection remains unavailable in Node.

Run the benchmark with `WORKSPACE_BENCH_CASE=workspace-commit-ordinary-1000 node --experimental-strip-types scripts/benchmark-workspace-stage2b.mjs` for the candidate, and the same script with `WORKSPACE_BENCH_CASE=batch-apply-ordinary-1000` beside the `src` tree from `6a18175` for the baseline. Use `WORKSPACE_BENCH_CASE=selection` for the history case. The complete candidate benchmark also passed its parity checks.

A fresh 10,000-row Chromium control rendered import, sort Apply, history browse, return to head, and sparse edit in 227, 56, 59, 49, and 37 ms respectively. Renderer heap grew by 3,105 KiB at import. The timed browser control verifies rendered values and reads the renderer heap metric directly. The 100× whole-path speed and peak-memory targets remain open. This rerun did not measure incremental peak allocation or profile renderer and worker process peaks together. The next comparison should attribute memory across the full browser workflow and separately profile real publication and descendant materialization before optimizing either.
