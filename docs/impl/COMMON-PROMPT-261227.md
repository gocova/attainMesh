# Common implementation prompt for AttainMesh v0.5

Read the [candidate specification](../initial_specs/attainmesh-spec-v0.5.md), [roadmap](README-261227.md), the current prompt and stage ledger, and applicable repository instructions. Before editing, identify existing components to reuse, the current end-to-end path, and how the increment will be verified. Keep each increment independently verifiable. Record material architecture decisions in the migration ledger or the current stage handoff.

## Repository tools

Prefer CodeGraph for symbol and dependency discovery when available. Run `codegraph status` and check the indexed file count. Run `codegraph sync` from the repository root when the index is empty or stale. Use `codegraph explore RunService Project`, `codegraph impact <symbol>`, and `codegraph affected <file>` or their connected equivalents to identify reuse, affected callers, and tests. Verify behavioral claims against the source and actual test runs. Use `rg` and direct reads for documentation, text searches, or gaps in the index. Keep the local CodeGraph data out of version control.

Use Yarn Classic for root development and verification. The observed root version is 1.22.22. Use `yarn install --frozen-lockfile` when installation is needed and use the root `yarn.lock` for dependency changes. Run `yarn typecheck`, `yarn test`, `yarn build`, `yarn test:browser`, and `yarn measure:bundle` as applicable. Use the available Chromium documented in the stage ledger if Playwright's bundled browser is unavailable. The baseline prompt reconciles the root npm lockfile and remaining command references. The isolated historical prototypes keep their own tooling and reproduction evidence.

## Architecture and product gates

Use a single canonical project and DAG across Quick, Table, and Graph. Preserve stable identities and distinguish presentation state from data edits. Extend the [operator lifecycle](OPERATOR-LIFECYCLE-261227.md) and registry for transformations. Preserve explicit null, alignment, units, ownership, and precision rules. Keep the same kernels for previews, stochastic batches, and policy execution. Keep fixture results labeled and use them only for visual regression until real execution is wired through the service.

From Set 05 onward, keep the breadcrumb, node editor, and table editor together in one workspace for table views. Use the same selected node and revision across all three surfaces. Preserve the default layout and panel behavior defined in the [workspace prompt](261227_05/01-table-node-workspace.md) when extending authoring and inspection.

From Set 06 onward, use the [workspace shell and navigation](261227_06/01-workspace-shell.md). Keep display sorting local to the grid and commit column order, filters, calculations, and grouping through the shared DAG.

All node configuration belongs in the Inspector. A toolbar, table header, Quick shortcut, or graph action can select a node or start a draft and open its Inspector. The Inspector owns input bindings, parameters, previews, validation, and Apply or Cancel. Keep direct cell edits, display sorting, and import mapping in their existing workflows. Use the shared sticky **Cancel | Title | Apply** header for editable Inspector drafts. See the [operator editor addendum](261227_0A/OPERATOR-EDITOR-ADDENDUM.md) for the header contract, handoff, and toolbar input defaults.

Use independent hand calculations or analytical expectations for numeric and statistical tests. Preserve the carried-forward v0.4 deterministic, Quick, sparse-column, provider, and generic commercial fixtures identified in the migration matrix. Verify negative cases, cancellation and stale results, replay, and privacy where applicable. Keep commercial formulas user-configurable. Measure actual performance and bundle size before proposing exceptions.

## Handoff

For each prompt record its scope and prerequisite results, changed contracts, reused components, commands actually run, observed outputs, measured acceptance results, known limitations, and the next prompt. Put the evidence in that stage's STATUS.md. Carry forward open gates explicitly. Start the next increment only after the current gate passes and any required acceptance is recorded.
