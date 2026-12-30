# Prompt 01 progress · Workspace actions

[Prompt 01](01-workspace-actions.md) covers opening, staging, and applying cell batches and invalidating live work after a commit. The grid and Inspector use the same Node-callable action. The action accepts deterministic ID and run ports and returns an explicit unchanged, rejected, or committed result. Solid handles navigation, focus, dialogs, and grid events.

## Independent review

- Freshness checks use the immutable table materializations observed when the editor opened. An unchanged historical input remains available for branching. A Join refresh that republishes data under the same revision ID rejects stale edits. A reopened batch also checks its parent revision and observed parent materialization.
- Stable row and column addresses drive change detection, replay, and invalid-cell styling. Staging preserves invalid blank edits addressed to missing cells. The planner and executor share the structural rules. Apply converts raw values once in the executor on the successful path and validates keys after all edits. Invalid batches return conversion and key diagnostics before recalculation, so a calculation error cannot hide those diagnostics. Recalculation touches the edited rows and preserves untouched row objects.
- Planning and staging index the addressed rows instead of allocating a lookup for the whole table. Table validation still checks every row identity and final business key. The graph shares the reopened-command comparison with the editor and retains the original revision when a reopened edit publishes a branch.
- A committed batch invalidates active draft work once through the same hook that other draft edits use. Rejected and unchanged batches leave live work active. The existing run identity, capture, and cancellation behavior continues through the injected simulation client.
- The changed production paths contain no test-only code. The fake worker, deferred completion, deterministic IDs, and D1 assertions live in tests. The D1 test follows local imports, re-exports, and literal dynamic imports and checks the closure for UI modules, browser worker transport, and browser globals. Both entry points also run directly under Node.

## Verification

`yarn typecheck`, `yarn build`, 54 affected Node tests, and nine targeted Chromium tests passed. The Node checks exercised typed no-ops, mixed diagnostics, swaps, clearing a reopened batch, branching, a real same-ID Join refresh, calculation and generated-column behavior, cancellation, deferred completion, and exact replay. Chromium covered grid and Inspector Apply, cancellation, live and captured replay, preview page parity, and late completion after cell-batch Apply. The late-completion test verifies that a rejected batch keeps the worker active before a corrected batch invalidates it.

The unavailable-address and masked-diagnostic regressions both failed against the incoming performance follow-up and passed after the review fixes.

```sh
node --experimental-strip-types --test tests/unit/{workspace-actions,table,table-graph,calculated-column,generated-column,unified,simulation,group-by}.test.mjs
yarn test:browser table-graph.spec.ts simulation-07.spec.ts world-preview-0e.spec.ts variables-0e.spec.ts --workers=1 --grep 'Edit cells stages|worker completes|rejected cell batch|40 sources over|draft and completed pages|a tiled run|sorted generated-table benchmark|a variable edit switches|existing draw uses'
```

Chromium used the installed executable via `CHROME_BIN` and a local Vite preview server. Browser measurements include Playwright interaction overhead. Dedicated bundle sizing and later prompts are outside this stage. The freshness contract assumes immutable revision tables.

The audit's proposal to edit generator parameters in the Inspector remains a design note for the relevant later stage.

## Performance

The initial Prompt 01 version repeated full edit validation at the action and execution boundaries. The follow-up removed the duplicate conversion pass. Its 100,000-row fixture applied 1,000 edits to a two-column keyed table. The following measurements are from that follow-up, with five measured commits per process and median wall time and peak RSS over three fresh Node v26.7.0 processes per case.

| Batch | Before Prompt 01 | Initial Prompt 01 | Performance follow-up |
| --- | ---: | ---: | ---: |
| Ordinary cells | 31.0 ms / 179.0 MiB | 39.6 ms / 199.7 MiB | 25.3 ms / 167.0 MiB |
| Key cells | 30.9 ms / 174.2 MiB | 53.9 ms / 233.5 MiB | 25.7 ms / 173.7 MiB |

### Review measurements

The review reran the supplied local fixture and verified that the pre-Prompt snapshot matched `d4a6c1c` and the legacy simulation snapshot matched `2d55afa`. The edit measurements time Apply with an already staged batch. Each entry uses five warm-up commits and five measured commits in each of three fresh processes. The fixture addresses its first 1,000 rows. Sparse edit lookups can scan farther when edits address later rows.

| Batch | Before Prompt 01 | Incoming follow-up | Reviewed |
| --- | ---: | ---: | ---: |
| Ordinary cells | 32.2 ms / 178.7 MiB | 28.5 ms / 174.8 MiB | 16.5 ms / 163.6 MiB |
| Key cells | 32.6 ms / 176.4 MiB | 25.9 ms / 172.1 MiB | 16.6 ms / 164.1 MiB |

- World preview on 10,000 rows matched all 26 pages in each comparison, with and without an upstream edit. Generated value and validity allocations fell from 90,000 bytes per legacy request to 900 bytes per 100-row page. Median request time was 0.47 ms with the warm reviewed Node worker and 82.50 ms when recreating the legacy worker per request. Worker handler time on the unedited fixture was 0.36 ms reviewed and 27.32 ms legacy. The legacy round trip includes worker startup.
- At batch size 128, the 2,000-row, 1,537-world fixture used 433,769 tracked buffer bytes both before Prompt 01 and after review, versus 46,106,009 bytes at the legacy revision. All 28 final-world summaries matched. At batch size 256 with an upstream edit, all 29 summaries matched, both versions peaked at 865,769 tracked bytes, and median worker times were 841.7 ms before Prompt 01 and 844.2 ms after review across five measured runs.
- The checked-in benchmark also passed all 28 explicit replays and matched 2,500 paged rows. At batch size 128 it measured 6,938,009 tracked bytes with tiling disabled and 433,769 with tiling enabled.

The 100× preview and 106× simulation ratios apply to their respective buffer counts. At batch size 128 the reviewed fresh-process simulation medians were 339.3 MiB legacy, 157.9 MiB before Prompt 01, and 157.5 MiB after review, with three processes per version. RSS includes the runtime and workers, source data, and caches. The checked-in [row-tiling benchmark](../261227_0E-draw_node_improvement/06-row-tiling-benchmark.md) reproduces the tiling comparison and provides replay and page parity checks. Its untiled control retains the newer buffer pool and uses a different baseline from the legacy revision.

## Sparse revision follow-up

Large, world-independent tables use an indexed commit when a batch addresses at most one eighth of the table. Row positions are shared across descendants. Key changes store ownership deltas, which support atomic swaps and remain independent across branches. Each revision stores changed rows and shares its row set and untouched column versions. Array reads and serialization materialize ordinary arrays on demand. After 32 patch layers, the next edit creates a checkpoint to bound lookup costs. Simulation replay uses the dense executor. Division warnings can still require scanning the materialized table.

The same 100,000-row benchmark on Node v26.7.0 compares the sparse implementation with `9c24823`. Each Apply measurement starts with a staged batch and excludes grid rendering.

| Batch | Prior Apply | Sparse Apply | Prior peak RSS | Sparse peak RSS |
| --- | ---: | ---: | ---: | ---: |
| 1,000 ordinary edits | 16.15 ms | 0.46 ms | 158.8 MiB | 160.5 MiB |
| 1,000 key edits | 16.54 ms | 0.72 ms | 162.1 MiB | 160.5 MiB |

The first staging call took about 30–32 ms with index construction, compared with about 0.8–1.0 ms previously. That cost is shared across later edits and branches over the same indexed rows. A supplemental paired run measured retained heap after garbage collection with the new revision held and before requesting its row array. For 1,000 edits, retained heap dropped from about 1.70 MB to 119 KB for ordinary cells and 183 KB for key cells. For one edit, warm Apply dropped from about 16–17 ms to 0.055–0.058 ms, and measured retained heap dropped from about 1.60 MB to 1.4 KB.

All 29 simulation summaries with an upstream edit matched. At batch size 256 the median worker time was 828.1 ms before and 835.4 ms after, with the same 865,769-byte tracked peak. The batch-size-128 unedited fixture retained its 433,769-byte tracked peak, compared with 46,106,009 bytes before the earlier optimization. All 26 preview pages matched in each case. Warm worker round trips were 0.46 ms with the fix and 75.59 ms with the legacy worker lifecycle. Generated-column buffers remained at 900 bytes per page, compared with 90,000 bytes per world before paging.

TypeScript checking, the production build, and all 103 Node tests passed. The sparse revision test covers sharing, key swaps and reuse, conflicts on historical branches, structured cloning, exact replay, and checkpointing. Four focused Chromium tests passed for cell batches, preview pages, picker rendering, and tiled replay.

## Cold staging and browser edit path

Staging now looks up only the requested addresses in the existing revision row keys and remembers a bounded set of recent positions. Apply reuses validation already performed on the immutable input. Key edits look up only their candidate values against the existing key column and sparse key changes. The first edit builds no full-table row or key maps on an imported table. An input without prior model validation still gets its normal validation before indexed Apply. The editable spreadsheet patches affected source rows and refreshes the viewport when row order is stable. Changing row order or opening an unrelated revision still builds a new grid source.

### Chromium end to end

Three fresh pages per variant imported the same 100,000-row, two-column CSV into the production application, pasted a cold batch and applied it, then pasted and applied a warm batch on the same visible rows. The timed edit starts at the paste event and stops after the committed cell renders. The total chain adds CSV upload, mapping, import, initial grid render, batch open and focus, and both edits. It excludes manual think time. The benchmark checked the first rendered cell and the last pasted value. Heap values are renderer JS heap, with frame samples during the two edits and a retained-heap reading after GC.

| Edits per batch | Measure | Prior sparse implementation | Selective lookups and grid patches |
| --- | --- | ---: | ---: |
| 1 | Cold stage / Apply through render | 44.7 / 27.5 ms | 6.1 / 16.9 ms |
| 1 | Warm edit through render | 47.7 ms | 33.3 ms |
| 1 | Import and both edits | 620.3 ms | 516.6 ms |
| 1 | Sampled edit peak / retained heap | 100.1 / 31.7 MiB | 26.3 / 19.7 MiB |
| 1,000 | Cold stage / Apply through render | 44.3 / 27.3 ms | 8.6 / 16.9 ms |
| 1,000 | Warm edit through render | 49.0 ms | 33.2 ms |
| 1,000 | Import and both edits | 623.6 ms | 516.6 ms |
| 1,000 | Sampled edit peak / retained heap | 104.0 / 32.0 MiB | 27.1 / 20.1 MiB |

Median import-to-grid latency was 455–456 ms before and 438–440 ms after across the two browser fixtures. Retained heap after import and before editing was 22.6 MiB before and 18.8 MiB after. Browser-imported rows use automatic stable identities. The Node comparison below exercises editable business keys separately.

### Node model chain

Each process parsed and imported the same 100,000-row keyed table and initialized its graph. The cold batch edits the first rows. The warm batch edits previously unseen rows at the end. Each batch includes staging, Apply, and the first full row and changed-column view read. Each figure is the median across three fresh processes, each with seven timed trials after warm-up. Heap samples include import and both edits. Process RSS includes the runtime. These figures compare complete chains, so the cost of validating and storing source data is included.

| Batch | Cold stage | Cold edit and reads | Warm edit and reads | Import and both edits | Sampled heap / retained heap / peak RSS |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 ordinary cell | 15.68 → 0.020 ms | 16.73 → 0.99 ms | 0.78 → 1.09 ms | 73.43 → 56.72 ms | 79.6 → 56.6 / 25.2 → 18.3 / 245.3 → 228.6 MiB |
| 1 key cell | 15.17 → 0.019 ms | 16.80 → 1.42 ms | 1.26 → 1.23 ms | 75.39 → 55.37 ms | 79.6 → 56.6 / 25.2 → 18.3 / 247.1 → 225.9 MiB |
| 1,000 ordinary cells | 11.21 → 0.63 ms | 13.50 → 2.53 ms | 2.21 → 4.21 ms | 67.64 → 60.16 ms | 75.4 → 61.6 / 24.3 → 17.3 / 262.1 → 240.9 MiB |
| 1,000 key cells | 10.80 → 0.63 ms | 14.24 → 5.51 ms | 3.53 → 6.66 ms | 70.90 → 67.13 ms | 80.4 → 64.1 / 24.2 → 17.3 / 265.5 → 241.7 MiB |

A cold single-cell staging operation was about 780× faster in Node. The Chromium edit and the combined chain improve by smaller factors. Warm model batches addressing previously unseen rows or unfamiliar keys can pay for a targeted scan that the former full-table maps avoided.

### Simulation and preview checks

The edited 2,000-row, 1,537-world fixture at batch size 256 matched all 29 summaries. Median worker time was 840.0 → 842.7 ms with the same 865,769-byte tracked peak. On the unedited fixture at batch size 128, the worker took 851.8 → 851.3 ms and used 433,769 tracked bytes, compared with 46,106,009 before the earlier simulation optimization. Three fresh processes measured a median 151.1 → 152.5 MiB peak RSS for that unedited fixture.

The 10,000-row preview matched all 26 pages both with and without the upstream edit. The warm unedited worker round trip was 0.523 → 0.485 ms, with 900 bytes of generated-column buffers in both cases. The legacy worker lifecycle took 78.49 ms and allocated 90,000 generated-column bytes. The edited preview was 0.471 → 0.462 ms.

TypeScript checking, production builds, and all 103 Node tests passed. Six targeted Chromium tests passed, including a large-table regression test that checks the grid source survives staged edits, cancellation, and Apply. The other cases cover historical branching, page parity, picker rendering, and tiled replay.
