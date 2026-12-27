# Set 01 · Prompt 01 · Verify the retained workbench

## Objective

Verify the retained workbench.

## Prerequisites and reuse

Start at the accepted increment 01 and verified increment 02 recorded in the [v0.4 ledger](../261226_01/STATUS.md). Read the [migration matrix](../migrations/261227-world-aware-columnar/MIGRATION-MATRIX.md).

## Scope

Reuse the SolidJS shell, project/draft types, run contracts, fixture service, and existing regression tests. Use CodeGraph to trace dependencies. Record fixture-only surfaces, existing bundle numbers, and increment 02 acceptance status. Verify the root Yarn workflow with a frozen install when needed. Reconcile the two root lockfiles and live commands after demonstrating the Yarn lock resolves the intended dependency graph. Preserve the isolated prototype lockfiles.

## Out of scope

No new editor, execution kernel, provider, or dependency upgrade.

## Technical contracts

Keep the existing sort/order, cancellation, invalid-draft, stale-response, and fixture-label behavior. Record toolchain versions and dependency differences before changing the active lockfile.

## Acceptance

Run Yarn typecheck, unit tests, build, browser tests, and bundle measurement. Exercise navigation, shared selection and labeled fixture results. Compare with recorded baseline and explain changes. Record a reproducible install and the status of acceptance.

## Completion report

Record the change, commands and results, limitations, and remaining gate items in the stage STATUS.md.
