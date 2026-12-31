# Prompt 01 progress · Show the active draw in the table

Reviewed the implementation of [Prompt 01](01-active-draw.md) against stage baseline `89b54de`. Generator Apply and the committed Generator Inspector now show and redraw one deterministic authoring draw in the regular table. The working tree remains uncommitted.

## Implementation and review

- The authoring service runs the checked table lineage on a single world axis. Each generator uses its own selected sampler address, starting at `world:0`, and retains its selection across history and table targets. Redrawing one generator reuses sampled column backing for independent generators. Dependent generators reuse their sampler address and pick up changed input values. Opening a generated revision initializes its draw in place.
- The incoming evaluator walked only the left lineage and sampled directly against the selected revision's rows. It could silently drop generated columns from a second input and lose the source draw when a join changed row identities. The checked execution path maps the original draws through both inputs, preserves join fan-out and append placement, and carries the proper nulls. The regular table can show these results immediately after Apply.
- The incoming display overlay also became the source for CSV export. Export again uses the committed revision, including its original column and row order and empty generated cells. Grid editing and local sort use the authored revision for identity. Reopened cell batches layer draw values over the batch input without committing them.
- Generator parameters stay in the existing Inspector. The committed Inspector offers **Generate new draw**. The table reports sampling failures and provides **Retry draw**, including when the selected revision is downstream of the generator. A matching successful display stays visible while retrying. Superseded requests never publish their queued result.
- The review removed the test-only compute injection. Tests exercise real sampling, including downstream bound validation and retry, and compare independent cached column backing by identity. The browser suite covers both Apply entry points, valid definition changes, failed and cancelled edits, read-only generated cells, ordinary edits and reopened batches, empty tables, scrolling with local sort, and captured replay after redraw. The concat test checks both the visible draw and the authored CSV output.

Draws are session-local. Sampling runs on the UI thread after queuing the request. Formula preview can read the active value by column ID and row key. Prompts 02–04 cover formula execution and editor integration.

## Performance

The 10,000-row [authoring benchmark](../../../scripts/benchmark-active-draw-stage1.mjs) runs the production service with two independent uniform generators and one bound fixed generator. Five trials after warm-up measured **13.0940 ms** median for the initial draw including planning (12.8483–15.4355 ms) and **8.0358 ms** for the scoped redraw (7.3032–8.8715 ms). Each trial checks all independent and dependent values. These measurements cover the Node authoring service. There is no equivalent active-draw feature in the stage baseline.

The [existing Fixture A handler benchmark](../261230_16-memory_perf/04-progress.md#reviewed-fixture-a-results) separately measures simulation. Five fresh Node v26.7.0 processes per build ran in alternating build order. Each process made one cold and five subsequent requests for 64 rows, 1,537 worlds and batch size 768. Every run matched the frozen summary and replay oracle. Warm ranges span process medians.

| Build | Peak charged backing | Warm handler median (range) | Cold handler median (range) |
| --- | ---: | ---: | ---: |
| Frozen stage `21249a5` | 1,329,417 B | 11.9536 ms (11.8237–12.0355) | 31.6707 ms (30.2304–32.8881) |
| Frozen cumulative `aef1523` | 1,329,408 B | 13.3833 ms (13.2001–13.5893) | 30.9408 ms (29.9603–31.1881) |
| Prompt 01 baseline `89b54de` | 9,042 B | 14.1660 ms (14.0972–14.8335) | 26.9140 ms (26.7314–27.4505) |
| Reviewed Prompt 01 | 9,042 B | 14.2082 ms (14.1399–14.3095) | 19.7472 ms (19.5147–20.1767) |

Fixture A retained the existing **147.0× peak backing reduction** against the frozen cumulative baseline and stayed within the 17 ms warm handler budget. Cold handler time improved by 26.6% against `89b54de`. The **100× elapsed gate still misses**. The dynamic-filter control matched its baseline oracle and stayed at 1,315,809 B. Its warm median was 11.6645 ms versus 12.7987 ms at `89b54de`. Whole-browser elapsed and peak footprint were outside this review's measurements. The authoring benchmark measures time only.

## Focused verification

Typecheck, production build, 133 affected Node tests, 47 affected Chromium cases, and `git diff --check` passed. Chromium evidence includes a rerun of the active-draw spec after correcting its toolbar locator. Bundle sizing was skipped. CodeGraph was refreshed and used to trace the active-draw service and the checked generation operator to their consumers.

```sh
yarn typecheck
yarn build
node --experimental-strip-types --test tests/unit/{active-draw,generated-column,join-generated,concat-0e,formula-preview,calculated-column,fixed-broadcast,operator-conformance,table-graph,simulation,planned-worker,worker-boundary,variables,workspace-actions}.test.mjs
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  yarn test:browser --workers=1 tests/browser/{active-draw-03,generated-column-0e,world-preview-0e,formula-preview-16,concat-0e,calculated-column-12,simulation-07,fixed-broadcast-16,variables-0e,grid-operations-06,grid-rows-06,spreadsheet,table-graph}.spec.ts
node --experimental-strip-types scripts/benchmark-active-draw-stage1.mjs
git diff --check
```

Reproduce the simulation comparison with the [Fixture A benchmark commands](../261230_16-memory_perf/04-progress.md#reproduce), adding `89b54de` as the Prompt 01 baseline. Use the current working tree for the reviewed candidate.
