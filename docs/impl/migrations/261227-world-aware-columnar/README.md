# v0.4 to v0.5 world-aware columnar migration

- [Migration prompt](MIGRATION-PROMPT.md)
- [Migration matrix and decisions](MIGRATION-MATRIX.md)
- [Candidate specification](../../../initial_specs/attainmesh-spec-v0.5.md)
- [Forward roadmap](../../README-261227.md)
- [v0.4 stage evidence](../../261226_01/STATUS.md)

The migration baseline is the local workbench at the end of increment 02, including the framework-independent project model, shared draft and selection, and fixture run service. See the matrix for the disposition of each v0.4 prompt. The first implementation increment verifies that baseline and settles the root toolchain handoff before adding the columnar core.

## Documentation migration checks

On the existing dependency installation, Node 26.7.0 and Yarn 1.22.22 passed typecheck, production build, seven unit tests, and three Playwright tests using local Chrome. Bundle measurement matched the historical shell figures of 16,388 bytes gzip on cold Quick and 17,366 bytes across distinct JS chunks. Playwright still invokes npm for its preview server. Both root lockfiles remain present, and a fresh frozen installation was outside this documentation check. The baseline prompt owns tooling reconciliation and the v0.5 implementation handoff.
