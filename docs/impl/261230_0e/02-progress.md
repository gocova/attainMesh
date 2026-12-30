# Prompt 2 progress: revision history and compilation

The Join architecture is implemented and independently verified. The 5,000-row warm payload-only preflight exceeded the 100× speed target in isolation. Full Inspector time and sampled browser RSS were essentially unchanged. The remaining speed and memory targets stay open. See the [independent review](#independent-review).

## Implementation plan

Starting revision: `cd9868d`. Preserve the existing working tree and Prompt 1 behavior. Cumulative baseline: `d4a6c1c` where equivalent workloads can be run. Use Yarn and the existing CodeGraph index; do not run bundle sizing, commit, or implement Prompt 2b.

1. Inspect J1–J3, D2, O2, the runtime parameter contract, join UI and kernel, graph/compilation dependencies, and existing tests. Record reproducible starting measurements before optimization.
2. Separate authored revision data and queries from compilation and executor orchestration, decouple authored types from runtime types, and introduce the join-specific typed runtime parameters without changing saved definitions or legacy reads.
3. Extract shared authoring execution and publication contracts for new commands and in-place join updates, preserving explicit intents, stable identities, atomic refresh and pinned inputs. Centralize command copying and equality.
4. Add Node-callable bounded join preflight with shared layout/topology and structured diagnostics; route the inspector and stale-save handling through the application boundary.
5. Add D2 and migrated D4 dependency checks and focused fixtures for join order/identities, generated validity, stale saves, cycles, atomic refresh, replay and legacy visibility. Run typecheck, relevant Node suite and existing browser join flows.
6. Measure isolated preflight, compilation, materialization and dependent refresh, plus the real inspector preview-to-rendered-Apply flow with generated payload and multiple dependents. Record cold/warm sample boundaries, parity, time and available memory; report unavailable measurements and gaps against the 100× target honestly.

## Completion ledger

- [x] Revision and compiler boundaries, typed join parameters, shared authoring transactions
- [x] Join preflight, topology reuse and stale-save guard
- [x] D2/D4 checks and Node acceptance fixtures (scope limitations recorded below)
- [x] Typecheck, Node suite, browser join flow and replay evidence
- [x] Isolated and browser timing evidence recorded; 100× and whole-path peak memory remain open
- [x] Contracts and limitations recorded for Prompt 2b

## Workload and measurement boundaries

Before modifying the implementation, identify reproducible join fixtures with duplicate and unmatched keys, a generated right-hand payload and multiple dependent revisions. Measure preview, lineage compilation, materialization and join refresh independently, with the setup excluded for warm cases and separately reported for cold cases. Measure the UI interval from inspector preview request through Apply and verified rendered output. Capture process peak RSS or heap where possible, and mark whole-browser process memory unmeasured if unavailable. Use fixed inputs and parity assertions. Record raw commands, samples, runtime and ratios as evidence is collected.

## Incoming implementation status

Implementation and verification are recorded below. Performance targets remain open.

## Starting measurement

At `cd9868d`, Node v26.7.0, `node --experimental-strip-types scripts/benchmark-join-stage2.mjs` (1,000 left and right rows, duplicate right keys, generated right payload, two dependent revisions; one cold and seven warm invocations in one process): preflight median 0.302 ms (0.290–0.444), lineage compilation 0.023 ms (0.021–0.031), materialization 0.853 ms (0.660–1.097), refresh 3.224 ms (2.715–4.767). Cold measurements were 0.316, 0.097, 1.071 and 5.076 ms respectively. Process high-water RSS at each sequential stage was 117.9, 118.0, 118.8 and 129.2 MB; these are cumulative process peaks, not isolated deltas. Fixed row counts, row identity, two dependent edges, and generated captured replay are checked. The benchmark excludes fixture setup from the cold operation. Browser baseline and cross-revision cumulative comparisons remain to be established.

## Implementation and verification ledger

- [x] Revision storage and queries are in `src/model/table-history.ts`; compilation is in `src/compiler/table-compiler.ts`. Existing `table-graph.ts` exports remain as compatibility shims; live compiler consumers now import the compiler. Authored parameter types no longer derive from `UnifiedNode`; axis and schema values are shared in `model/value-schema.ts`. The dynamic registry checks a join's ID and command before dispatching to the `JoinRuntimeNode` handler. Typecheck fixtures reject a missing parameter, wrong command and wrong ID. Other operators retain the existing dynamic contract for Prompt 4.
- [x] Command commits and in-place updates share source collection, generation binding, planning, execution and diagnostic extraction. Join command copying and equality are shared. New commands create sibling history; an in-place update retains node/revision IDs and publishes the complete affected set only after successful execution. A row-indexed right-side join map supplies topology and appended-column mapping to execution without recomputing the layout.
- [x] The inspector calls `application/join-preflight.ts`: preview is structural, limited to five rows, and returns match counts or a structured diagnostic. World payload remains execution's responsibility. `application/join.ts` rejects a save if its observed draft object is no longer current; unchanged and rejected saves do not publish. This is deliberately conservative and assumes immutable drafts. The existing inspector remains the proposed place for generator parameter editing.
- [x] `yarn typecheck` passed; `yarn test` passed 107 tests. New fixtures cover bounded preflight, exact duplicate/unmatched ordering and identity, input immutability, malformed join parameters, no-op and stale saves, cycle rejection and failed dependent refresh. Existing tests cover generated world values and validity, captured replay, pinned right revisions and downstream concat, refreshed IDs and legacy key visibility. D1 covers both new application entry points; D2 checks authored module import edges and transitive core-module imports, including type imports and re-exports; the focused D4 guard follows the inspector's UI-local imports and requires the application preflight edge. The D2 guard is scoped to these migrated boundaries, not a general type-aware proof of every symbol reachable through shared model modules.
- [x] `yarn build` passed. Playwright passed the existing composite join/branch/cycle flow and legacy hidden-group-key flow, plus the generated-right-payload/two-dependent inspector timing flow. Existing Node `join-generated.test.mjs` compares generated buffers and validity in batched and captured single-world replay, and graph/concat tests compare captured lineage replay to materialized revisions.
- [ ] The incoming implementation established no 100× result. Its isolated RSS figures below are cumulative process high-water marks. The independent review adds fresh-process comparisons and browser process sampling.

## Incoming performance comparisons

Command: `node --experimental-strip-types scripts/benchmark-join-stage2.mjs`; set `JOIN_BENCH_ROWS=5000` for the larger case. The same script ran from archived `cd9868d` (stage start), archived `d4a6c1c` (cumulative baseline), and the uncommitted candidate. Node v26.7.0 on the same machine; one first invocation and seven subsequent invocations in one process per configuration. Fixture setup is excluded from the listed operation times; a separate single 5,000-row setup sample was 74.0 ms at stage start, 61.6 ms at cumulative baseline and 60.6 ms candidate. The fixture has duplicate and unmatched keys, a generated right-hand column and two dependent revisions. It checks row counts, stable row identity, generated replay validity and dependent edges. All measurements are milliseconds, median (warm range). Ratios are baseline ÷ candidate; RSS is whole-process high-water MB at the end of that sequential case, including setup and earlier cases.

| Rows / scope | Stage start | Candidate | Stage time ratio | Cumulative baseline | Cumulative time ratio | Stage RSS → candidate RSS / ratio | Cumulative RSS → candidate RSS / ratio |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1,000 preflight | 0.300 (0.286–0.429) | 0.397 (0.366–0.565) | 0.76× | 0.294 | 0.74× | 119.8 → 110.0 / 1.09× | 109.7 → 110.0 / 1.00× |
| 1,000 compile | 0.021 (0.020–0.035) | 0.050 (0.020–0.129) | 0.42× | 0.024 | 0.48× | 119.9 → 110.2 / 1.09× | 109.9 → 110.2 / 1.00× |
| 1,000 materialize | 0.939 (0.742–1.267) | 0.874 (0.677–1.042) | 1.07× | 0.832 | 0.95× | 120.6 → 111.9 / 1.08× | 110.6 → 111.9 / 0.99× |
| 1,000 refresh | 2.996 (2.564–4.424) | 2.872 (2.655–3.751) | 1.04× | 2.519 | 0.88× | 130.6 → 120.9 / 1.08× | 119.3 → 120.9 / 0.99× |
| 5,000 preflight | 1.706 (1.589–2.130) | 1.488 (1.268–1.712) | 1.15× | 1.666 | 1.12× | 144.1 → 132.6 / 1.09× | 152.1 → 132.6 / 1.15× |
| 5,000 compile | 0.066 (0.058–0.071) | 0.072 (0.071–0.089) | 0.92× | 0.066 | 0.92× | 144.9 → 142.4 / 1.02× | 152.9 → 142.4 / 1.07× |
| 5,000 materialize | 4.384 (3.649–4.764) | 3.816 (2.994–4.022) | 1.15× | 4.389 | 1.15× | 155.3 → 153.6 / 1.01× | 164.1 → 153.6 / 1.07× |
| 5,000 refresh | 11.189 (10.593–12.586) | 11.550 (9.934–13.690) | 0.97× | 11.391 | 0.99× | 207.1 → 201.8 / 1.03× | 213.7 → 201.8 / 1.06× |

Cold operation samples at 1,000 rows were stage/candidate 0.347/0.466, 0.088/0.103, 1.033/0.999 and 4.377/3.944 ms; at 5,000 rows 1.899/2.417, 0.149/0.147, 4.290/3.645 and 15.465/14.140 ms, respectively. Cold figures exclude the separately reported setup and therefore are not cold end-to-end measurements. Three additional paired fresh-process 1,000-row trials gave compile medians 0.020–0.023 ms at stage start and 0.021–0.025 ms candidate, and preflight 0.303–0.334 vs 0.325–0.347 ms. The first candidate compile sample was an outlier; preflight overhead remains worth profiling rather than claiming a resolved regression. No isolated peak-allocation sampler was available.

Browser command: `CHROME_BIN='<installed chromium_headless_shell-1234>/chrome-headless-shell' yarn test:browser tests/browser/join-stage2-benchmark.spec.ts`. Identical production preview builds, single Playwright worker, same Chromium and fixture: toggle an inspector preview, Apply, select the second dependent, and assert rendered output. One cold plus five warm iterations: stage start 106 ms cold, 107 ms median (105–107); candidate 106 ms cold, 106 ms median (104–107); cumulative baseline 107 ms cold, 107 ms median (106–108). Stage and cumulative time ratios are both 1.01×. This browser workload uses the two-row sample and includes Playwright interaction overhead, not project creation, worker startup or full-process memory. Repeated full-path process-memory sampling and larger browser fixtures remain open. A final parallel regression run also passed and measured 105 ms warm median, which is not used as the comparable single-worker number.

## Independent review

- The existing Join editor now keeps the draft, input choices, and configuration it observed when it opened. Updating a table name while the editor is open retains the user's settings. Apply rejects the stale in-place edit. Cancel and reopen loads the latest draft. The browser test verifies this path, then applies against the new draft and checks the original branch and cycle behavior.
- An untouched reopened Join keeps its authored column order so Apply can return the original draft. A valid save can repair incomplete legacy Join settings under the same input IDs. A serialized-graph fixture checks that the compiler lowers the saved command and both pinned node IDs. Transaction assertions cover immutable inputs and outputs, stable descendant IDs, and failed refresh with unchanged heads and diagnostics.
- Single-column joins index typed scalar keys directly. Composite keys retain the existing encoding. The preview counts the whole output and stores topology for up to five displayed rows. The Inspector reuses that topology when only the payload selection changes. Changing the input materialization or match rules rebuilds it. Preview and execution share layout and row-identity rules. Tests verify the cap on a result larger than five rows, exact duplicate and unmatched ordering, key collisions, and cache invalidation.
- The D2 guard checks authored-module imports, including type imports, and follows runtime dependencies for forbidden graph and compiler edges. The focused D4 guard verifies the Inspector route through application preflight. The review found no test-only code in the changed production paths. Browser RSS instrumentation, test fixtures, and compile-time negative cases live under `tests/`.
- `yarn typecheck`, `yarn build`, 61 affected Node tests, and nine targeted Chromium checks passed. The browser benchmark also verifies the two generated values and the unmatched blank in a real worker-backed preview. That replay check follows the timed Inspector loop.

```sh
node --experimental-strip-types --test tests/unit/{join-boundary,join-generated,table-graph,concat-0e,workspace-actions,unified,simulation,calculated-column,group-by,generated-column}.test.mjs
yarn test:browser table-transforms.spec.ts join-stage2-benchmark.spec.ts world-preview-0e.spec.ts table-graph.spec.ts --workers=1 --grep 'resize warns|join requires|join and resize|table and node names|join inspector preview|draft and completed pages|a tiled run|Edit cells stages|staging and applying a sparse edit'
```

### Reviewed Node measurements

The [Join benchmark](../../../scripts/benchmark-join-stage2.mjs) ran on Node v26.7.0 with the same fixtures in `cd9868d` at stage start, `d4a6c1c` for the cumulative baseline, and the reviewed worktree. Use `JOIN_BENCH_ROWS=1000` or `5000` and `JOIN_BENCH_CASE` of `preflight`, `preflight-payload-toggle`, `compile`, `materialize`, or `refresh`. Run each case three times in fresh processes. A payload toggle changes only the selected right-hand output columns. The first invocation prepares a sample, and the next seven alternate the payload within that session. Standalone preflight uses a fresh session for every invocation.

```sh
JOIN_BENCH_ROWS=5000 JOIN_BENCH_CASE=preflight-payload-toggle node --experimental-strip-types scripts/benchmark-join-stage2.mjs
```

Three-value columns list stage start, cumulative baseline, and review. Ratios are each baseline divided by review. Warm time is the median of three process medians. The first call follows fixture setup. Median setup was 16.4 / 16.5 / 15.9 ms at 1,000 rows and 52.5 / 52.1 / 48.9 ms at 5,000 rows. Peak RSS uses the process high-water mark after the timed operation and includes setup and retained input. Incremental allocation peaks were outside that measurement.

| Rows and step | Warm ms | Warm ratios | First-call ms | Peak RSS MiB | RSS ratios |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1,000 standalone preflight | 0.29404 / 0.30658 / 0.06458 | 4.55× / 4.75× | 0.437 / 0.473 / 0.150 | 110.5 / 108.6 / 105.0 | 1.05× / 1.03× |
| 1,000 payload toggle | 0.33800 / 0.33400 / 0.00383 | 88.16× / 87.12× | 0.431 / 0.432 / 0.154 | 106.7 / 107.6 / 108.8 | 0.98× / 0.99× |
| 1,000 compile | 0.02117 / 0.02183 / 0.02154 | 0.98× / 1.01× | 0.078 / 0.079 / 0.078 | 107.2 / 108.7 / 104.7 | 1.02× / 1.04× |
| 1,000 materialize | 0.84587 / 0.84271 / 0.65550 | 1.29× / 1.29× | 0.855 / 0.822 / 0.560 | 108.9 / 108.3 / 108.2 | 1.01× / 1.00× |
| 1,000 refresh | 2.91321 / 2.88483 / 2.75808 | 1.06× / 1.05× | 3.567 / 3.482 / 3.011 | 117.7 / 118.6 / 117.9 | 1.00× / 1.01× |
| 5,000 standalone preflight | 1.79379 / 1.83729 / 0.41125 | 4.36× / 4.47× | 1.859 / 1.984 / 0.496 | 142.3 / 144.6 / 127.0 | 1.12× / 1.14× |
| 5,000 payload toggle | 1.87654 / 1.83850 / 0.00421 | 445.95× / 436.91× | 1.979 / 1.977 / 0.588 | 143.0 / 141.4 / 123.0 | 1.16× / 1.15× |
| 5,000 compile | 0.06717 / 0.06663 / 0.06558 | 1.02× / 1.02× | 0.129 / 0.131 / 0.125 | 124.2 / 125.0 / 122.8 | 1.01× / 1.02× |
| 5,000 materialize | 4.55325 / 4.51029 / 2.81075 | 1.62× / 1.60× | 4.336 / 4.392 / 2.636 | 150.5 / 149.3 / 147.5 | 1.02× / 1.01× |
| 5,000 refresh | 11.50808 / 11.69537 / 9.98867 | 1.15× / 1.17× | 14.631 / 14.542 / 12.174 | 191.5 / 194.6 / 180.2 | 1.06× / 1.08× |

At 5,000 rows the warm payload-toggle process medians spanned 1.820–1.886 ms at stage start, 1.812–1.886 ms at the cumulative baseline, and 0.00421–0.00437 ms in review. Compile times overlapped across variants. Dependent refresh remains the largest measured Node operation.

### Reviewed browser measurements

The same two-row fixture, production builds, and installed Chromium for Testing were used for the three variants. Each timing run has one first toggle and five subsequent toggles. The interval starts at the payload checkbox change and ends with verified grid rendering from the second dependent. The fixture setup and the separate worker replay assertion occur outside the timed interval.

```sh
yarn test:browser tests/browser/join-stage2-benchmark.spec.ts --workers=1
JOIN_BENCH_RSS=1 yarn test:browser tests/browser/join-stage2-benchmark.spec.ts --workers=1 --repeat-each=3
```

The separate memory pass sampled the RSS of Chromium processes reported by CDP using `ps`, with a 15 ms delay between samples. It covered the six edits, including reopening the Inspector and rendering the dependent. Median sampled process-total peaks were 724.7 MiB at stage start, 723.7 MiB at the cumulative baseline, and 723.4 MiB after review. Both ratios round to 1.00×. Each of three fresh sessions per version supplied 30–31 samples. Summing RSS can count shared pages more than once, and polling can miss brief peaks. The larger browser workload and incremental renderer and worker peaks remain open.

## Handoff to Prompt 2b

`executeAuthoring` is the shared pre-publication planning and execution contract. Callers prepare definitions and sources and publish only after checking `failure`. `lowerTableCommand` lowers the Join's typed parameters. `saveJoin(current, observed, ...)` returns unchanged, rejected, or committed using the observed draft captured when the Inspector opens. The shell still reconciles selection and invalidates runs. Prompt 2b should unify those publication effects with its other workspace actions and use explicit freshness preconditions if it replaces the conservative whole-draft identity check. Keep history queries independent of compiler orchestration and preserve captured replay. For performance, profile descendant materialization and revision publication on larger fixtures, then measure a larger browser flow with separately attributed renderer and worker memory.
