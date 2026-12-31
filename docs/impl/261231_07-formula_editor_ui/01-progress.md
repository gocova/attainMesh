# Prompt 01 progress · Build the compact token canvas

[Prompt 01 source](01-compact-token-canvas.md) · [Formula editor UI](README.md)

Implemented and independently reviewed against `c5be09d`. The working tree contains
Prompt 01. Prompts 02 and 03 remain proposed.

## Implementation and review

- The Calculated column Inspector shows compact symbolic token rows, explicit group
  parentheses, one level per chevron, and a right-aligned rail for row-specific values
  and warnings. The picker sits above the formula. If / else and Range retain their
  branch labels. The Formula actions menu holds clipboard commands.
- The review restored a focused editor for standalone formulas and added a focused
  replacement picker with compatible columns, globals, and literal types. Existing
  typed controls edit the current token and can wrap it in an operation. Valid edits
  update the draft immediately. Final Apply validates and saves it.
- Collapsing a parent now clears its descendant expansion state. The review also
  preserved invalid local drafts and their open paths through mode switches, including
  when a descendant editor is hidden. Removing a Range cutoff clears its selection
  and expansion paths for the renumbered branches.
- The preview picker supplies its selected position alongside the stable row key.
  Matching the position to the row key keeps ordinary selections constant-time.
  When rows move or the key disappears, one scan resolves the key or falls back to
  the first row. This replaces the incoming full-table map. The canvas keeps the
  memoized tokenization and structural addresses for focused edits.
- The production diff is confined to five UI files. The review found no test fixtures,
  stubs, environment switches, or test-only selectors in production. The structural
  path attribute is used by native clipboard routing. Formula parsing, evaluation,
  payloads, generator editing, simulation, and replay code are outside the diff.

## Verification

Ran from the repository root with Node v26.7.0, Yarn v1.22.22, and local Chrome.

```sh
yarn typecheck
yarn build
node --experimental-strip-types --test tests/unit/formula-{canvas,values}.test.mjs
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  yarn test:browser --workers=1 \
  --grep-invert 'typed blank columns|group preview, export|group toolbar selects|filter toolbar applies' \
  formula-editor-07.spec.ts formula-canvas-03.spec.ts expression-preview-03.spec.ts \
  calculated-column-12.spec.ts add-columns-06.spec.ts formula-preview-16.spec.ts \
  world-formula-03.spec.ts group-by-06.spec.ts operator-inspector-0a.spec.ts
git diff --check HEAD
```

Typecheck, build, 11 affected Node tests, 25 affected Chromium tests, and the diff
check passed. The affected suites cover the calculated-column Inspector and its
formula, grid, active draw, and captured-replay handoffs. Bundle sizing was skipped
at this stage.

The browser tests exercise the real CSV import and authoring paths. They check exact
formulas, row values, edited and persisted cells, warning isolation, invalid input
recovery after folding and mode changes, Range ordering and cutoff removal, native
clipboard and overflow actions, and the position of the picker and value rail.
The unit tests check token text, explicit grouping, immutable edit paths, stable row
identity after reorder or deletion, and that a valid position avoids inspecting other
rows. The captured-preview journeys check world values after an active draw and a
global edit.

## Performance

### Preview row lookup

The incoming report measured 1,490.09 ms for 5,000 linear lookups and 1.13 ms for
lookups through a prebuilt map. Building the map took another 9.71 ms and retained
3,671,944 B of measured heap. The reported 1,320× figure applies to lookup time with
the map already built.

The review used 100,000 rows and 5,000 deterministic selections. Median lookup time
over five alternating rounds was **1,412.55 ms** for the base commit's
`find` + `indexOf` and **0.205 ms** with the picker position, about **6,875×** for
this helper workload. Row objects and positions matched for every selection.
The reviewed lookup retains only the selected key and position, so it has no
per-row index allocation. Browser rendering time and process heap were outside the
microbenchmark.

To reproduce the lookup comparison from the repository root:

```sh
review_dir=$(mktemp -d)
mkdir "$review_dir/stage" "$review_dir/baseline"
git archive c5be09d src | tar -x -C "$review_dir/stage"
git archive aef1523 src | tar -x -C "$review_dir/baseline"
cat > "$review_dir/lookup.mjs" <<'JS'
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';

const load = root => import(pathToFileURL(root + '/src/ui/formula-values.ts'));
const { resolvePreviewRow: linear } = await load(process.argv[2]);
const { resolvePreviewRow: hinted } = await load(process.cwd());
const rows = Array.from({ length: 100_000 }, (_, index) => ({ key: `row-${index}` }));
const indices = Array.from({ length: 5_000 }, (_, index) => (index * 7919) % rows.length);
for (const index of indices) {
  const row = rows[index];
  assert.equal(linear(rows, row.key), row);
  assert.deepEqual(hinted(rows, row.key, index), { row, index });
}
function time(resolve) {
  const start = performance.now();
  let sum = 0;
  for (const index of indices) sum += resolve(rows[index].key, index);
  return { ms: performance.now() - start, sum };
}
const old = key => rows.indexOf(linear(rows, key));
const current = (key, index) => hinted(rows, key, index).index;
const samples = { old: [], current: [] };
for (let round = 0; round < 5; round++) {
  const order = round % 2 ? ['current', 'old'] : ['old', 'current'];
  const results = {};
  for (const label of order) {
    results[label] = time(label === 'old' ? old : current);
    samples[label].push(results[label].ms);
  }
  assert.equal(results.old.sum, results.current.sum);
}
const median = values => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
console.log({ samples, linearMs: median(samples.old), hintedMs: median(samples.current),
  lookupSpeedup: median(samples.old) / median(samples.current) });
JS
node --experimental-strip-types "$review_dir/lookup.mjs" "$review_dir/stage"
```

### Simulation Fixture A

The existing A-primary benchmark measures simulation-handler elapsed time and
peak charged column backing. The fixture uses 64 rows, 1,537 worlds, and batch
size 768. Each build ran one cold request and five warm requests. Both the
Prompt 01 base and the reviewed tree matched the frozen cumulative summary and
captured replay oracle.

| Build | Cold wall time | Warm wall median | Peak charged backing |
| --- | ---: | ---: | ---: |
| Cumulative `aef1523` | 30.79 ms | 13.72 ms | 1,329,408 B |
| Prompt 01 base `c5be09d` | 26.09 ms | 14.62 ms | 9,042 B |
| Reviewed tree | 19.92 ms | 14.27 ms | 9,042 B |

Fixture A retains its **147.0×** peak backing reduction. The **100× simulation elapsed
gate remains open**. End-to-end browser elapsed time and process footprint were
outside this review. [Fixture A protocol and gate definitions](../261230_16-memory_perf/04-progress.md#reproduce)

With the same `review_dir` from the lookup reproduction:

```sh
ARENA_BENCH_ROOT="$review_dir/baseline" ARENA_BENCH_RUNS=5 \
  ARENA_BENCH_ORACLE_OUT="$review_dir/A-primary.json" \
  node --experimental-strip-types scripts/benchmark-planned-arena-stage4.mjs
ARENA_BENCH_ROOT="$review_dir/stage" ARENA_BENCH_RUNS=5 \
  ARENA_BENCH_ORACLE_IN="$review_dir/A-primary.json" \
  node --experimental-strip-types scripts/benchmark-planned-arena-stage4.mjs
ARENA_BENCH_RUNS=5 ARENA_BENCH_ORACLE_IN="$review_dir/A-primary.json" \
  node --experimental-strip-types scripts/benchmark-planned-arena-stage4.mjs
```
