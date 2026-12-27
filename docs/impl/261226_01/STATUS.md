# Stage 0 / Set 261226_01 — progress and completion ledger

## Current state

Increment 01 was accepted by the user. Increment 02 is implemented and verified, awaiting acceptance. Stage 0 remains open; do not start increment 03 without direction.

## Inventory and visual reference

- The checkout contains a minimal `package.json` (name, version, author and MIT license), documentation, and examples; no application source or test harness was found. Preserve existing metadata. An unrelated untracked Excel temporary file was already present and was left untouched.
- CodeGraph was consulted first: `codegraph status` reports an up-to-date index with 0 files, nodes and edges; `codegraph files` returned no indexed files. The index provides no source context yet.
- `docs/design/ui-concepts.html` describes three reference directions: a policy comparison workspace, graph studio with hierarchy/canvas/inspector, and a guided simulation lab. The reference explicitly uses synthetic data. Its source was inspected; a visual browser inspection was blocked by the browser's local-file URL policy, so visual appearance has not been verified. The reference is illustrative; the specification and approved defaults prevail over its older example assumptions.

## Proposed preflight and implementation plan

1. After approval, audit compatible exact versions, licenses, direct/peer/transitive runtime dependencies and separate development dependencies for SolidJS, Vite, TypeScript and the browser/Node test tools; present exact package selection before installing. Use native CSS and browser controls, no large UI kit, external assets, telemetry or XLSX runtime. Consider other candidate libraries only when justified.
2. Establish a small client-only scaffold: `src/model/` for framework-independent canonical types and commands, `src/services/` for typed jobs, diagnostics and a clearly labeled fixture adapter, `src/ui/` for Solid projections, and synthetic fixtures plus focused tests in `tests/`. Exact file names may follow the chosen tools. No financial evaluator or WASM implementation.
3. Define opaque stable IDs; typed tables, columns and keys; node/port/edge and program kinds; generator/curve/asset references; draft revisions and separate view metadata. Jobs carry job ID and draft revision; responses distinguish fixture/demo data, diagnostics, failure and cancellation. Invalid drafts retain diagnostics; results from mismatched revisions remain explicitly stale and never become current.
4. Use the same small synthetic typed-node fixture for both graph candidates: stable externally assigned IDs, compatible and incompatible port connections, node/edge creation and deletion, drag/pan/zoom, selection, cancellation, command-based undo/redo, keyboard/accessibility, controlled state and disposal. Test rejected edges leave the canonical draft unchanged, and undo/redo restores IDs and structure. Compare Solid Flow and Drawflow in isolated prototypes after approval; preserve prototype files, and do not install both as production dependencies. Record effort, adaptations, compatibility, license/dependency burden, measured production gzip, interactions and memory. Seek explicit approval of exact winner/version and any dependency exception before production adoption.
5. Establish reproducible production measurement: report raw and gzip JS by distinct chunk and cold Quick load path, with CSS/assets and eventual WASM separately; compare against 100 KiB cold Quick and 250 KiB complete distinct MVP JS targets. On a recorded 60 Hz device/browser, use a 40-source fixture and a larger synthetic 1,000-row, 100-node/150-edge stress probe; specify warmup, repetitions and frame-time distribution, interaction workload and observable memory. These are targets, not measurements.
6. Add the approved build, typecheck, Node and browser interaction harness, a sample fixture and local dev command. Run focused tests, then actual build/typecheck/test commands and production measurements; document exact outputs, dependency audit, limitations and approval outcomes here. Stop at increment 01; no numerical claims or later increment work.

## Checklist and evidence

- [x] Read stage README, increment 01, common prompt, dated plan and candidate specification; inspect checkout and CodeGraph index.
- [x] Record a resumable preflight plan before implementation.
- [x] Obtain preflight and isolated prototype approval.
- [x] Obtain exact production tooling approval.
- [x] Audit pinned comparison dependencies and recover the missing optional build notices.
- [x] Implement the production scaffold and contracts after tooling approval.
- [x] Compare both graph candidates through the same browser sequence and workload.
- [x] Obtain production approval of the recommended graph pin.
- [x] Run the isolated production build, strict typecheck and focused browser checks.
- [x] Verify the production scaffold and fixture service after implementation.
- [x] Measure the comparison build, headed drag frame distribution and retained JS heap.
- [ ] Measure the production Quick and workbench baseline as their increments deliver them.
- [x] Obtain increment 01 acceptance from the user.
- [ ] Obtain increment 02 acceptance; stage visual gate remains open until all six increments and their tests pass.

## Verification, performance and blockers

Registry metadata was inspected with `npm view` and an isolated prototype dependency tree installed with `npm install --ignore-scripts --no-audit --no-fund` under `prototype/`; no production manifest was changed. The isolated lockfile and `dependency-tree.json` record the resolved graph. The prototype uses Solid 1.9.21, Solid Flow 0.2.6, Drawflow 0.0.60, Vite 8.4.6, vite-plugin-solid 2.11.17, TypeScript 5.9.3 and Playwright 1.66.1. These are experimental versions, not approved production selections. Solid Flow 0.2.6 is MIT, has five direct runtime dependencies and peers on Solid >=1.8; Drawflow 0.0.60 is MIT and declares no dependencies. The installed Solid Flow README calls the project alpha. Solid Flow 1.0.4 instead requires Solid 2 and @solidjs/web 2, while vite-plugin-solid 2.11.17 declares Solid ^1.7.2; compatibility for that newer combination is not established. `@xyflow/solid` returned npm 404; the actual package used is `@dschz/solid-flow`.

`npx vite build` succeeded on Node v26.7.0 / npm 12.0.2 / Darwin arm64: combined preliminary page JS 223.88 kB raw / 66.94 kB gzip, CSS 16.53 kB raw / 2.99 kB gzip, HTML 0.36 kB raw / 0.26 kB gzip. This build includes both graph libraries in one page, is not a cold Quick or per-library comparison, and cannot establish any budget or winner. The prototype currently only attempts initial rendering; the comparable interactions, browser execution, independent bundles, dependency license audit, frame distribution and memory measurements remain outstanding. No functional tests or application build have been run. Visual browser inspection was blocked as described above. Exact production package versions, graph selection, test harness and baseline device/browser remain unapproved.

## Solid 2 comparison continuation

The user requested the latest SolidJS and a matching graph library. The Solid 1 prototype is retained; `prototype-solid2/` is a separate, experimental Solid 2 probe. Registry metadata and installed documentation identify the official successor to `vite-plugin-solid` as `@solidjs/vite-plugin` 3.0.1, which declares Solid 2, @solidjs/web 2 and Vite 8/9 peers. Solid Flow 1.0.4 explicitly pairs with Solid 2. The isolated lockfile pins Solid 2.0.6, @solidjs/web 2.0.6, Solid Flow 1.0.4, Drawflow 0.0.60, Vite 8.4.6, @solidjs/vite-plugin 3.0.1, TypeScript 5.9.3 and Playwright 1.66.1. These are candidates, not approved production dependencies. Solid Flow 1.0.4 declares two direct runtime dependencies (@xyflow/system 1.0.1 and @solid-primitives/event-listener 3.0.0), plus Solid and web peers; Drawflow declares none. `npm ls --all --json` is saved as `prototype-solid2/dependency-tree.json`; `node audit.mjs` generated `licenses.json`, reporting 65 installed packages, 26 marked runtime and no missing manifest license fields. This is an inventory, not completed license or legal review; platform-optional packages absent from this machine are not covered.

On Darwin arm64, Node 26.7.0 and npm 12.0.2, `npx vite build` first failed because Solid 2 no longer exports `onMount`; after adapting the probe it passed. The successful build reports shared entry JS 2.99 kB raw / 1.47 kB gzip, shared web JS 86.64 / 32.59 kB, Solid Flow chunk 206.85 / 68.73 kB, Drawflow chunk 46.69 / 9.10 kB; entry CSS 0.11 / 0.12 kB, Solid Flow CSS 16.12 / 2.83 kB, Drawflow CSS 1.93 / 0.66 kB. These are Vite's decimal kB display, per-file gzip, and include shared chunks only once. The isolated Solid path therefore totals approximately 102.79 kB gzip JS and Drawflow 43.16 kB; this is a two-node graph page, not the Quick workspace or a complete MVP budget measurement.

Actual browser smoke check on the local production preview: both rendered the same two-node, one-edge graph, and dragging the source visibly moved its edge. Solid Flow's accessibility tree exposed handle buttons and an edge description; Drawflow exposed generic node containers. This is a preliminary observation, not an accessibility audit. Both paths still lack the specified comparable controlled-state proof, stable external ID handling for Drawflow, create/connect/reject/delete, custom typed ports, cancellation, command undo/redo, keyboard verification and disposal. No 40-source or stress fixture, frame distribution, interaction timing or memory measurement exists. Browser version, device refresh and representative workload have not been established. The graph decision and production tooling approval must wait for that evidence; Solid Flow 1.0.4 is the leading candidate for the requested latest Solid version, not an accepted winner. No production scaffold or tests have been added.

## Comparison continuation: fixture, license inventory and measurements

`prototype-solid2/src/fixture.ts` now supplies both candidates the same 40-node/39-edge and 100-node/150-edge synthetic fixtures. The Drawflow adapter translates external fixture IDs into its internally assigned IDs; this is not yet a tested controlled-state bridge. `npx vite build` passed (77 modules, 108 ms reported by Vite). Its latest chunks are shared entry JS 3.02 kB raw / 1.49 kB gzip, shared web 86.64 / 32.59 kB, fixture 0.37 / 0.27 kB, Solid Flow 206.74 / 68.69 kB, Drawflow 46.78 / 9.14 kB; CSS is entry 0.11 / 0.12 kB, Solid Flow 16.12 / 2.83 kB and Drawflow 1.93 / 0.66 kB. File gzip values are decimal kB as displayed by Vite; graph path totals including each shared JS chunk once are Solid 103.04 kB and Drawflow 43.49 kB. These are graph probes, not Quick or MVP measurements.

The comparison script `measure.mjs` used a local Vite production preview, headless Chromium 151.0.7922.34, 1280×800 viewport, Darwin arm64, with one warmup and five measured 30-step mouse drags per fixture. All ten recorded alternating drags per candidate moved the target, and no page errors were observed. Each row pools 150 animation-frame intervals; values are milliseconds p50/p95/p99/max:

| Candidate | Fixture | Frame intervals | Observed JS heap range (bytes) |
|---|---|---|---|
| Solid Flow | 40/39 | 16.7 / 16.8 / 17.4 / 17.5 | 8,273,212–11,255,761 |
| Drawflow | 40/39 | 16.7 / 16.9 / 17.4 / 17.6 | 4,008,888–5,237,232 |
| Solid Flow | 100/150 | 16.7 / 17.0 / 17.5 / 17.6 | 13,231,006–21,907,702 |
| Drawflow | 100/150 | 16.7 / 16.9 / 17.1 / 17.6 | 3,283,296–5,293,968 |

Raw observations are retained in `prototype-solid2/measurement-v3.json`. The earlier `measurement.json` has a frame-loop error; `measurement-v2.json` corrected it but two Drawflow repetitions per fixture did not move the node because the path accumulated displacement. Neither earlier file supports a comparison. The corrected run is headless on an unspecified physical device/refresh rate, has short scripted drags and approximate `performance.memory` heap values without GC control; it does not prove the 60 FPS target, real device behavior, 1,000 table rows, router performance or accessibility. It is not an accepted performance baseline.

License inventory: all 95 lockfile entries, including cross-platform optionals, declare one of MIT, ISC, BSD-3-Clause, Apache-2.0, MPL-2.0 or 0BSD; 65 packages installed locally and none lacked a license field. Runtime packages declare MIT, ISC or BSD-3-Clause; MPL-2.0 is present in development tooling (`lightningcss`). Installed package directories were checked for license/notice filenames: three optional development packages (`@napi-rs/wasm-runtime`, `@solidjs/compiler-darwin-arm64`, `@solidjs/compiler-wasm32-wasi`) did not contain a matching filename. Their lockfile metadata says MIT, but the notices/source and distribution obligations require follow-up; this inventory is not a completed license review. Preserve notices when choosing a production set. `licenses.json`, `package-lock.json` and `dependency-tree.json` retain the inventory and exact dependency graph.

Still required before a defensible graph recommendation: equivalent actual create/connect/reject/delete, typed custom nodes/ports, event cancellation, selection, keyboard accessibility, canonical command integration and undo/redo, external IDs, disposal and comparative integration effort; a representative physical device and complete performance protocol; resolve missing optional package notice evidence. No production tooling or graph winner has been approved, and no implementation increment has passed.

## Further interaction and license observations

`interaction.mjs` was run against the production preview using headless Chromium 151.0.7922.34. Its corrected output is `interaction-results-v2.json` (the earlier `interaction-results.json` used an overly broad Solid Flow ancestor selector and did not use Drawflow's documented Ctrl+wheel gesture). Both candidates selected the clicked node and changed zoom with their respective gestures. ArrowRight moved the selected Solid Flow node; it did not move the Drawflow node in this probe. Delete reduced Drawflow's visible node count from 40 to 39; the Solid Flow count remained 40 after 300 ms. No page errors occurred. These are observations of the current adapters, not a finding that either library cannot support the missing behavior; no command bridge, undo/redo, selection semantics or accessible alternative has been established. Pan, connections, validation, cancellation and disposal still require comparable tests.

`sysctl -n machdep.cpu.brand_string hw.memsize` identifies the machine as Apple M3 with 17,179,869,184 bytes RAM. `system_profiler SPDisplaysDataType` identifies a built-in 2560×1664 display but did not report its refresh rate. The recorded Chromium runs were headless; this does not establish the specified representative 60 Hz physical-display baseline.

Registry metadata maps the missing optional compiler package notices to `solidjs/solid` and the wasm runtime notice to `napi-rs/napi-rs`. Their upstream default-branch license files are MIT: https://github.com/solidjs/solid/blob/main/LICENSE and https://github.com/napi-rs/napi-rs/blob/main/LICENSE. This resolves the location of upstream license texts, but neither was verified against a release-specific source revision or packaged as a notice; preserve and verify the exact notices when producing an approved production dependency lockfile. The development-only MPL-2.0 package and platform-specific dependencies remain separate from frontend runtime. This is an engineering inventory, not a legal determination.

## Final comparison plan

Use one command model for both adapters and exercise it through the isolated browser UI, including native graph gestures. Retain fixture IDs and typed ports across undo and redo. Rebuild production chunks, collect foreground frame and retained heap samples on the M3 host, and map the missing optional notices to the exact published revisions. Record any adapter limitations alongside the proposed pins before adoption.

## Decision for approval

Approve `solid-js@2.0.6`, `@solidjs/web@2.0.6` and lazy-loaded `@dschz/solid-flow@1.0.4` as frontend runtime dependencies. Approve `vite@8.4.6`, `@solidjs/vite-plugin@3.0.1`, `typescript@5.9.3` and `@playwright/test@1.66.1` as development dependencies. Use Node's built-in test runner for headless model and service tests. The Solid compiler plugin sets a Node floor of 22.12.0. Verification ran on Node 26.7.0 and npm 12.0.2. Drawflow and its `@types/drawflow@0.0.12` package belong to the comparison only.

Recommend Solid Flow because the same canonical interactions use a smaller adapter and retain native keyboard movement, selection and controlled membership. The comparison adapters contain 30 lines for Solid Flow and 82 for Drawflow, including imports and markup. Solid Flow accepts external node and edge IDs directly and can reject typed links before insertion. Drawflow requires translating generated IDs, removing rejected native links after insertion, and replaying its DOM projection for external edits. The current Drawflow replay can replace node focus or selection. The common keyboard controls exercise accessible create, connect and history actions. Solid Flow's default native handle label remained “Handle” despite the typed label passed by the probe. Direct handle keyboard operation, screen reader behavior and touch remain follow-up work for the workbench.

Solid Flow declares two direct runtime dependencies, `@xyflow/system@1.0.1` and `@solid-primitives/event-listener@3.0.0`, with the existing Solid and web peers. The tree includes the xyflow/D3 packages and their types. Drawflow has zero declared runtime dependencies. No exception to the two-direct-dependency guideline is needed. Pin the graph version and keep the adapter boundary because Solid Flow 1.x follows Solid 2's current APIs and its transitive tree is larger. Drawflow remains the lighter measured option.

## Final comparison verification

`npx tsc` and `npx vite build` passed. `node check.mjs` passed the same browser sequence for both candidates against the Vite production preview. It covered stable external node IDs after undo, native drag-to-connect and cancellation on blank space, incompatible typed connection rejection, create, native keyboard deletion with incident edge removal, selection, undo/redo, command-based keyboard controls, drag with position undo, pan, zoom, and unmount/remount with the current draft intact. No page errors were recorded. Unmount checks verify DOM removal and clean remount. They do not measure retained listeners or prove leak freedom. The commands and fixtures are in `prototype-solid2/`, with test results in `command-results.json`.

`node representative.mjs` ran on Apple M3, 16 GiB RAM, macOS 15.8, built-in display at 60 Hz as reported by CoreGraphics, headed Chromium 151.0.7922.34 at 1280×800. The local cached Chromium was supplied through `CHROME_BIN` to the pinned Playwright harness. Each candidate and load used a fresh page, one warmup and five alternating 30-step drags. Each row contains 145 frame intervals. Retained JS heap is measured after forced Chromium GC following each drag. It excludes native, GPU and process memory and does not capture peaks. The stress route includes an actual 1,000-row synthetic HTML table.

| Candidate | Nodes / edges / table rows | Frame ms p50 / p95 / p99 / max | Median retained JS heap |
|---|---|---|---:|
| Solid Flow | 40 / 39 / 0 | 16.70 / 17.50 / 17.70 / 17.70 | 6,983,592 bytes |
| Drawflow | 40 / 39 / 0 | 16.70 / 16.80 / 17.70 / 17.70 | 2,970,200 bytes |
| Solid Flow | 100 / 150 / 1,000 | 16.70 / 16.80 / 17.40 / 17.70 | 12,576,344 bytes |
| Drawflow | 100 / 150 / 1,000 | 16.70 / 16.80 / 17.00 / 17.30 | 4,000,140 bytes |

Drawflow used 43% and 32% of Solid Flow's median retained JS heap in these two workloads. Frame timing stayed close to the 60 Hz interval in both. The sample measures short node drags on one device. Longer sessions, router gestures, editing throughput and the integrated app remain separate measurements. Raw frame samples, heap readings and actual request paths are in `representative-with-table.json`.

| Production path | JS raw bytes | JS gzip bytes | CSS raw bytes | CSS gzip bytes |
|---|---:|---:|---:|---:|
| Cold prototype entry | 93,724 | 35,071 | 367 | 228 |
| Solid Flow path including shared entry | 300,938 | 102,996 | 16,490 | 3,019 |
| Drawflow path including shared entry | 141,789 | 44,530 | 2,303 | 893 |
| All distinct comparison chunks | 349,003 | 112,455 | 18,426 | 3,684 |

Chunk counts follow Chromium's fresh-page requests. Gzip uses Node zlib level 9 per file, with shared files counted once per path. The entry fetched `index-Bm1OC1wA.js` and `fixture-DvoJ_I7a.js` without either graph chunk. No worker glue or WASM shipped in this build. The 100 KiB cold Quick and 250 KiB complete MVP budgets still apply to the actual application.

The pinned comparison lock has 96 package entries after adding Drawflow's development types. All have license identifiers. `node audit.mjs` verified 66 packages installed locally, 26 recorded as runtime, with no missing license fields. Solid, Solid web and both graph candidates ship MIT license files. Runtime entries use MIT, ISC or BSD-3-Clause. The development tree additionally includes Apache-2.0, 0BSD and MPL-2.0 (Lightning CSS). The three optional development artifacts missing license files now have exact release-source MIT notices, identified through npm `gitHead` and preserved with provenance in `prototype-solid2/notices/`. The installed tree and cross-platform lock entries are documented. The approved production lock and its shipped notices will be verified against the final dependency set.

The user subsequently approved these exact pins. The production implementation and checks are recorded below.

## Approved production scaffold plan

The user approved all recommended pins, including Solid Flow 1.0.4, and authorized finishing increment 01. Keep the existing package metadata, add the approved pins and lockfile, and establish local Vite, strict TypeScript, Node test and Chromium test commands. Add a headless project contract and typed job/result boundary, an isolated immutable synthetic fixture, and a minimal local browser entry to load the fixture and request its labeled example result. Verify rejection, cancellation and job/revision matching in Node, then verify the production browser path, local-only requests and initial chunk sizes. Record the evidence here before the increment acceptance decision.

## Production scaffold evidence

- Root `package.json` keeps the original metadata and adds exact approved runtime and development pins, Node floor, and local scripts. The root lock contains 94 package entries, 25 in the runtime tree, with declared licenses for all entries. Solid Flow 1.0.4 is locked. The root tree contains no Drawflow package. The Vite build emits `dist/.vite/license.md` with the MIT notices for the three bundled Solid packages. The version-specific optional build notices remain available in `prototype-solid2/notices/`.
- `src/model/project.ts`, `src/services/run.ts`, and `src/services/fixture.ts` implement the framework-independent draft and service contracts. The small `src/ui/` entry loads the local sample and exposes a labeled fixture result. The [scaffold and contracts](scaffold-contracts.md) describe the boundaries, usage, and future integration points.
- `npm install --ignore-scripts --no-audit --no-fund` installed 64 packages. The initial offline install encountered an uncached manifest. `npm ls --all --json` completed and the lock audit found no missing declared license identifiers.
- A local Vite dev smoke check on port 4181 served the fixture entry and the Vite client module. `npm run typecheck` passed with strict TypeScript. `npm test` passed all five Node tests, including the exact sample keys and response, invalid draft diagnostics, unsupported draft and scope, cancellation, and stale job/revision protection. `npm run build` passed with 54 modules transformed.
- `CHROME_BIN=<local Chromium> npm run test:browser` passed the production preview test in headless Chromium 151.0.7922.34. Keyboard input loaded the sample and showed the labeled fixture result. No page errors occurred. The only observed requests were `/`, `/assets/index-CPrFKflS.js`, and `/assets/index-DwZX2Uhq.css`, all to loopback.
- `npm run measure:bundle` measured 33,069 raw / 13,332 gzip bytes of JS (13.0 KiB gzip) for both cold entry and all distinct scaffold JS. CSS was 379 raw / 260 gzip bytes and HTML was 404 raw / 275 gzip bytes. Node zlib level 9 was used per file. No fonts, image assets, worker, or WASM loaded. This establishes the scaffold figure. The complete Quick/MVP budgets and graph/router measurements still apply as those surfaces are delivered. The earlier headed comparison remains the recorded graph candidate baseline.
- The fixture adapter accepts only the supplied synthetic project and scope. Full authoring and semantic validation, performance of longer workbench sessions, and accessibility beyond the tested keyboard path remain open. The design reference was reviewed through its source as noted above.

Implementation checklist items for increment 01 have evidence. Increment and stage acceptance are separate, and increment 02 awaits explicit direction.

## Focused validation

The review compared the scaffold, locked packages, prototype source, tests and recorded evidence with [increment 01](01-visual-contracts-tooling.md), the [common prompt](../COMMON-PROMPT-261226.md) and the candidate specification. The root scaffold retains the approved pins. The installed tree matched the lock, and the built license report covered the three Solid packages in the scaffold bundle. The isolated comparison retains its larger dependency set and optional build notices. The license report and the repeatable bundle measurement are worthwhile additions to the basic scaffold tooling.

- Corrected the fixture eligibility guard so display-label edits and different object property insertion order leave the fixed example available. The adapter still requires the original revision and supported request scope and blocks semantic changes such as a changed quota, even if the caller did not bump the revision.
- Corrected response acceptance so completion for an invalid draft is rejected even if its job, project and revision still match. Matching diagnostics can still be shown. Expanded the tests to check the same-revision invalidation, warning-only diagnostics, wrong project identity, and restricted fixture scope directly.
- Extended the production browser test to exercise keyboard reload and confirm that every observed request is a bodyless, query-free GET to the local preview. Extended the isolated comparison to verify successful keyboard connect, undo and redo for both candidates. The production fixture is an explicit local demo. Graph probes and their test controls are isolated under `prototype-solid2/`.

| Focused check | Observed outcome |
| --- | --- |
| `npm run typecheck` | Passed |
| `node --experimental-strip-types --test tests/unit/fixture.test.mjs` | 7 passed |
| Targeted regression check in a scratch copy with the former comparison and response guard restored | Both new regression tests failed for the expected behavior gaps. |
| `npm run build` | Passed, 54 modules transformed |
| Local Vite dev smoke check with `vite --host 127.0.0.1 --port 4181 --strictPort` | Served the fixture HTML, Vite client and transformed fixture entry. |
| `CHROME_BIN=<local Chromium> npm run test:browser -- tests/browser/fixture.spec.ts` | 1 passed in Chromium 151.0.7922.34. Requests were `/`, `/assets/index-BrgUX1r0.js` and `/assets/index-DwZX2Uhq.css`. |
| `npm run measure:bundle` | Scaffold cold and distinct JS both 33,497 raw / 13,481 gzip bytes. CSS 379 raw / 260 gzip bytes. HTML 404 raw / 273 gzip bytes. Node zlib level 9. |
| Prototype `npx tsc`, `npx vite build` and `node check.mjs` against the local preview | Both adapters passed the revised comparison on Chromium 151.0.7922.34. The verification run wrote its result in a scratch directory to preserve the original observation. |
| `npm ls --all` and saved prototype measurement review | Root lock has 94 dependencies, including 25 runtime entries and no Drawflow. Rebuilt prototype chunk sizes and recalculated frame percentiles and heap medians match the recorded tables. |

Validation used Node 26.7.0 and npm 12.0.2 on macOS arm64. The headed timings were reviewed from saved samples. The short sampling window can include idle frames, and the larger sample has cyclic links for rendering stress. Treat it as a candidate comparison. Integrated Quick and MVP budgets, graph and router frame targets, native keyboard graph behavior and broader accessibility remain future gate work. See the [graph comparison reproduction commands](prototype-solid2/README.md) and the [scaffold guide](scaffold-contracts.md).

## Increment 02 plan

Increment 01 was accepted by the user. Build the responsive shell around the existing fixture draft and a shared view state with Quick as default, optional project tree and inspector, breadcrumbs and collapsible results/diagnostics. Project tree groups expose current tables and programs and honest empty states for other assets. Keep selection across mode changes, use a lazy Graph module and preserve the existing fixture service. Use native accessible controls, responsive CSS and local assets. Verify keyboard navigation, panel toggles, selection and fixture persistence, viewport behavior, and cold-request separation using the existing Playwright harness. Record actual build, tests and bundle evidence before stopping at increment 02.

## Increment 02 evidence

The user accepted increment 01 and authorized increment 02. Inspected the HTML concept source and the generated light and dark workbench reference images. The shell uses the light reference's local workspace, left hierarchy, central workspace, inspector and bottom diagnostics direction.

- Added Quick/Table/Graph navigation, sample draft in shared in-memory state, project hierarchy, selectable graph node, inspector, breadcrumbs, and collapsible results/diagnostics. Panels start closed for the novice view and can be resized on desktop. Narrow layouts stack panels. Empty project and empty asset states are explicit. The fixture service and its labeled result remain in use.
- `npm run typecheck` and `npm run build` passed. `npm test` passed all seven Node tests. `CHROME_BIN=<local Chromium> npm run test:browser` passed three browser tests on Chromium 151.0.7922.34, including keyboard selection, in-memory project/selection persistence across modes, collapsible panes, 375×812 layout and local fixture requests. Browser requests prove the Graph and Inspector chunks are absent on cold Quick and fetched after opening each surface.
- `npm run measure:bundle` reported cold JS 41,969 raw / 16,388 gzip bytes; all distinct JS 43,621 raw / 17,366 gzip bytes. Graph JS is 779 raw / 483 gzip bytes and inspector JS 873 raw / 495 gzip bytes. CSS is 3,753 raw / 1,410 gzip bytes, HTML 404 raw / 276 gzip bytes. Gzip level 9 per file. No worker or WASM is present. This shell baseline is below the 100 KiB cold target; the complete MVP budget remains open.
- The graph is a selectable presentation of the fixture nodes, not the full editable graph canvas. The table is read-only. Generator, policy, snapshot and results hierarchy entries show existing data or empty states, with authoring and richer views left to their ordered increments. No graph/router frame-rate measurement was made for this shell. Increment 02 acceptance and the overall visual stage gate remain open.
