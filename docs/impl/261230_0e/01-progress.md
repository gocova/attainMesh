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
