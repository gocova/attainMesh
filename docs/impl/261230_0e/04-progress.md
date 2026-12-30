# Prompt 4 progress · Operator registry conformance gate

[Prompt 4](04-operator-extension-and-conformance.md) makes every built-in operator ID carry a typed runtime parameter contract, adds explicit semantic capabilities to the generic planner, makes the Node suite run a registry-driven conformance gate for every ID including aliases, enforces D4 dependency direction, and proves a migrated operator extension path. This plan was saved before implementation. Existing Prompt 03 work and unrelated workspace files are preserved. Nothing is committed, Prompt 4 is the final stage in this pack, and bundle sizing is skipped as instructed. Stage-start revision: `1a28be2`.

## Implementation plan (saved before implementation)

1. **Operator contract** (`src/core/operator-contract.ts`): transport-neutral runtime types shared by definitions, registry, and engine. Define `OperatorParams` as a mapped per-ID contract covering all 42 registered IDs (numeric/parameterless, sources, table commands with their exact `TableCommand` variants, joins, concat, generation, publication, lookup, allocation, and aliases). Define `RuntimeNode<K>` discriminated by operator ID, `UnifiedNode` strict built-in union, `DynamicUnifiedNode` for compiler/deserialized/extension boundaries, `OperatorCapabilities` (`acceptsWorldTable`, `borrowsWorldColumn`, `tableRowLimit`, `emitsDivisionWarnings`), parse result types, typed `OperatorDefinition<K>`, and shared runtime helpers (`error`, `getTable`, `sameSchema`, `tableWork`, cache, `retainWorldColumns`). Authored parameter formats and diagnostic codes remain compatible.
2. **Operator modules by responsibility** (`src/core/operators/`):
   - `numeric.ts`: numeric source and parameterless arithmetic/comparison/select definitions, wrapping shared columnar kernels.
   - `tables.ts`: table source/view/column projection and output publication aliases.
   - `table-commands.ts`: all table command IDs with each ID typed to its corresponding `TableCommand` variant, preserving `describeTableCommand`/`applyTableCommand` and division warnings.
   - `generation.ts`: `generator.draw` and `table.generate-column` typed runtime nodes.
   - `relational.ts`: `table.join`, `table.concat`, `table.lookup`, `table.view` as appropriate.
   - `commercial.ts`: `constant`, `lookup`, allocation/grouped-sum aliases (`allocate`, `group.sum`, `allocate.table`, `group.sum.table`).
   Operator modules may import shared kernels/values/contract only. They cannot import UI, transport, graph authoring, or the registry that registers them.
3. **Registry composition** (`src/core/operator-registry.ts`): explicit registry map of all 42 built-in definitions including aliases. Each definition exposes `parseParams(raw)` which validates/normalizes dynamic/deserialized input at the dispatch boundary before typed `infer`/`validate`/`prepare`/`execute` receive the ID’s exact runtime parameter type. Planner/executor in `src/core/unified.ts` bind raw nodes once, reject malformed params with existing diagnostic codes/messages before any kernel, and dispatch through declared capabilities instead of operator-object comparisons. Keep `src/core/unified.ts` exports compatible.
4. **Capabilities and optimization boundaries**: replace the generic world-table allowlist and other operator object checks with `OperatorCapabilities`. Keep exact preview eligibility in `table-preview-execution.ts` and row tiling in `tiled-simulation.ts` conservative and separately tested; do not move form labels or presentation metadata out of `src/ui/operator-catalog.ts`.
5. **Compiler/authoring boundaries**: keep authored command names and serialized parameters unchanged. Update `table-compiler.ts` lowering and engine helpers (`table-preview-execution.ts`, `tiled-simulation.ts`, `ui/table.tsx`) to construct typed/dynamic nodes through the boundary while preserving legacy compatibility and diagnostics.
6. **Conformance suite** (`tests/fixtures/operator-conformance.mjs`, `tests/unit/operator-conformance.test.mjs`): registry-driven fixtures keyed by operator ID, exact set comparison in both directions (fail missing/orphaned entries with ID), positive case per ID, negative case (plan rejection or pre-kernel runtime rejection) per ID, deterministic schema/value/validity/order goldens, input immutability and ownership/borrow checks, single/multi-world and partition/replay checks where applicable, static broadcasting cases where supported, and empty/boundary cases where applicable. Every non-applicable requirement carries an explicit fixture exception reason. Existing unit tests remain and are extended for malformed persisted parameters and exact replay.
7. **Compile-time contract checks** (`tests/types/operator-contract.ts` included by `tsconfig.json`): valid node per families, alias, parameterless operator, parameterless explicit contract; `@ts-expect-error` cases for mixed ID/parameter shapes, missing required params, wrong table command variant, wrong alias shape. Add runtime malformed persisted params cases proving diagnostics precede kernel execution.
8. **D4 dependency guard** in the Node suite: operator modules/contract cannot import UI, transport, graph authoring, or registry/unified planner; registry composition imports definitions/contract only; generic planner consumes registry/capabilities without operator-module imports; compile-time coverage test tracks every built-in ID.
9. **Extension path proof**: use migrated built-in `table.edit-cells` (O1) alongside audited `table.join` (O2) and `table.generate-column` (O3). Report locations that define behavior, register, test, and expose it to users, and document what a new user-facing routine operator requires (editor metadata, compiler mapping or typed pass-through, optional optimization allowlists, no generic planner/worker change unless new capability). Confirm generator parameter editing stays in the Inspector.
10. **Verification**: `yarn typecheck`, focused conformance tests, full `yarn test`, `yarn build`, targeted browser operator/preview/simulation flows; skip bundle sizing and do not commit.
11. **Performance evidence**: add `scripts/benchmark-operators-stage4.mjs` measuring compiler lowering, planning, and kernel execution in isolation against stage-start `1a28be2` (scratch baseline tree), confirm typed dispatch does not decode/copy per row/world, and run a combined authoring → simulation → preview → replay browser journey with elapsed and memory reporting against the pre-architecture baseline where available. Record exact commands, medians/ranges, limits, and open 100× targets in this ledger.

**Generator parameter editing** remains in the Inspector, consistent with the audit, Prompt 2b, and Prompt 3: asset distributions, variable bindings, and source overrides are edited through the existing editor/binding inspector and saved through workspace `saveGenerator`. No separate editing surface is added; the stage’s scope is typed operator lifecycle and conformance.

## Initial implementation record

- **Typed contract** (`src/core/operator-contract.ts`): `OperatorParams` maps all 42 built-in IDs to their exact runtime parameter shape: parameterless numeric/comparison/select operators, numeric `source`, typed table-command variants (`Extract<TableCommand, { kind }>`), `table.join`/`table.concat`/`table.generate-column`, `table.source`/`table.column`/`table.view`, `generator.draw`, constants, lookup/allocation, publication, and aliases. `RuntimeNode<K>`, strict `UnifiedNode`, `DynamicUnifiedNode`, `RuntimeNodeInput`, parse results, capabilities, typed `OperatorDefinition`, and extension operator support live here. Shared schema/table helpers (`error`, `getTable`, `sameSchema`, `schemaForTable`, `tableWork`, `retainWorldColumns`, caches) moved out of `unified.ts`.
- **Operator modules** (`src/core/operators/`): `numeric.ts` (numeric source + parameterless arithmetic/comparison/select via shared columnar kernels), `tables.ts` (table source/view/projection), `table-commands.ts` (14 `TableCommand` IDs with per-kind parse/validate/infer/execute), `generation.ts` (`generator.draw`, `table.generate-column`), `relational.ts` (`table.join`, `table.concat`, `table.lookup`), and `commercial.ts` (`constant`, lookup, allocation/group-sum aliases, table allocation aliases, publication aliases). Parsers validate/construct the typed runtime parameters at the plan boundary; handlers use typed params without catch-all bags or non-null assertions. Diagnostic codes/messages, authored command shapes, generated addresses, and engine behavior remain compatible.
- **Registry and planner** (`src/core/operator-registry.ts`, `src/core/unified.ts`): explicit registry composition of all definitions; `unified.ts` keeps planning/execution and compatibility exports, binds raw nodes once through `parseParams`, and dispatches typed definitions. Generic planner operator-object comparisons were replaced by capabilities: `acceptsWorldTable`, `borrowsWorldColumn`, `tableRowLimit` (predicts output rows for generate-column/concat before execution), and `divisionWarnings` (let calculate-column select its warning column). Exact-preview eligibility (`table-preview-execution.ts`) and row-tiling eligibility (`tiled-simulation.ts`) remain separate conservative allowlists/proofs. `src/compiler/table-compiler.ts`, `src/model/table-graph.ts`, and `src/services/table-preview-execution.ts` were adjusted for typed/dynamic node boundaries without changing serialized formats.
- **Conformance gate**: `tests/fixtures/operator-conformance.mjs` defines one fixture per registry ID with fresh factories, independent expected values/schemas, positive output assertions, negative plan/execution cases, malformed-param rejection, input immutability snapshots, determinism checks, ownership checks, 5-world single/partition replay, static broadcast cases where supported (explicit reasons otherwise), and empty/boundary cases. `tests/unit/operator-conformance.test.mjs` runs the gate automatically through `yarn test` (`tests/unit/*.test.mjs`), checks registry/fixture ID equality in both directions (missing/orphan reporting), and includes the D4 dependency test. `tests/types/operator-contract.ts` adds compile-time valid/invalid cases and a `Record<OperatorId, true>` coverage ledger checked by `yarn typecheck`.
- **Extension path proof**: `table.edit-cells` (O1 audited operator) defines behavior in `src/core/operators/table-commands.ts` (`tableCommandDefinition('edit-cells')`) using the shared kernel `src/model/table.ts` (`describeTableCommand`, `applyTableCommand`, `cellEditProblem`) and runtime contract `src/core/operator-contract.ts`; it is registered by `src/core/operator-registry.ts`; tested by the `table.edit-cells` conformance fixture (including generated sibling world columns surviving invariant cell edits), existing `tests/unit/table-graph.test.mjs` / `table.test.mjs` assertions, and browser `table-graph`/`workspace` flows; exposed to users through `src/ui/operator-catalog.ts` (`table.edit-cells` entry/icon) and the table Edit cells batch flow, with compiler lowering in `src/compiler/table-compiler.ts` (`lowerTableCommand`) and workspace action routing. A new **user-facing routine operator** needs: (a) a typed definition module registered in `src/core/operator-registry.ts` with parse/validate/infer/prepare/execute and capabilities; (b) a conformance fixture and compile-time coverage entry; (c) UI editor/form metadata in `src/ui/operator-catalog.ts`/Inspector/toolbar (presentation stays at the UI boundary); (d) a compiler mapping in `src/compiler/table-compiler.ts` only when its authored/persisted format differs from its runtime params (ordinary program nodes pass typed params through the plan boundary automatically); (e) optional preview/tiling allowlist entries in `table-preview-execution.ts`/`tiled-simulation.ts` only to opt into those optimizations (correct fallback works without them). No generic planner or worker change is required unless the operator adds a new engine capability, in which case add one explicit capability field/contract check. **Generator parameter editing** remains in the Inspector through the existing generator editor/binding inspector and `saveGenerator` workspace action; no separate surface was added.

## Completion ledger

- [x] Operator definitions organized by responsibility with typed runtime parameter contracts for all 42 IDs including aliases
- [x] Generic planner object checks replaced by semantic capabilities; preview/tiling eligibility kept conservative and separately tested
- [x] Registry-driven Node conformance suite runs through `yarn test`; every ID has positive, negative, malformed-input, replay/immutability/ownership checks; missing/orphan entries fail
- [x] Compile-time contract cases added and checked by TypeScript; typed coverage tracked for every ID
- [x] D4 dependency guard added and passing
- [x] Migrated operator extension path documented (`table.edit-cells`; O2 `table.join`, O3 `table.generate-column` retained)
- [x] TypeScript, complete Node suite, production build, and targeted browser verification passed
- [x] Isolated lowering/planning/kernel and cumulative browser journey performance recorded; open targets reported honestly
- [x] No commit, no subsequent prompt, no bundle sizing; unrelated work preserved

## Regression updates and replay evidence

- Existing 134 Node tests remain green after migrating definitions to typed modules; conformance adds 44 tests (registry/coverage check, 42 per-ID cases, D4 guard) for **178 total passed**.
- Existing exact replay paths (table lineage, generated columns, joins, concat, simulation batches, worker preview/replay) were preserved. The conformance runner compares each ID's full 5-world output against each single-world run and three partition batches (`2,2,1`, including a short final batch), checks repeat execution determinism, and verifies inputs are byte-for-byte unchanged (schemas, values, validity, row-index maps, ownership).
- Conformance fixtures explicitly cover input/output ownership: e.g. `source`/`publish`/`consume` inherited; arithmetic/allocate/lookup/generate-column/join/concat produced; `table.column` projection asserts generated world-column buffer reuse; `table.edit-cells` asserts generated sibling world columns survive invariant cell edits. `tests/unit/operator-conformance.test.mjs` also runs a malformed parameter probe for every ID and proves failed plans/executions publish no outputs.
- Browser replay evidence: the 44-test Chromium run includes table-transform replay/join refresh, generated-column replay, simulation batch/replay, world-preview parity/oversized recovery/delayed replies, and captured replay after draft edits; the combined journey script verifies rendered values after each phase, including the captured replay restoring the completed run's quota cell after a later draft edit.

## Initial verification

Commands run (Chromium via installed `chromium_headless_shell-1234`):

```sh
codegraph status
codegraph sync
codegraph explore "unified operator registry table.generate-column table.join"
yarn typecheck
yarn test
yarn build
CHROME_BIN='<chromium_headless_shell-1234>/chrome-headless-shell-mac-arm64/chrome-headless-shell' \
  yarn test:browser tests/browser/{table-transforms,generated-column-0e,group-by-06,add-columns-06,concat-0e,simulation-07,world-preview-0e,commercial-0a,variables-0e,operator-inspector-0a,table-graph,grid-operations-06}.spec.ts --workers=1
```

Results: `yarn typecheck` passed (including negative compile-time cases in `tests/types/operator-contract.ts` and all existing types); `yarn test` passed **178/178**; `yarn build` passed; Chromium targeted browser suite passed **44/44**. Bundle sizing was skipped as instructed. No files or unrelated work were removed; the repository’s pre-existing unrelated benchmark commit/files were left intact.

## Registry coverage by ID

The keyed production registry requires a matching typed definition for each of the following 42 IDs. The Node suite checks exact fixture-to-registry parity. `tests/types/operator-contract.ts` exercises representative positive and negative cases.

- Numeric/parameterless & source (12): `source`, `add`, `subtract`, `multiply`, `divide`, `max`, `gt`, `gte`, `lt`, `lte`, `eq`, `select`
- Table inputs/views (3): `table.source`, `table.column`, `table.view`
- Generation (2): `generator.draw`, `table.generate-column`
- Relational (3): `table.join`, `table.concat`, `table.lookup`
- Commercial/allocation/publication/aliases (8): `constant`, `lookup`, `allocate`, `group.sum`, `allocate.table`, `group.sum.table`, `publish`, `consume`
- Table commands (14): `table.range`, `table.resize`, `table.edit-cells`, `table.add-row`, `table.remove-row`, `table.select`, `table.filter`, `table.sort-rows`, `table.group-by`, `table.add-column`, `table.calculate-column`, `table.rename-column`, `table.remove-column`, `table.change-type`

Total 42/42 IDs have a positive case, at least one negative case, malformed runtime input rejection before kernel execution, schema/output golden, ownership/immutability/determinism checks, and world/partition replay checks. Static broadcast checks run for numeric arithmetic/comparison/select and allocation-style compositions that support it; non-column/table-only operators carry explicit exception reasons in their fixtures. Empty/boundary cases are present for every ID or documented where not meaningful.

## Initial performance measurements

### Isolated operator work (stage-start `1a28be2`, production also unchanged in `187b5aa`)

Workload: 2,000-row typed table, 8-node mixed table/numeric plan; lowering calls 70,000 `lowerTableCommand` conversions per sample; planning runs 101 `planUnified` calls per sample; kernel runs one `executeUnified` over 2,000 rows; 9 trials per fresh process; 3 fresh processes per variant; Node v26.7.0. Baseline source extracted with `git archive 1a28be2 src`. Command:

```sh
git archive 1a28be2 src | tar -x -C /tmp/stage4-baseline-1a28be2
OPERATOR_BENCH_VARIANT=candidate node --experimental-strip-types scripts/benchmark-operators-stage4.mjs
OPERATOR_BENCH_BASELINE=/tmp/stage4-baseline-1a28be2/src OPERATOR_BENCH_VARIANT=baseline node --experimental-strip-types scripts/benchmark-operators-stage4.mjs
```

| Phase | Baseline median (range) | Candidate median (range) | Baseline ÷ candidate |
| --- | ---: | ---: | ---: |
| Compiler lowering (70,000 nodes) | 1.0049 ms (0.9847–1.0160) | 1.0335 ms (1.0056–1.0425) | 0.972× |
| Planning (101 plans) | 4.6494 ms (4.5930–4.6662) | 4.5878 ms (4.5692–4.6387) | 1.013× |
| Kernel execution (2,000 rows) | 2.0313 ms (1.8797–2.0321) | 1.8580 ms (1.8266–2.2096) | 1.093× |

Output parity: both variants produced identical value and validity arrays (values 16,000 bytes, validity 2,000 bytes); combined-mode parity checked explicit equality. Parsing/typed dispatch happens once per node at plan binding, not per row/world; kernel output buffer sizes and values match and no extra per-row/world decode/copy appears. Differences are within trial variation / small microbenchmark effects; the typed boundary is performance-neutral within measurement noise (~3% lowering, ~1% planning, kernel overlapping ranges). Process high-water RSS: candidate [118,720; 117,040; 116,048] KiB vs baseline [120,944; 125,360; 121,712] KiB (cumulative per-process high-water marks, not isolated step deltas).

### Initial browser journey against pre-architecture `d4a6c1c`

Command: build baseline `d4a6c1c` in a scratch archive, then run `scripts/measure-browser-journey-stage4.mjs` 5 fresh Browser processes each for candidate and baseline with:

```sh
git archive d4a6c1c | tar -x -C /tmp/stage4-baseline-d4a6c1c
ln -s "$PWD/node_modules" /tmp/stage4-baseline-d4a6c1c/node_modules
(cd /tmp/stage4-baseline-d4a6c1c && ./node_modules/.bin/vite build)
CHROME_BIN='<chromium_headless_shell-1234>/chrome-headless-shell-mac-arm64/chrome-headless-shell' \
  node scripts/measure-browser-journey-stage4.mjs
JOURNEY_ROOT=/tmp/stage4-baseline-d4a6c1c CHROME_BIN='<chromium_headless_shell-1234>/chrome-headless-shell-mac-arm64/chrome-headless-shell' \
  node scripts/measure-browser-journey-stage4.mjs
```

Journey: load synthetic sample → import notes CSV → create join → edit sample cell batch → edit notes and refresh join in place → generate Draw column → run 3-world/2-batch simulation → rendered completed preview (world 3) → draft edit and rendered captured replay. Phase timings (median ms, range in parentheses; includes Playwright interaction overhead):

| Phase | `d4a6c1c` baseline | Candidate |
| --- | ---: | ---: |
| Open project | 129 (117–162) | 124 (121–180) |
| Import table | 142 (134–144) | 141 (122–152) |
| Join setup | 144 (143–150) | 145 (144–151) |
| Workspace edit | 133 (132–136) | 134 (132–136) |
| Join refresh | 335 (333–336) | 336 (334–338) |
| Generate column | 122 (121–123) | 121 (119–121) |
| Simulation to rendered completion | 86 (83–87) | 86 (84–87) |
| Preview to rendered world | 177 (174–191) | 176 (174–179) |
| Captured replay to rendered | 375 (372–379) | 374 (370–378) |
| **Total journey** | **1678 (1669–1714)** | **1674 (1656–1751)** |

Summed peak RSS for Chromium PIDs reported by CDP, sampled during the journey with a 15 ms delay between polls, was **375,648 KiB** (374,736–376,384) at baseline and **376,640 KiB** (374,560–377,376) in the candidate, a **0.997×** baseline-to-candidate ratio. Renderer retained JS heap after forced GC (KiB) was 481 for both at start, 5799 vs 5842 after authoring, 5435 vs 5514 after simulation, 6157 vs 6227 after preview, and 6439 vs 6540 at the end. Captured replay and join refresh were the longest phases. The harness timed UI actions through visible results and did not profile their internal costs.

Cumulative 100× speed and peak-memory targets remain open: this stage is performance-neutral within trial variation (candidate total ~0.2% faster, peak browser RSS ~0.3% higher, renderer heap ~1.7% higher), and the isolated typed dispatch introduces no measurable per-row/world penalty. No reproducible regression was observed outside trial variation; the large whole-path speedup target is not achieved by this refactor and carries forward.

## Independent review

- Malformed `table.source` schemas, table command payloads such as non-text range values and column labels, invalid resolved generators, and malformed publication metadata now produce diagnostics at planning or binding. A legacy bound `table.source` still lowers to a view and ignores its stored source metadata. The review added cases with valid input dependencies and verified that the executor stops before source preparation on diagnostic plans.
- The registry now requires a definition keyed by every built-in ID, with handlers typed for that key. The generic planner checks registry identity and binds parsed parameters at one dispatch boundary. Typed extensions get their own parameter contract. Numeric dispatch reuses the bound node, and table warning reporting and row-limit predictions live with their operator definitions. Exact preview and row tiling remain separately gated.
- The suite now checks the ID actually executed, expects the diagnostic code and location for malformed input, compares pooled and unpooled outputs across `2,2,1` partitions, and checks authored input immutability. The Edit cells fixture swaps business keys and checks identity of borrowed generated buffers. D4 checks the registry import boundary, direct type and runtime operator edges, and transitive runtime imports. The production review removed the test-facing definition array and found no test-only hooks or imports in the resulting production changes.
- To extend `table.edit-cells`, use the matching `TableCommand` variant and the registry definition in `src/core/operators/table-commands.ts`. The table model owns edit validation and recalculation. `src/core/operator-registry.ts` composes the definition and `tests/fixtures/operator-conformance.mjs` exercises the registered ID. The table workspace owns the Edit cells flow and the UI catalog owns its presentation. A new authored shape may require compiler lowering. Exact preview and row tiling require their own eligibility checks when an operator opts in.

The independent review ran typecheck, the production build, 144 affected Node tests, and 44 affected Chromium tests. The focused Node selection was:

```sh
node --experimental-strip-types --test \
  tests/unit/{operator-conformance,unified,columnar,table-graph,join-boundary,join-generated,generated-column,concat-0e,calculated-column,group-by,allocation-0a,simulation,worker-boundary,workspace-actions,variables}.test.mjs
```

The Chromium selection is listed under [initial verification](#initial-verification). Browser checks covered committed transforms, generated and commercial outputs, exact preview, tiling, and captured replay. The review did not run unrelated suites or bundle sizing.

### Reviewed isolated measurements

The review reproduced a slowdown in the 2,000-row mixed execution fixture, with medians of 1.820 ms at stage start and 2.109 ms before the fix. CPU samples concentrated in table validation, materialization, and schema checks. Fixed-shape table outputs now verify layout and ordered row keys directly, which avoids building a separate row-key array solely for the comparison. Dynamic and pooled execution continue through their existing schema paths.

Five fresh Node processes per build ran nine measured iterations each using `scripts/benchmark-operators-stage4.mjs` and the `1a28be2` scratch source tree. The updated harness loads only the measured build in each variant process, checks lowering parity outside the timed loop, and checks values and validity after each timed execution. A separate paired run verified exact baseline/candidate values and validity. Output buffers were 16,000 bytes for values and 2,000 bytes for validity in both builds.

| Metric | `1a28be2` median (range) | Reviewed candidate median (range) | Baseline ÷ candidate |
| --- | ---: | ---: | ---: |
| Lower 70,000 nodes | 1.335 ms (1.295–1.366) | 1.346 ms (1.281–1.376) | 0.992× |
| Plan 101 graphs | 4.560 ms (4.413–4.680) | 4.748 ms (4.593–4.883) | 0.960× |
| Execute the 2,000-row graph | 1.807 ms (1.763–1.844) | 1.828 ms (1.775–1.861) | 0.988× |
| Node process high-water RSS | 118,784 KiB (117,920–120,528) | 116,256 KiB (114,608–118,432) | 1.022× |

Ranges summarize the medians of the five processes for elapsed time. The RSS peak covers the process across all phases. Per-phase peak memory and separate cold runs were unmeasured.

### Reviewed browser measurements

The browser harness now edits the join source before creating the join, uses a fixed generated value, and checks all three rendered rows in completed preview and captured replay after a later draft edit. Five fresh Chromium processes per build ran the same fixture against `d4a6c1c`. The command uses the scratch baseline build above and alternates `JOURNEY_ROOT=<baseline>` and the default workspace with `node scripts/measure-browser-journey-stage4.mjs`. The revised workload and verification steps make these timings a separate comparison from the initial run.

| Metric | `d4a6c1c` median (range) | Reviewed candidate median (range) | Baseline ÷ candidate |
| --- | ---: | ---: | ---: |
| Total journey | 1809 ms (1800–1833) | 1802 ms (1764–1814) | 1.004× |
| Sampled summed Chromium peak RSS | 374,352 KiB (373,920–376,096) | 375,296 KiB (374,576–376,608) | 0.997× |
| Renderer heap after final forced GC | 6614 KiB (6584–6672) | 6778 KiB (6762–6801) | 0.976× |

Median phase timings in milliseconds, baseline → candidate, were open project 154 → 133, import 133 → 135, edit source 185 → 187, join setup 133 → 134, join refresh 336 → 336, Generate column 121 → 121, simulation 87 → 86, preview 205 → 203, and captured replay 426 → 418. The total includes Playwright interactions and heap sampling. Summed RSS can count shared pages more than once, and discrete polling can miss peaks. Dedicated worker peak and individual phase memory were unmeasured in this journey. Captured replay and join refresh were the longest measured phases. Retained renderer heap grew by 164 KiB in the cumulative median comparison. The 100× elapsed-time and whole-path peak-memory targets remain open.

A second five-pair browser comparison used the exact stage-start checkout, `187b5aa`, built in a separate scratch directory and selected with `JOURNEY_ROOT`. Production source in that revision matches `1a28be2`. The reviewed candidate's retained renderer heap was 29 KiB higher at the median, with overlapping ranges. All 20 measured journeys passed the same rendered-value and replay checks.

| Metric | `187b5aa` median (range) | Reviewed candidate median (range) | Baseline ÷ candidate |
| --- | ---: | ---: | ---: |
| Total journey | 1815 ms (1798–1823) | 1804 ms (1794–1853) | 1.006× |
| Sampled summed Chromium peak RSS | 375,168 KiB (374,144–375,728) | 375,776 KiB (374,640–377,136) | 0.998× |
| Renderer heap after final forced GC | 6751 KiB (6667–6775) | 6780 KiB (6693–6806) | 0.996× |
