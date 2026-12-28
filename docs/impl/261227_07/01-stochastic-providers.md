# Set 07 · Prompt 01 · Generate reproducible draws and configure distributions

## Objective

Generate reproducible draws and configure distributions.

## Prerequisites and reuse

[Set 05](../261227_05/README.md) accepted. The registry, canonical project, and world-aware arithmetic are available. Reuse existing asset IDs, authoring commands, and generator locations in the shell.

## Scope

Implement fixed, Gaussian, Beta, Lognormal, and Uniform providers and hierarchical probability routing with stable branch streams. Add reusable generator assets, source-level parameter overrides, and an editable distribution preview including exact numeric controls.

## Authoring surface

Use the Inspector for generator asset parameters and source overrides. The project tree opens reusable asset defaults. Quick and the stochastic graph node open the same editor with their generator binding, including asset assignment and source overrides. See the [implemented contracts](STATUS.md#prompt-01-completion-ledger) and [independent review](STATUS.md#prompt-01-independent-review).

## Out of scope

No worker orchestration, full policy execution, or optional fitting and correlation.

## Technical contracts

Version the stream algorithm and key encoding. Address by seed, world, source/binding, stream, and draw index. Define validation, parameter override precedence, and distribution and routing boundaries. Retain the labeled editable Quick starter and v0.4 generator acceptance behaviors mapped in the matrix.

## Acceptance

Use fixed draws, analytically derived moments and thresholds with stated tolerances, injected router boundary values and zero-share cases. Verify reorder, unrelated-insertion, and different-batch invariance, plus reproducible preview from the configured asset.

## Completion report

Record the change, commands and results, limitations, and remaining gate items in the [stage ledger](STATUS.md).
