# Prompt 02 progress · Operator, revisions, and replay

Starting revision: `3448307 feat(table): add standalone typed formula engine`. The working tree was clean at the start of this prompt. This plan is saved before implementation. Prompt 03 (Inspector editing) is not part of this work. The initial proposal for generator parameter editing remains in the Inspector; no generator-editor changes are planned here. Nothing will be committed automatically.

## Implementation plan (saved before implementation)

1. **Authored command and derived metadata** (`src/model/project.ts`, `src/model/table.ts`, `src/core/formula.ts`):
   - Extend `calculate-column` commands to read the existing legacy `{ left, right, operation }` payload and the versioned `{ formula: FormulaPayload }` payload, rejecting mixed or unknown versions structurally.
   - Extend derived `Column` metadata with the versioned formula payload and the referenced resolved variable definitions captured for stored table snapshots. Keep legacy columns byte-for-byte compatible with the existing `calculation` metadata.
   - Add shared helpers to decode either form, collect all formula column dependencies across branches/cutoffs, canonicalize/compare calculations across legacy and versioned forms, clone command trees at the authoring boundary, materialize a calculated column when its prerequisites are dropped, and format formula commands with current variable names.
   - Preserve formula warnings by accounting for evaluated rows and output columns without re-evaluating the full formula only to reconstruct counts. Keep legacy division warnings, non-finite errors, read-only behavior, and output values.

2. **Calculation execution and table edits** (`src/model/table.ts`, `src/core/operators/table-commands.ts`):
   - Compile/prepare each calculation once per table operation/batch, outside row loops, using bound column and variable IDs and the existing formula evaluator. Evaluate chained calculations in dependency order and reject cycles.
   - Add formula warning collection during actual evaluation. Update warning counts for partial recalculation, sparse edits, paste/range edits, row insertion/removal, select/resize materialization, and value-preserving transforms; drop stale counts for removed/materialized outputs.
   - Carry enough resolved formula/variable data in derived metadata so operations starting from a realized table snapshot (including sparse edits) can recompute without the project object.
   - Share the dependency walk for remove, change type, select, resize, and Inspector frozen-column messaging. Let select materialize calculated outputs when a selected subset drops prerequisites. Audit join, concat, group, lookup, and numeric projection so calculation metadata is preserved only where its prerequisites remain and never copied as a dangling recipe.

3. **Operator registry integration** (`src/core/operator-contract.ts`, `src/core/operators/tables.ts`, `src/core/operators/table-commands.ts`):
   - Co-locate `table.calculate-column` runtime parameter parsing, schema inference, validation, and execution under the registry ID. Parse/validate both payload forms before execution, expose formula diagnostics with clear messages, reject world-varying formula inputs while preserving unrelated generated buffers, and preserve all existing table command behavior.
   - Validate persisted captured columns in `table.source` for both legacy and formula metadata, rejecting malformed/mixed payloads before execution.
   - Extend runtime warning capability to report formula warning counts by output column, preserving existing diagnostic codes/messages and replacing stale warnings.

4. **Globals, capture, and replay** (`src/compiler/table-compiler.ts`, `src/model/table-graph.ts`, `src/application/workspace.ts`):
   - Bind formula/project-variable references by ID in shared compiler lowering/execution for authoring, normal planning, lineage execution, and exact replay. Collect formula variable dependencies from every branch/cutoff across the main and related table lineages for captured executions, including the existing generator dependency pattern.
   - Extend `compileTableLineage`, `executeAuthoring`, `captureProjectExecution`, and `planProjectExecution` so formula globals resolve consistently from current/captured settings; report missing bindings clearly for malformed snapshots.
   - Add workspace global-edit refresh modeled on the affected-revision replanning path: validate candidate settings before publish, reject invalid dependent formulas with the affected calculation/reason while preserving old settings/tables/revisions, refresh all affected retained revisions (including join/concat second inputs), update diagnostics, keep previously captured snapshots/objects unchanged, and skip row execution for rename-only changes while updating formatted names.

5. **Tests and verification** (`tests/fixtures/operator-conformance.mjs`, `tests/unit/formula-integration.test.mjs` or existing focused suites):
   - Extend the single `table.calculate-column` conformance fixture with independent expected values and legacy/versioned roots (expression, conditional, range), schema inference, malformed payloads, fixed row identity, nested references, type/scope errors, immutable sources, edit paths, and preserved generated columns. Preserve all existing operator fixtures.
   - Add revision-level tests for no-op semantic resave across legacy/formula, append/reopen via observed parent, sparse recalculation, chained formulas/cycles, select/resize materialization, join/concat/group/lookup metadata policy, global rename/value refresh, rollback on invalid cutoffs/missing globals, join refresh through dependent lineages, captured run replay after edits, clone/serialization round trips, and normal/batched/tiled/exact replay parity.
   - Verify binding/parsing/preparation stay outside row loops with evaluation instrumentation/counting only in tests, and add performance evidence via a small benchmark script for table formula evaluation, sparse edits, and global refresh (including rename skip). Run `yarn typecheck`, focused Node tests, full `yarn test`, and `yarn build`; bundle sizing is skipped.

6. **Ledger and handoff** (`docs/impl/261230_12/02-progress.md`, `docs/impl/261230_12/README.md`, `docs/implementation-tracker.md`):
   - Record actual changes, checklist/completion ledger, verification/replay evidence, performance measurements, and honest limitations. Preserve unrelated work and do not start Prompt 03.

## Implementation record

- **Authored command and column metadata** (`src/model/formula-types.ts`, `src/model/project.ts`, `src/model/table.ts`): moved the shared formula tree types into a model-safe type module re-exported by `src/core/formula.ts` so authored model types preserve the dependency boundary. `calculate-column` commands decode legacy `{left, right, operation}` and versioned payloads in nested `formula`, flat `version`/`expression`, and `calculation`-payload compatibility forms; mixed or multiple shape variants are rejected, and malformed tree/version payloads report their formula diagnostic code before evaluation. New table columns store `formula` and the referenced resolved `formulaVariables`; legacy columns keep their exact `calculation` metadata. Added helpers for canonical payload equality across legacy/formula trees, command cloning at the authoring boundary, shared dependency walks, column materialization, formula formatting context, and calculation-graph validation. Persisted table schemas validate both legacy and formula column metadata, variable shapes, output types, formula scope/type preparation, and calculation cycles.
- **Table calculation execution and warnings** (`src/model/table.ts`): calculates formulas from prepared trees once per operation/batch, outside row loops, with topological dependency ordering, cycle rejection, lazy conditionals/ranges/Boolean operators, ID-based column reads, and formula warnings collected during the actual evaluation pass. Resolved global definitions are carried in derived-column metadata so realized snapshots and the sparse path recompute without consulting mutable project state. Warning totals are maintained per output column and updated for partial recalculation (cell batches, sparse edits, ranges, insertion), removed/materialized columns, filtering/removal subsets, and transforms; stale warning diagnostics are replaced across commit, join refresh, restoration, and global refresh. Legacy division warnings, non-finite failure behavior, read-only checks, null/finite output values, and calculation metadata remain compatible.
- **Transformer and dependency policy** (`src/model/table.ts`, `src/model/table-join.ts`, `src/model/table-concat.ts`, `src/core/operators/relational.ts`, `src/ui/table-transform-inspector.tsx`): remove/change-type use the shared all-branch dependency walk. Select accepts ordered subsets and materializes a calculated output when its prerequisites are dropped; it retains all columns' order compatibility when every column is selected. Resize uses the same dependency materialization. Group strips formula/legacy calculation recipes from grouped keys; join preserves left recipes and strips copied right recipes; concat columns preserves left recipes and append strips both sides; lookup strips copied right recipes; numeric projection reads values without carrying recipes. Warning propagation matches each transform's metadata policy. The resize Inspector frozen-column warning uses `calculationDependencies`.
- **Operator contract and conformance** (`src/core/operator-contract.ts`, `src/core/operators/table-commands.ts`, `src/core/operators/tables.ts`, `tests/fixtures/operator-conformance.mjs`): `table.calculate-column` has a dedicated definition with runtime parameter parsing, schema inference, validation, execution, world-varying input rejection, and output-column warning reporting. The registry ID and existing legacy fixture behavior remain intact. The single conformance entry now chains legacy double, expression, conditional, and range calculations with globals, a fixed generated draw carried through unchanged, schema inference, fixed row IDs/order, immutable sources, ten invalid cases covering malformed/mixed payloads, type/scope/world errors and range ordering, and an empty-table boundary.
- **Globals, compiler, capture, and exact replay** (`src/core/operator-contract.ts`, `src/model/authored-parameters.ts`, `src/compiler/table-compiler.ts`, `src/model/table-graph.ts`, `src/application/workspace.ts`, `src/core/formula.ts`, `src/model/formula-types.ts`): formula variables are bound by ID through shared compiler binding for authoring, normal planning, table-lineage execution, and replay. Capture collects formula variable dependencies from all branches/cutoffs across the main and related table lineages, including source formula columns, and clones captured settings. `compileTableLineage` resolves graph-stored formula constants or explicit settings and now also binds authoring generation scope so generated lineages replay outside planning snapshots. Workspace global edits validate candidate settings before publication: affected formula nodes and downstream revisions (including join/concat second inputs) are refreshed atomically with stable revision/node identities and updated metadata/warnings; invalid cutoffs, missing globals, or type errors reject with the affected calculation label and reason while preserving the previous draft, tables, revisions, and zero invalidations. Rename-only edits reuse preparation/validation but skip row execution, preserve row-array identity, update stored variable names, and format with the new name. Previously observed snapshots and captured manifests are not mutated.
- **Focused verification** (`tests/unit/formula-integration.test.mjs`, `scripts/benchmark-formula-stage2.mjs`): added integration tests for expression/conditional/range roots, legacy/versioned canonical no-ops, command cloning, malformed and persisted-column validation, world-input rejection with generated-column preservation, chained formulas and cycles, sparse/range/insertion recalculation, lazy and stale warnings, text/Boolean outputs, explainable CSV, select/resize/remove/group/join/concat/lookup/projection metadata policy, global rename/value refresh and rollback, captured simulation/preview isolation, exact replay, normal/batched/tiled parity, missing-binding diagnostics, and global-refresh warning replacement.

## Completion ledger

- [x] Authored commands and derived column metadata read legacy and versioned formulas; trees are cloned; canonical equality covers no-op edits, source schema comparison, and revision metadata
- [x] Persisted columns validate both formats, resolved variables, formula preparation, and cycles before evaluation
- [x] Runtime `table.calculate-column` owns parameter parsing, schema inference, validation, execution, world-input rejection, and warnings; row identities/order/grain/key/values/generated buffers are preserved
- [x] Recalculation covers cell batches, sparse edits, ranges, and row insertion with dependency ordering/cycle rejection, realized-snapshot constants, and preserved legacy behavior
- [x] Shared dependency walk drives remove/change-type/select/resize and Inspector frozen dependency messages; group/join/concat/lookup/projection metadata policies audited and covered
- [x] Formula warning counts follow evaluated rows/chosen branches, stay current after edits/materialization/global refresh, preserve legacy division codes/messages, and replace stale diagnostics without a separate full-formula warning pass
- [x] Compiler lowering binds formula variables by ID across authoring, planning, lineage, and captured replay; captured/related lineage variables clone safely and missing bindings diagnose clearly
- [x] Workspace global edits refresh all affected retained revisions and dependent joins/concats atomically, reject invalid candidate settings without publishing, keep stale-draft protection, and skip row execution on rename-only changes with updated formatting names
- [x] Existing conformance entry extended for `table.calculate-column`; focused integration/revision/replay tests added; typecheck, full Node suite, build, and benchmark passed
- [x] Plan saved first, progress/active docs updated, unrelated work preserved, no commit made, Prompt 03 not started, bundle sizing skipped, generator parameter editing remains in the Inspector

## Incoming implementation verification

Commands run on Node v26.7.0 with Yarn Classic:

```sh
codegraph status
codegraph sync
yarn typecheck
node --experimental-strip-types --test tests/unit/formula.test.mjs \
  tests/unit/formula-integration.test.mjs tests/unit/calculated-column.test.mjs \
  tests/unit/operator-conformance.test.mjs
yarn test
yarn build
node --experimental-strip-types scripts/benchmark-formula-stage2.mjs
```

Results:

- `yarn typecheck` passed (including `tests/types` boundaries and D2/D4 dependency guards).
- Full `yarn test` passed **198/198** Node tests, including the **8** new integration tests and extended operator conformance suite. Focused formula/legacy/conformance command passed **66/66** tests.
- `yarn build` passed (production Vite build); bundle sizing was skipped as requested.
- Replay/round-trip evidence: tests cover semantic no-op resave across legacy and versioned formulas, flat/nested payload compatibility, cloning at authoring, reopen/branch using the observed parent, canonical schema comparison with resolved variables, lineage replay equality for formula tables, sparse-path replay equality, join/concat/lookup/projection policy, exact captured simulation/replay and table-preview clones after global value/rename edits, normal vs batched vs tiled summary parity, and cloned manifest/preview serialization. Missing formula bindings in malformed snapshots produce plan diagnostics before output publication.
- Warning evidence: tests verify division-by-zero, numeric-domain, and non-finite warnings; lazy conditional/range branch suppression; one count per affected row; output-column attribution; diagnostics replaced after partial/sparse/range edits and global edits; runtime warning diagnostics tied to the executing node; and legacy division warning parity.
- Browser tests were not run for this prompt: it does not add the Prompt 03 Inspector/browser journeys. Minor existing UI checks were updated to recognize formula-derived read-only columns and the production build passed. Prompt 03 remains pending.

## Incoming performance claim

The incoming script timed a cell edit on `denom`, which the formula never read, and the rename of `share`, which the formula never referenced. Its reported 68× ratio compared different operations. The script supplied no equivalent baseline or peak-memory measurement. The corrected benchmark below replaces those figures for comparison purposes.

## Remaining limitations

- Prompt 03 owns the guided Inspector modes, formula bar, and their browser journeys.
- Formula inputs exclude world-varying columns. The operator preserves unrelated generated world buffers.
- Warning totals live in a table-scoped cache. A cloned or externally supplied table without cached totals computes warnings for the requested outputs against its realized row values.
- Prompt 02 remains uncommitted.

## Independent review

- Fixed stale chained outputs after column reordering. Recalculation follows dependency order, including sparse edits and insertion. A calculation append evaluates only the new column, preserves existing realized values, and carries the existing warning cache forward.
- Kept full-column reordering as a metadata-only operation. Ordered subsets now drop a removed key, retain row identities, and materialize formulas with missing prerequisites. Growing a table evaluates formulas on the new rows.
- Captures collect globals from every source feeding a lineage, including a join's second source. Standalone lineage compilation uses each formula revision's stored bindings when live settings are absent. Persisted formula validation reports missing globals and incompatible output types before execution.
- Rename-only global refresh reuses row sets and column-value arrays. Joins carry warnings for duplicated left rows, and generation carries existing warning state through to later edits. The legacy inline editor opens legacy commands only. Typed commands can be revised through the existing command Inspector.
- Strengthened tests to exercise the behavior each one describes. Grouping uses a calculated key, the join duplicates a warning row and asserts the count, and a warning-producing formula runs after a generated column in the tiled replay test. That test compares full and batch diagnostics, checks tiled summaries, and verifies generated-buffer identity. The worker API returns summaries and errors. Warning-count assertions use unified executor diagnostics.
- Reviewed the production diff for test hooks, instrumentation, fixture-specific behavior, and unused support code. Removed unused calculation helpers. Evaluation instrumentation lives in tests and the benchmark script.

Typecheck, production build, `git diff --check`, **163 affected Node tests**, and **18 affected Chrome tests** passed. The Node rerun covered formula integration, legacy calculations, registry conformance, table transforms and history, workspace, variables, compiler execution, simulation, and the worker boundary. The full Node suite was reported by the incoming implementation. The independent review ran the affected suites below.

```sh
yarn typecheck
yarn build
node --experimental-strip-types --test tests/unit/{formula,formula-integration,operator-conformance,calculated-column,table,table-graph,group-by,join-boundary,join-generated,concat-0e,generated-column,variables,workspace-actions,workspace,unified,simulation,worker-boundary}.test.mjs
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  yarn test:browser tests/browser/{add-columns-06,spreadsheet,grid-operations-06,variables-0e,table-transforms}.spec.ts --workers=2
git diff --check
```

### Comparable Node measurements

The revised benchmark edits a formula input, renames the global used by a cutoff, and verifies expected values and row identities for both versions. The append case adds an eighth calculation after seven realized calculations. The sparse case times graph commit for ten edits. Settings cases time workspace preparation and publication.

Run the same revised script in both source trees. The baseline is the incoming uncommitted Prompt 02 implementation on `3448307`. The baseline `src/model/table.ts` SHA-256 was `cb19cd2feaea942f25e09dbfd7ef5d3bf163010ff5ba291836773a3218dfe477`. On Node v26.7.0, each case used 10,000 rows, three warmups, and nine measured trials in each of three fresh processes per version. Values are medians of process medians for elapsed time and medians of process high-water marks for RSS.

```sh
for workload in append sparse value rename; do
  FORMULA_STAGE2_CASE="$workload" node --experimental-strip-types scripts/benchmark-formula-stage2.mjs
done
```

| Workload | Incoming ms | Reviewed ms | Time ratio | Incoming peak RSS (KiB) | Reviewed peak RSS (KiB) | RSS ratio |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Append to a calculated lineage | 9.030 | 5.692 | 1.59× | 183,504 | 183,104 | 1.00× |
| Sparse edit of ten formula inputs | 0.064 | 0.068 | 0.95× | 119,568 | 117,312 | 1.02× |
| Refresh a referenced global value | 2.851 | 2.819 | 1.01× | 140,752 | 143,776 | 0.98× |
| Rename a referenced global | 0.658 | 0.054 | 12.09× | 122,224 | 121,968 | 1.00× |

Ratios are incoming divided by reviewed. Append process medians ranged from 8.80 to 9.32 ms before and 5.66 to 5.91 ms after. Rename medians ranged from 0.649 to 0.686 ms before and 0.054 to 0.061 ms after. Sparse edit and value-refresh trial ranges overlapped. RSS includes Node, fixture setup, warmups, verification, and measured trials. Peak RSS varied across processes, with medians within about 2.2% on every case. The benchmark establishes local speed gains for append and rename. The 100× speed and peak-memory targets remain open, including browser and worker end-to-end measurements.
