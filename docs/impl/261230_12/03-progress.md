# Prompt 03 progress · Calculated column Inspector

[Prompt 03](03-inspector.md) builds on `ecaafb0` and the [formula contract](formula-contract.md). The review covers the Inspector, table and graph entry points, and the workspace and captured-replay integration boundaries.

## Implementation and review

- The catalog, Add column menu, revision selection, and both edit actions open the same Inspector. The grid follows column identity through the selected lineage and edits the defining step against its parent. The blank-column assistant stays in the grid.
- The guide supports Expression, If / else, and Range switch at the root and inside expanded slots. Wrapping keeps the current operand. Fixed values expose their type and money currency. Cutoffs keep authored order and show current percentage globals and the inclusive boundaries, including the Otherwise interval.
- Formula and slot text use the same bound tree as the guide. Autocomplete preserves adjacent formula text and supports keyboard selection. Each mode retains its draft, including incomplete slot text. Invalid numeric, currency, or slot text disables Apply and suppresses preview. Valid typed literals retain their authored type until explicitly changed.
- Preview uses the shared prepared evaluator for the first five observed rows. Apply revalidates the bound tree and submits one workspace command against the observed revision. A rejection leaves the formula available for correction. The existing workspace rules preserve column identity and branch from the defining input on edit.
- Production review found no test-only imports, hooks, environment branches, or selectors. The cutoff marker is used to locate the invalid row for focus. Existing captured-run coverage continues to exercise the committed operator and variable values.

## Verification

```sh
yarn typecheck
yarn build
node --experimental-strip-types --test tests/unit/{calculated-column,formula,formula-integration,workspace-actions,operator-conformance}.test.mjs
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  yarn test:browser tests/browser/{calculated-column-12,add-columns-06,group-by-06,spreadsheet,table-transforms,workspace,variables-0e,table-graph,world-preview-0e}.spec.ts --workers=2
git diff --check
```

The review passed typecheck, the production build, 79 affected Node tests, 37 affected headless Chrome tests across nine specs, and the whitespace check. The focused Node suites include captured simulation and exact-preview replay after global edits. The incoming handoff reported 201 Node tests. The review ran the affected suites at the user's request.

The browser cases assert values, revision behavior, and errors. The overflow fixture places the first non-finite result on row six. Preview shows five finite values, and the saved CSV contains a null on row six. The same journey checks that a duplicate name fails without discarding the draft and that one successful Apply creates one revision. Other coverage exercises guided nested conditionals and ranges, keyboard autocomplete in an existing reference, invalid slot recovery across mode changes, historical grid edit handoff, read-only cells, global refresh, and editing actions on live versus materialized columns.

## Performance

The old inline preview ran the unified table command over every row and then sliced the results. The Inspector evaluates up to five rows with shared formula preparation. Apply still evaluates the full table.

An isolated comparison on macOS with Node v26.7.0 used 100,000 rows and the equivalent expression `[A] * [R]` on a USD column and a ratio column. The baseline used the old `planUnified` / `executeUnified` preview path and a legacy command. The Inspector used parse, bind, prepare, and the five-row evaluator. Both produced `[2, 4, 6, 8, 10]` on every trial. Each path ran in three fresh processes with four warmups and 15 measured previews per process, forcing GC before each timed preview.

| Isolated preview metric | Old inline preview | Inspector | Improvement |
| --- | ---: | ---: | ---: |
| Median of process median elapsed times | 13.82 ms | 0.058 ms | 238× faster |
| Median process peak RSS | 228.22 MiB | 118.86 MiB | 1.92× lower |

Process median latencies ranged from 13.48 to 14.00 ms and from 0.057 to 0.063 ms respectively. Peak RSS ranged from 224.56 to 229.80 MiB and from 116.70 to 124.69 MiB respectively. RSS includes fixture construction, runtime, warmups, and all trials. The 100× end-to-end speed and peak-memory targets remain open. The review did not measure end-to-end browser or worker peaks, screen-reader behavior, or the maximum supported nesting depth.
