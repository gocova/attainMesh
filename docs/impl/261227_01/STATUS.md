# Set 01 progress

## Increment 01 plan — retained workbench baseline

- [x] Trace the retained project, fixture service and UI paths with CodeGraph and inspect the visual reference and existing regression coverage.
- [x] Record toolchain versions and compare the root npm and Yarn dependency graphs before reconciling the root lockfile and live Yarn commands; leave prototype locks intact.
- [x] Verify a frozen Yarn installation, typecheck, unit tests, production build, browser regressions and bundle measurement; compare with the v0.4 shell baseline.
- [x] Record actual behavior, performance evidence, limitations, checklist and completion ledger; stop before increment 02.

Prerequisites: v0.4 increment 01 accepted; increment 02 implemented and verified, acceptance still open. No editor, kernel, provider or dependency upgrade is in scope. The current worktree was clean at the start of this increment.

### Pre-reconciliation inventory

Node 26.7.0, Yarn Classic 1.22.22, npm 12.0.2 (macOS arm64). Before changes, `yarn list --depth=0 --json --offline` and root npm lock `packages` each contain the same 94 name/version entries, including platform optionals; the installed `npm ls --all --json` reports no problems. This comparison establishes package/version parity, not equality of lockfile metadata or every dependency edge. Direct approved pins remain unchanged. The npm lock was introduced in commit `d654b29` by gonzalo covarrubias, predating this work. Historical prototype locks are independent.

CodeGraph reports 24 indexed files, current with an earlier index engine; `explore RunService Project`, `impact RunService`, and `affected src/services/fixture.ts` trace the project/draft contracts through the fixture service and UI to `tests/unit/fixture.test.mjs`. Browser coverage exercises navigation, shared selection and fixture labeling. Inspected the generated light commercial-graph reference: hierarchy, central graph, inspector and lower pane are aspirational; the retained baseline is a smaller selectable fixture shell.

A clean scratch installation using `yarn install --frozen-lockfile --offline --non-interactive` succeeded after copying the existing user Yarn v6 cache into `/tmp/attainmesh-yarn-cache` and passing `--cache-folder /tmp/attainmesh-yarn-cache`. Without that cache Yarn selected an empty writable cache and could not fetch Solid Flow offline; an online retry failed DNS for registry.yarnpkg.com. The existing root install also reported up-to-date under frozen offline install. Thus the lock is reproducible from the populated cache; a clean network-backed install remains unverified here.

## Increment 01 evidence and completion ledger

**Status:** baseline verification completed; v0.4 increment 02 acceptance remains open, and the overall Set 01 gate is not complete. This verification does not imply acceptance of that historical increment. Next prompt is [02-columnar-core](02-columnar-core.md); it has not been started.

- Removed the root npm lock after recording parity and successfully installing the Yarn graph in a clean scratch directory. `playwright.config.ts` now starts its preview with Yarn. No production behavior or dependency pins changed; both isolated prototype lockfiles remain untouched.
- `yarn typecheck` passed; `yarn test` passed 7/7 unit tests; `yarn build` passed (57 modules); `CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' yarn test:browser` passed 3/3 on Chrome 159.0.8154.113. The first browser attempt was blocked by sandbox loopback `EPERM`; the permitted retry passed. Browser tests exercise Quick/Table/Graph navigation, keyboard node selection retained across modes, panels, narrow viewport, local requests, and the explicit fixture/no-simulation label. Unit tests cover fixture identity, leading-zero keys, label and object-key order invariance, invalid drafts, scope, cancellation and stale responses. Table rows render in source order; there is no user-facing sorting feature in this baseline.
- `yarn measure:bundle` using per-file gzip level 9 measured cold JS 41,969 raw / 16,388 gzip bytes and all distinct JS 43,621 raw / 17,366 gzip bytes, exactly matching the v0.4 increment 02 record. Graph is 779 / 483 bytes, inspector 873 / 495, CSS 3,753 / 1,410, HTML 404 / 276 (raw / gzip). Cold JS remains below 100 KiB; no new runtime performance or frame-rate benchmark was performed.
- The sample and its fixed result are fixture-only; Graph is a selectable projection, Table is read-only, and real execution, editing, broader accessibility and integrated performance gates remain future work. The frozen clean install was validated from the existing cache, not from the unreachable registry. Dependency parity compares name/version sets, not all edges or metadata.

## Independent review

- Compared the final changes with Prompt 01 and the migration matrix. Root lockfile removal and the Playwright preview switch satisfy the tooling requirement. The test sources and assertions are unchanged. Playwright's preview command lives in the test configuration, and the production source and build configuration have no changes for this prompt.
- Ran `codegraph sync`, `codegraph explore RunService Project`, `codegraph impact RunService`, and `codegraph affected src/services/fixture.ts`. The fixture service still sits behind the run interface, and its caller and unit tests carry forward. The fixture-only behavior described above matches the source.
- Compared `yarn list --depth=0 --json --offline` with `git show HEAD:package-lock.json` from the pre-migration checkout. All 94 name/version pairs matched. In an empty scratch checkout with the populated cache, `yarn install --frozen-lockfile --offline --non-interactive --cache-folder /tmp/attainmesh-yarn-cache` passed and left `yarn.lock` byte-for-byte identical. `npm ls --all --json` reported no problems, and all 64 installed package paths and versions matched the old npm lock on macOS arm64. The comparison covers package identities and local install placement. A clean install from the registry remains unverified.
- `yarn typecheck`, `yarn build`, and `yarn measure:bundle` passed with both the existing installation and the clean cached install. `diff -qr` found identical `dist` output across the two builds, including the license report. Bundle sizes matched the v0.4 shell baseline.
- `CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' yarn test:browser tests/browser/fixture.spec.ts tests/browser/shell.spec.ts` passed all three cases against the changed preview on Chrome 159.0.8154.113 after a retry with loopback access. Existing assertions cover fixture labeling and local GET requests, shared keyboard selection, on-demand chunk loading, panel controls, and narrow layout. The earlier seven unit results remain recorded above. The review inspected those assertions and limited test execution to the browser cases that use the changed launcher.
- The historical scaffold guide still presented `npm ci` as a fresh-checkout command. Added a link to the live Yarn workflow below and kept the historical reproduction steps. Clarified the timing of the pre-migration npm and lockfile observations in the migration README.

## Current root workflow

From a fresh root checkout with Yarn Classic 1.22.22, run `yarn install --frozen-lockfile` and `yarn dev` for local development. For an offline install, add `--offline --non-interactive --cache-folder <populated-cache-folder>` to the install command. The verified offline procedure requires the dependencies to be present in that cache.

Run `yarn typecheck`, `yarn test`, and `yarn build` to reproduce the baseline checks. After building, run `yarn test:browser tests/browser/fixture.spec.ts tests/browser/shell.spec.ts` and `yarn measure:bundle`. Use `yarn playwright install chromium` to install the harness browser, or set `CHROME_BIN` to an existing Chromium executable. The preview uses loopback port 4180.
