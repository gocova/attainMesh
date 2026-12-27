# v0.4 to v0.5 world-aware columnar migration

- [Migration prompt](MIGRATION-PROMPT.md)
- [Migration matrix and decisions](MIGRATION-MATRIX.md)
- [Candidate specification](../../../initial_specs/attainmesh-spec-v0.5.md)
- [Forward roadmap](../../README-261227.md)
- [v0.4 stage evidence](../../261226_01/STATUS.md)

The migration baseline is the local workbench at the end of increment 02, including the framework-independent project model, shared draft and selection, and fixture run service. See the matrix for the disposition of each v0.4 prompt. The first implementation increment verifies that baseline and settles the root toolchain handoff before adding the columnar core.

## Pre-reconciliation checks

On the existing dependency installation, Node 26.7.0 and Yarn 1.22.22 passed typecheck, production build, seven unit tests, and three Playwright tests using local Chrome. Bundle measurement matched the historical shell figures of 16,388 bytes gzip on cold Quick and 17,366 bytes across distinct JS chunks. At that point, Playwright invoked npm for its preview server and both root lockfiles were present. The documentation pass used the existing install.

## Baseline verification handoff

Yarn Classic now owns the root lockfile and starts the Playwright preview. The review reproduced a clean frozen install from cache and an identical production build. The three retained browser cases passed against the Yarn preview, and bundle sizes matched the v0.4 baseline. A network-backed clean install remains unverified after the registry DNS failure. Historical increment 02 acceptance is still open. See the [Set 01 evidence](../../261227_01/STATUS.md#independent-review) and [root workflow](../../261227_01/STATUS.md#current-root-workflow).
