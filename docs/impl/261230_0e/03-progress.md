# Prompt 3 progress · Preview session and worker boundary

[Prompt 3](03-worker-boundary.md) separates the preview/worker protocol, manifest construction, worker execution handler, browser transport, and preview selection service. This plan was saved before implementation. Nothing was committed and Prompt 4 was not started. Bundle sizing was skipped as instructed. Starting revision: `371d55c` (working tree clean; candidate changes remain uncommitted on that revision).

## Implementation plan (saved before implementation)

1. **Protocol** (`src/services/simulation-protocol.ts`): transport-neutral manifests, explicit `TablePreviewTarget` and `TablePreviewContext` tuple (`table`/`revision`/`target`/`world`/`page`), request/reply unions, versions, limits, and `validateSimulationBounds`. No browser globals, client, or worker-entry imports.
2. **Manifest construction** (`src/services/simulation-manifest.ts`): move `makeManifest` and `makeTablePreviewManifest`; inject deterministic job IDs through an optional `makeJobId` dependency. Keep validation, capture, generated-plan check, and default-node selection unchanged.
3. **Handler** (`src/services/simulation-handler.ts`): transport-neutral `createSimulationHandler({ now })` with per-session retained state and explicit `handle(request)` request/reply generator. Own authoritative manifest version/bounds, target/page, world, payload, tiled/normal run, and replay execution validation. Keep retained preview session behavior (manifest replacement, retained errors, oversized-page recovery).
4. **Worker entry** (`src/services/simulation-worker.ts`): bind `self.onmessage` to one handler and post each reply; no execution or session state in the entry.
5. **Browser transport** (`src/services/simulation-client.ts`): move `workerTask` and `createTablePreviewSession`; inject `createWorker` with a browser default, keep request-ID correlation, cancellation, termination, cleanup, and lazy manifest replay. Keep `src/services/simulation.ts` as a compatibility re-export only if useful, with no logic.
6. **Application preview service** (`src/application/table-preview.ts`): select draft/completed/explicitly captured run, count, target, and explicit context tuple; manage capture key, session reuse/replacement by manifest/draft/count/target coverage, page loading, stale-latest-reply policy, cancellation, and reply-context acceptance. Keep picker, page controls, rendering, focus, and Solid signals in `src/ui/table-world-preview.tsx`.
7. **Shared generated-value binding validation**: extract the presence/type/finite-number check used by `unified.ts` generator execution and `table-preview-execution.ts` page-local proof so both use one validator. Keep the finite-draw guarantee proof and conservative full-replay fallback explicit and documented.
8. **Tests**: handler direct Node tests (no `self`/`Worker` patch), transport tests with an injected fake worker, application service tests with fake sessions, D1/D3 dependency checks, and adjusted existing simulation tests.
9. **Verification**: `yarn typecheck`, focused Node tests, full `yarn test`, `yarn build`, targeted browser preview/simulation flows; skip bundle sizing.
10. **Performance evidence**: measured isolated steps and full browser paths with reproducible scripts; report commands, medians/ranges, scope, limits, and remaining 100× gaps honestly.
11. **Ledger/docs**: replace pending sections with actual results and update active docs without starting Prompt 4.

**Generator parameter editing** stays in the Inspector, consistent with the audit proposal and Prompt 2b: asset distributions, variable bindings, and source overrides continue to be edited through the existing generator editor/binding inspector and saved through the workspace `saveGenerator` action. No separate editing surface was introduced because it would add navigation cost without improving freshness, validation, or publication; the pure preview and worker boundaries are the higher-value changes in this stage.

## Implementation record

- `src/services/simulation-protocol.ts` owns the transport-neutral types/constants (`TablePreviewTarget`, `TablePreviewContext`, `TablePreviewPage`, `SimulationManifest`, `ReplayValue`, request/reply unions, versions, limits, `validateSimulationBounds`). `src/services/simulation-manifest.ts` owns `makeManifest`/`makeTablePreviewManifest` and accepts optional `makeJobId` for deterministic IDs. `src/services/simulation-handler.ts` owns per-session retained preview state, validation, tiled/normal runs, replay, and reply generation through a synchronous `handle(request)` iterator; `now` is injectable for deterministic elapsed metadata.
- `src/services/simulation-worker.ts` now only constructs one handler and binds `self.onmessage` to post each yielded reply. `src/services/simulation-client.ts` owns `workerTask` and `createTablePreviewSession`, accepts injected `createWorker`, and keeps request-ID correlation, supersession, cancellation, worker cleanup, and lazy manifest/session replay. `src/services/simulation.ts` is a logic-free compatibility re-export.
- `src/application/table-preview.ts` selects draft/completed/captured previews and the explicit table/revision/target/world/page tuple. It owns the capture key, session reuse/replacement, stale latest-reply rejection, cancellation/close, world precheck, and reply-context acceptance. `src/ui/table-world-preview.tsx` keeps Solid picker/page/render/focus state and delegates selection/loading/acceptance to the service.
- Shared generated-value binding validation moved to `validBindingValue`/`requireBindingValue` in `src/model/generated-column.ts`; both `core/unified.ts` generator execution and `services/table-preview-execution.ts` page-local proof use it. The finite-draw proof and conservative full-replay fallback remain explicit in the page-local eligibility comment and tests (beta/ineligible route/invalid off-page binding cases).
- Tests: new `tests/unit/worker-boundary.test.mjs` covers direct handler behavior, injected fake-worker transport, and application service policy without global `Worker`/`self` patching. Existing simulation tests were migrated to handler/injected-worker APIs. `tests/unit/workspace-actions.test.mjs` extends D1 to `application/table-preview.ts` and adds a D3 AST/dependency guard; `scripts/benchmark-row-tiling.mjs` now patches the handler path; new `scripts/benchmark-worker-stage3.mjs` and `tests/browser/worker-stage3-benchmark.spec.ts` record isolated/full-path performance evidence.
- No test-only hooks were added to production code. User-facing validation/error messages, page-local eligibility, payload checks, stable addressing, buffer reuse, tiling, and captured replay semantics were preserved.

## Completion ledger

- [x] Protocol, manifest, handler, worker entry, and injected browser transport separated
- [x] Handler direct tests and fake-worker transport tests without global `Worker`/`self` patching
- [x] Application preview selection, latest-reply policy, capture, and session lifecycle moved behind a Node-testable service
- [x] Shared generated-value binding validation; finite-draw proof and conservative fallback covered
- [x] D1 extended to the preview service; D3 dependency/global guard added
- [x] TypeScript checking, full Node suite, production build, and preview/simulation browser flows verified
- [x] Isolated and full-path performance measurements recorded; open 100× targets reported honestly

## Implementation pass verification

- CodeGraph was used first: `codegraph status` reported 113 indexed files and an up-to-date index; `codegraph sync` refreshed 11 changed files; `codegraph explore "table preview simulation worker manifest"`, `codegraph impact createTablePreviewSession`, and `codegraph affected ...` identified callers/tests before edits.
- `yarn typecheck` passed.
- `yarn test` passed all 134 Node tests (including the 8 new worker-boundary tests and the new D3 guard), with no skipped tests.
- `yarn build` passed; Vite emitted the worker entry `dist/assets/simulation-worker-BdlbyXt6.js` (90.76 kB). Bundle sizing was not run.
- Targeted Chromium suite with the installed headless shell passed 24 tests across `world-preview-0e`, `simulation-07`, `commercial-0a`, `generated-column-0e`, `concat-0e`, and `variables-0e`. Browser worker wiring, delayed/mismatched replies, cancellation, captured replay after draft edits, fallback preview, and tiled/normal simulation parity all passed. The new browser benchmark passed 3 tests × 5 repetitions (15 checks) with `--repeat-each=5`.
- Initial parallel browser invocations collided on the shared Vite preview port (`vite:command-lock`); the sequential reruns passed as recorded above.

Command summary:

```sh
yarn typecheck
yarn test
yarn build
CHROME_BIN='<chromium_headless_shell-1234>/chrome-headless-shell-mac-arm64/chrome-headless-shell' \
  yarn test:browser tests/browser/{world-preview-0e,simulation-07,commercial-0a,generated-column-0e,concat-0e,variables-0e}.spec.ts --workers=1
CHROME_BIN='<chromium_headless_shell-1234>/chrome-headless-shell-mac-arm64/chrome-headless-shell' \
  yarn test:browser tests/browser/worker-stage3-benchmark.spec.ts --workers=1 --repeat-each=5
node --expose-gc --experimental-strip-types scripts/benchmark-worker-stage3.mjs
```

## Implementation pass measurements

### Setup and scope

All measurements ran on the same machine with Node v26.7.0 and Chromium headless shell, using the candidate working tree on stage-start `371d55c`. The implementation pass measured the new module entry points in isolation. See the independent review below for comparable measurements through the stage-start manifest, worker and browser. The implementation pass used seven measured trials for isolated preview and manifest cases, two for the 2,000-row, 1,537-world run per process, three fresh Node processes, and five fresh pages for browser figures. Browser timings include Playwright interaction overhead and stop after verified rendered output.

### Isolated Node measurements (median of three fresh-process medians, range in parentheses)

| Case | Scope / fixture | Result |
| --- | --- | --- |
| Manifest construction, page-local | 10,000 rows, `makeTablePreviewManifest`, warm | 0.0668 ms (0.0667–0.077); cold 0.0819 ms (0.0812–0.085) |
| Manifest construction, fallback | 10,000 rows, `makeTablePreviewManifest`, warm | 0.0569 ms (0.0529–0.0578); cold 0.0647 ms (0.0626–0.0647) |
| Handler preview page-local | 10,000 rows, first request cold / later page warm | cold 6.8921 ms (6.736–6.9077); warm 0.255 ms (0.2346–0.2567); 100 rows, 9,896 serialized bytes |
| Handler preview fallback (beta) | 10,000 rows, first request cold / later page warm | cold 12.5081 ms (12.3934–12.9967); warm 0.1645 ms (0.1525–0.1665); 100 rows, 10,000 bytes |
| Preview phases page-local | preparation on a precompiled plan vs direct engine page vs warm handler request | prepare 4.4108 ms (4.3093–4.4993); engine page 0.092 ms (0.082–0.0938); warm handler request 0.231 ms (0.2162–0.2405); estimated page-output delta ~0.139 ms |
| Preview phases fallback | eligibility proof vs full fallback vs direct cached slice vs warm handler request | proof 0.2225 ms (0.2102–0.2292); full fallback 11.6265 ms (11.2026–11.7018); cached slice 0.0035 ms (0.0032–0.0036); warm handler request 0.157 ms (0.1493–0.1636); page-output delta ~0.1534 ms |
| Node worker preview page-local | `worker_threads` adapter, cold worker+manifest / warm page | cold 74.541 ms (72.6707–77.7697); warm 0.7953 ms (0.7943–0.835) |
| Node worker preview fallback | cold worker+manifest / warm page | cold 73.5196 ms (71.2302–75.3152); warm 0.52 ms (0.4019–0.5769) |
| Handler run tiled | 2,000 rows, 1,537 worlds, batch 128, short final batch 1 | run 815.7037 ms (815.4971–817.8809); replay 5.5944 ms (5.3967–5.8551); peak column buffers 433,769 bytes |
| Handler run normal/untiled | same fixture, tiling disabled in temporary copy | run 827.2723 ms (791.8979–838.5428); peak column buffers 6,938,009 bytes; identical summaries/replay |
| Worker run tiled | `workerTask` creates a worker per run/replay | run wall 886.7733 ms (876.8831–888.059); replay wall 55.2201 ms (51.0366–56.5159); derived startup/transfer delta ~71.07 ms run / ~49.82 ms replay |
| Session memory after supersession/cancellation | application service with fake session holding 300,000 objects (~11.94 MiB retained) | retained payload 11,936,032 bytes; after supersession -45,584 bytes vs baseline; after cancellation -133,112 bytes vs baseline (GC noise; service drops the replaced/closed session) |

Process peak RSS was recorded as a cumulative high-water mark per process (`process.resourceUsage().maxRSS`): ~127–138 MiB after manifest cases, ~154–166 MiB after preview handler cases, ~271–299 MiB after worker preview cases, ~285–303 MiB after 1,537-world handler/worker runs, and ~288–339 MiB by session-memory/parity. It is not an isolated delta. Tiled vs untiled tracked peak memory on the equivalent 2,000-row fixture was 16.0× lower (433,769 vs 6,938,009 bytes), and all 28 summaries matched replay; the whole-path 100× speed and peak-memory targets remain open. The existing `scripts/benchmark-row-tiling.mjs quick` control also matched 28 summaries after updating the handler path (batch 128 current peak 433,769 bytes vs untiled 6,938,009 bytes).

### Full browser path (five fresh pages, median, range)

| Path | Cold / run | Warm / replay | Notes |
| --- | ---: | ---: | --- |
| Page-local preview, 10,000 rows | 153 ms (152–154) | 34 ms (33–35) | cold = click Preview world to rendered grid; warm = world picker change to rendered grid |
| Fallback preview, 10,000 rows | 120 ms (119–120) | 30 ms (30–31) | beta distribution forces full fallback; warm world change recomputes fallback |
| Tiled simulation, 601 rows / 37 worlds / batch 36 | run 55 ms (54–55) | replay 30 ms (29–33) | from Run click to completion/metric rendered; replay from world input to “From world replay” rendered |
| Normal simulation, 601 rows / 37 worlds / batch 32 | run 58 ms (58–58) | replay 28 ms (27–29) | batch 32 disables tiling; both labels verified |

Renderer JS heap (CDP `Performance.getMetrics` after forced GC; worker memory not attributed separately) for the 10,000-row previews: page-local 7,257 KiB before preview, 6,543 after cold, 6,566 after warm, 6,722 after rapid world supersession, 7,400 after closing preview (net +164 KiB, range 140–371); fallback 7,288 before, 6,496 after cold, 6,763 after warm, 6,874 after supersession, 7,558 after close (net +278 KiB, range 250–280). Node simulated-session memory and browser renderer heap both release state on supersession/close; whole-path peak memory including worker processes was not measured.

## Remaining limitations

- The 100× whole-path speed and peak-memory targets remain open and carry to the final cumulative report.
- Worker memory is not separately attributed from renderer memory; process-level RSS in the Node benchmark is cumulative across sequential cases, not an isolated heap/buffer delta. Browser heap figures are renderer JS heap only, and browser timings include Playwright interaction overhead.
- `scripts/benchmark-worker-stage3.mjs` uses a Node `worker_threads` adapter that sets `self` inside the benchmark worker process; production tests avoid global patching and injected fake workers are used in unit tests.
- D3 guards local TypeScript import edges and browser-global identifiers in protocol/handler; the browser client still references the worker URL through Vite's worker bundler convention, verified by the browser worker tests.
- Generator parameter editing remains in the Inspector as documented above; no new editing surface was introduced in this stage.

## Independent review

The browser UI now passes its selected snapshot and context directly to the service, so rendering and worker loading use the same selection. The application service builds draft manifests through the production factory. The review removed the test and benchmark manifest override and shared the default job-ID factory across manifest builders. The worker factory, ID and clock injection implement the Prompt 03 boundary. The fakes, timing probes, and untiled control live in tests and scripts.

The new fallback test uses an otherwise eligible Gaussian lineage for the unsupported rename route, independently of the beta finite-draw case. It validates exact rows and values after fallback. The handler tests continue to verify full-replay parity after sort/filter and across worlds, invalid off-page data, target and request identity, empty output, oversized-page recovery, and captured replay. Browser and Node benchmarks compare output on equivalent fixtures, including short final batches.

Typecheck and the production build passed. The review ran 99 affected Node checks and 24 affected Chromium checks. The browser benchmark passed all 15 checks per build across three cases and five repetitions. The comparison used a clean archive of `371d55c` and the reviewed working tree on the same machine. Chromium used the same headless executable and production Vite preview, with deterministic IDs in the benchmark fixture.

### Browser comparison against stage start

Median elapsed milliseconds with the range in parentheses across five fresh pages per case. Ratio is stage start divided by candidate. Preview starts at the button click or picker input and ends on the rendered grid. Simulation starts at the Run click or world input and ends at rendered completion or replay.

| Path | Stage start | Candidate | Ratio |
| --- | ---: | ---: | ---: |
| Page-local preview, cold | 147 (143–151) | 152 (147–156) | 0.97× |
| Page-local preview, warm world change | 39 (17–41) | 16 (16–44) | 2.44× |
| Fallback preview, cold | 118 (116–120) | 120 (118–121) | 0.98× |
| Fallback preview, warm world change | 35 (33–39) | 35 (33–35) | 1.00× |
| Tiled simulation, run | 56 (56–57) | 58 (56–59) | 0.97× |
| Tiled simulation, replay | 31 (30–33) | 32 (31–32) | 0.97× |
| Normal simulation, run | 58 (57–60) | 59 (57–60) | 0.98× |
| Normal simulation, replay | 31 (29–32) | 31 (30–33) | 1.00× |

All elapsed ranges overlap. The measured first rendered draw matched across builds for both cold and warm previews. The simulation replay matched across builds and batch modes. Tracked peak column buffers were identical across builds, at 78,564 bytes for batch 36 and 175,492 bytes for batch 32. Renderer heap growth after supersession and close was 122 KiB (108–259) versus 244 KiB (80–252) for page-local preview, and 96 KiB (86–257) versus 237 KiB (101–335) for fallback. Retained-heap ranges overlap. The [follow-up](#whole-path-footprint-and-speed-follow-up) measures the whole Chromium tree.

### Node comparison against stage start

Node v26.7.0, median of three fresh-process medians with ranges between those medians. The transport cases use the same Node adapter and candidate client with the worker entry from each revision. The cold preview creates a worker and sends the manifest. Warm preview changes pages within the same retained world. The worker run and replay each create their own worker. Worker exit waits are outside the timed interval.

| Path | Stage start | Candidate | Ratio |
| --- | ---: | ---: | ---: |
| Page-local preview worker, cold | 61.65 ms (60.11–63.94) | 61.94 ms (60.99–63.45) | 1.00× |
| Page-local preview worker, warm | 0.846 ms (0.828–0.923) | 0.864 ms (0.847–0.874) | 0.98× |
| Fallback preview worker, cold | 73.36 ms (72.87–73.99) | 73.48 ms (72.72–74.86) | 1.00× |
| Fallback preview worker, warm | 0.564 ms (0.556–0.581) | 0.572 ms (0.561–0.725) | 0.99× |
| Tiled worker run, 2,000 rows / 1,537 worlds | 884.62 ms (880.68–890.96) | 888.50 ms (885.65–893.54) | 1.00× |
| Tiled worker replay | 55.32 ms (52.89–56.85) | 57.18 ms (57.12–57.88) | 0.97× |
| Tiled run tracked peak column buffers | 433,769 bytes | 433,769 bytes | 1.00× |

The transport comparison checks exact preview payloads and all run summaries against the candidate handler. The candidate's in-process tiled run took 817.87 ms (801.97–826.73) compared with 825.04 ms (785.31–827.86) with tiling disabled in a temporary copy. The tracked peak fell from 6,938,009 to 433,769 bytes with tiling, a 16.0× reduction on this fixture. The row-tiling control matched all 28 final-world summaries across batches 32, 128 and 256.

The standalone manifest timing varied with process warm-up. A paired check alternated the actual stage-start and candidate factories on the same 10,000-row page-local fixture. Each of three fresh processes warmed both factories with 100 calls and timed 25 blocks of 20 calls per factory. The median of process medians was 0.0543 ms (0.0538–0.0552) at stage start and 0.0540 ms (0.0519–0.0545) after review, a 1.01× ratio. Direct handler timing is candidate-only because stage start exposed only a worker callback. Worker round-trip ratios above cover the equivalent dispatch.

On the 10,000-row preview fixture, candidate compile and source setup took 0.287 ms for page-local and 0.307 ms for fallback. Preparation took 4.365 ms and 0.222 ms respectively. Full fallback took 11.476 ms after the eligibility check. For the same warm page, the direct engine or slice took 0.089 ms and 0.0033 ms, compared with 0.254 ms and 0.173 ms through the handler. The gap estimates validation, payload checks and response construction. Serialized pages remained 9,896 and 10,000 bytes. The fake-session fixture retained about 11.95 MB during load, then returned to within about 0.14 MB of its original heap after supersession and close.

The prior [legacy buffer comparisons](01-progress.md#review-measurements) cover page allocation and simulation backing buffers. The Stage 03 results verify preserved tiling and page-local behavior. Whole-path speed and peak memory still carry forward. Cold worker startup and full fallback execution are the largest measured preview costs in their respective Node scopes.

### Review commands

```sh
node --experimental-strip-types --test tests/unit/{worker-boundary,simulation,workspace-actions,generated-column,variables,unified,generators,columnar,calculated-column,join-generated,concat-0e,group-by,allocation-0a,table-graph}.test.mjs
yarn typecheck
yarn build
yarn test:browser tests/browser/{world-preview-0e,simulation-07,commercial-0a,generated-column-0e,concat-0e,variables-0e}.spec.ts --workers=1
yarn test:browser tests/browser/worker-stage3-benchmark.spec.ts --workers=1 --repeat-each=5
node --expose-gc --experimental-strip-types scripts/benchmark-worker-stage3.mjs
node --experimental-strip-types scripts/benchmark-row-tiling.mjs quick
```

Set `CHROME_BIN` to the same headless Chromium executable for both builds. For the baseline, archive `371d55c` into a temporary directory and use the same locked dependencies. Copy `tests/browser/worker-stage3-benchmark.spec.ts` into that archive and build it before running the browser benchmark there. Run the stage-start and candidate browser tests sequentially because the Vite preview shares a loopback port. For the Node comparison, run the candidate benchmark above with `WORKER_BENCH_CASE` set to `manifest`, `worker-preview`, or `handler-run`. Set `WORKER_BENCH_BASELINE_DIR` to the archive to select the old manifest factory and worker entry. The `handler-run` case uses the candidate direct handler as its output oracle in both comparisons.

## Whole-path footprint and speed follow-up

Stage start is `371d55c`. The candidate production sources are `1a28be2`. Both ran as production Vite builds on the same Apple silicon Mac with macOS 15.8 and Chromium headless shell 151.0.7922.34. The comparison reused the same deterministic benchmark fixtures. Footprint and speed ran separately to keep polling overhead out of the speed profile.

### Sampled Chromium physical footprint

The sampler reads macOS `proc_pid_rusage` physical footprint and sums the Chromium browser and all live descendants at each sample. The renderer and the worker's host process are in scope, along with browser overhead, compositor and utility processes in the tree. Node, Playwright, the Vite server and the sampler are outside that tree. Each window starts immediately before the Playwright action and ends after verifying rendered output. Polls target 2 ms. Each case has five repetitions per build. Preview windows include cold open, warm world change, rapid supersession, and return to the editor. The footprint run leaves browser garbage collection on its normal schedule between windows.

Values are median sampled peak MiB with the minimum and maximum in parentheses. Delta is the median increase from the beginning of that window. The ratio divides the stage-start median peak by the candidate median peak.

| Workflow | Stage-start peak | Candidate peak | Stage-start → candidate delta | Peak ratio |
| --- | ---: | ---: | ---: | ---: |
| Page-local preview, cold | 166.48 (166.35–167.31) | 166.38 (166.02–167.53) | 14.64 → 14.77 | 1.001× |
| Page-local preview, warm | 168.59 (167.98–168.92) | 167.99 (167.53–169.90) | 1.66 → 1.47 | 1.004× |
| Page-local preview, supersede | 175.06 (174.52–175.98) | 175.24 (174.18–177.84) | 6.52 → 6.84 | 0.999× |
| Page-local preview, close | 175.31 (175.06–176.40) | 175.35 (174.38–177.98) | 0.41 → 0.11 | 1.000× |
| Fallback preview, cold | 172.68 (172.48–173.74) | 171.67 (171.38–171.84) | 19.41 → 18.88 | 1.006× |
| Fallback preview, warm | 176.74 (175.78–177.32) | 176.03 (175.79–176.63) | 3.94 → 4.34 | 1.004× |
| Fallback preview, supersede | 182.01 (181.31–184.24) | 181.38 (181.18–181.68) | 6.70 → 7.27 | 1.003× |
| Fallback preview, close | 182.04 (181.46–184.32) | 181.54 (181.29–181.79) | 0.08 → 0.11 | 1.003× |
| Tiled simulation, run | 154.07 (153.93–155.57) | 154.17 (153.59–154.24) | 8.08 → 8.23 | 0.999× |
| Tiled simulation, replay | 154.85 (154.51–156.76) | 154.93 (154.65–155.46) | 1.69 → 1.78 | 0.999× |
| Normal simulation, run | 156.84 (156.40–159.37) | 156.79 (156.68–157.45) | 1.97 → 2.02 | 1.000× |
| Normal simulation, replay | 158.63 (157.46–161.90) | 158.81 (158.57–160.06) | 1.98 → 2.03 | 0.999× |
| Large tiled simulation, run | 160.20 (159.84–160.31) | 160.31 (159.62–160.57) | 13.41 → 13.58 | 0.999× |
| Large tiled simulation, replay | 161.03 (160.37–161.13) | 161.24 (160.73–161.43) | 2.45 → 2.64 | 0.999× |
| Large normal simulation, run | 163.46 (162.84–163.51) | 163.51 (161.31–163.93) | 3.08 → 3.91 | 1.000× |
| Large normal simulation, replay | 163.07 (162.77–163.51) | 163.65 (161.15–163.88) | 1.81 → 1.91 | 0.996× |

Preview used 10,000 rows. The standard simulation used 601 rows and 37 worlds, with batches of 36 (tiled) and 32 (normal). Every preview started one real worker, reused it for warm and superseding selections, and closed it on return to the editor. From the start of close to restored editor, the median physical footprint fell 5.22 → 6.17 MiB across builds for page-local preview and 6.08 → 6.02 MiB for fallback. These are process-tree decreases during the close window. OS footprint can retain committed pages after the app releases objects.

The large browser simulation used 2,000 rows and 1,537 worlds, with batches of 128 and 32 and a final batch of one world in both modes. The normal run followed the tiled run on the same page, so their starting footprints include different amounts of previously used browser memory. Compare each mode to the same mode at stage start. The large browser fixture uses one generated column and a sort. The previous 433,769-byte result is for the deeper Node fixture. In the browser fixture, both builds reported 144,500 tiled and 584,000 normal tracked column-buffer bytes.

Across the footprint runs, input-to-output windows collected 6–321 samples, reaching four Chromium processes each time with zero failed PID reads. The largest observed sampling gap was 13.35 ms, so shorter transient peaks can escape detection. The rendered sample values and replay summaries matched across builds. All median total peaks were within 0.6% of stage start. Fallback cold preview's median was 1.01 MiB lower, while its operation deltas overlapped. These measurements establish the observed whole-path footprint at the tested workloads and do not support a 100× reduction.

### Speed profile

The speed probe marks the initiating browser event, the return from the native worker post, the matching worker reply, and the DOM update. The preview marker requires a visible grid for the current draw. Simulation uses the completion and replay output. Playwright separately verifies the rendered values. The event-to-DOM samples exclude Playwright's action dispatch and verification polling. They measure DOM readiness without a paint timestamp. The post-to-reply interval includes worker startup when applicable, transfer, handler execution and scheduling.

Values are milliseconds across five repetitions per build. Event-to-DOM columns show medians and ranges. Candidate phase columns show medians independently, so their sum may differ from the median of the total samples.

| Workflow | Stage start event → DOM | Candidate event → DOM | Speed ratio | Candidate event → post return | Candidate post return → reply | Candidate reply → DOM |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Page-local preview, cold | 83.2 (82.3–84.3) | 82.9 (81.7–84.1) | 1.00× | 4.0 | 19.5 | 59.7 |
| Page-local preview, warm | 12.4 (10.2–12.7) | 10.5 (9.5–13.5) | 1.18× | 0.3 | 1.1 | 9.1 |
| Fallback preview, cold | 82.9 (82.5–99.2) | 82.9 (82.5–83.5) | 1.00× | 3.6 | 30.2 | 49.1 |
| Fallback preview, warm | 28.4 (17.6–32.1) | 22.6 (12.8–29.8) | 1.26× | 0.3 | 10.9 | 6.5 |
| Tiled simulation, run | 26.5 (25.6–27.9) | 27.0 (26.7–29.5) | 0.98× | 1.4 | 24.6 | 0.9 |
| Tiled simulation, replay | 16.1 (15.4–16.3) | 16.1 (15.7–16.3) | 1.00× | 0.4 | 15.4 | 0.3 |
| Normal simulation, run | 26.6 (26.2–27.3) | 26.1 (25.4–27.0) | 1.02× | 0.9 | 24.8 | 0.4 |
| Normal simulation, replay | 16.5 (15.0–17.3) | 16.5 (15.0–17.4) | 1.00× | 0.3 | 15.9 | 0.3 |
| Large tiled simulation, run | 507.3 (506.3–547.3) | 512.7 (507.7–518.8) | 0.99× | 2.6 | 509.3 | 0.8 |
| Large tiled simulation, replay | 16.8 (16.4–18.5) | 18.7 (17.9–18.9) | 0.90× | 1.2 | 17.2 | 0.3 |
| Large normal simulation, run | 552.9 (536.6–797.2) | 549.1 (545.5–551.3) | 1.01× | 2.2 | 546.6 | 0.4 |
| Large normal simulation, replay | 17.8 (16.7–18.9) | 18.8 (17.9–19.4) | 0.95× | 1.1 | 17.3 | 0.3 |

- Cold preview spent the largest measured interval applying the reply and rendering the grid at 49.1–59.7 ms. Warm page-local spent 9.1 ms there and 1.1 ms waiting on the worker. Warm fallback's reused worker took 10.9 ms to reply. The earlier direct Node fallback took 11.48 ms in full target execution. On that separate Node fixture, CPU samples also identify table validation, schema comparison and generated draws as work within the preview pipeline.
- Large simulation spent 494.9 ms tiled and 532.1 ms normal inside the worker's reported run interval, versus approximately 14 ms outside that interval between posting and reply. The deeper Node simulation's three worker-run CPU profiles put about 38–39% of active leaf samples in the binary column kernel and 34–36% in Gaussian sampling, stream hash, and the draw wrapper combined. Short replays spent most of their time in the worker round trip, which starts a fresh worker.
- Large-run Playwright verification trailed DOM readiness by 252–293 ms median on the candidate. This polling delay is separate from the app's worker and rendering phases. Event-to-DOM ranges overlap between builds throughout. Large tiled replay took 1.9 ms longer at the median, with overlapping ranges.

### Follow-up reproduction

Copy `tests/browser/worker-stage3-benchmark.spec.ts`, `tests/browser/worker-benchmark-probe.ts`, and `scripts/sample-chromium-footprint.py` into the stage-start archive. Build both revisions with the same dependencies and use the same `CHROME_BIN`. Run the following separately in each build, with one Vite preview at a time. The Node CPU profiles are separate from the timed Chromium comparisons.

```sh
WORKER_BENCH_PROBE=footprint yarn test:browser tests/browser/worker-stage3-benchmark.spec.ts --workers=1 --repeat-each=5
WORKER_BENCH_PROBE=speed yarn test:browser tests/browser/worker-stage3-benchmark.spec.ts --workers=1 --repeat-each=5

export WORKER_BENCH_BROWSER_RUN_ROWS=2000
export WORKER_BENCH_BROWSER_WORLDS=1537
export WORKER_BENCH_BROWSER_TILED_BATCH=128
WORKER_BENCH_PROBE=footprint yarn test:browser tests/browser/worker-stage3-benchmark.spec.ts --grep 'browser simulation' --workers=1 --repeat-each=5
WORKER_BENCH_PROBE=speed yarn test:browser tests/browser/worker-stage3-benchmark.spec.ts --grep 'browser simulation' --workers=1 --repeat-each=5

mkdir -p /tmp/attainmesh-preview-cpu /tmp/attainmesh-run-cpu
WORKER_BENCH_CASE=handler-preview-phases WORKER_BENCH_TRIALS=35 node --cpu-prof --cpu-prof-dir=/tmp/attainmesh-preview-cpu --experimental-strip-types scripts/benchmark-worker-stage3.mjs
WORKER_BENCH_CASE=handler-run node --cpu-prof --cpu-prof-dir=/tmp/attainmesh-run-cpu --experimental-strip-types scripts/benchmark-worker-stage3.mjs
```

The Chromium runs passed 20 footprint checks and 20 speed checks on each build, including the standard and large cases. Footprint lines report the sampled window peak, entry and exit footprint, sample count, maximum gap, and worker lifecycle. For the speed total, sum event-to-post, native post call, post-return-to-reply and reply-to-DOM within each trial, then take the median.
