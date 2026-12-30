# AttainMesh v0.5 candidate specification

AttainMesh is a local-first browser workbench for modeling stochastic business processes and comparing compensation policies. A user can import and edit tables, configure generators and transformations, inspect an intermediate result for a selected world, run a Monte Carlo simulation, compare policies, and export and reopen the project. Quick and the shared authoring workspace expose different levels of detail over the same project.

This candidate defines the v0.5 product and execution contracts. The [v0.5 roadmap](../impl/README-261227.md) defines delivery order. The [migration matrix](../impl/migrations/261227-world-aware-columnar/MIGRATION-MATRIX.md) records what carries forward from [v0.4](attainmesh-spec-v0.4.md), including numerical acceptance fixtures.

## 1. Project and authoring

One versioned project owns input tables, logical programs, generator configurations, scenarios, and policy definitions. Reuse the existing TypeScript project, draft, stable IDs, diagnostics, and run boundary. Layout, display sorting, pane state, and selection are presentation metadata. A committed filter is an explicit transformation. Preserve stable row keys, including leading zeroes, across import, edits, joins, and export. Quick creates editable project configuration using the same authoring commands as the shared workspace.

The table editor supports CSV import and export, clipboard paste, cell and range edits, row insert/delete, column add/rename/remove/type changes, calculated columns, filters, joins/lookups, grouped aggregation, and undo/redo or navigation through committed revisions. A committed data-changing action creates a logical table revision with a schema, column references, row-set definition, parent references, transformation parameters, and revision identity. Batch edits from one action commit atomically. Unchanged columns share references. A derived-cell edit must either create an explicit override or take the user to the upstream source. Preserve unsupported advanced nodes when opening a project in Quick or Table.

The [table and node workspace](../impl/261227_05/01-table-node-workspace.md) stacks the lineage breadcrumb at the top, the node canvas above, and the selected node's materialized spreadsheet below. Both editors start expanded, with the spreadsheet pane taller than the canvas. Each editor can minimize, maximize, and restore. The breadcrumb and both pane headers remain visible, and at least one editor body remains open. Selecting a node or breadcrumb segment shows that revision's rows and columns. Browsing an earlier step keeps the later segments of the active path available. A committed edit from that earlier step creates a branch while preserving the original revisions.

In the [workspace shell](../impl/261227_06/01-workspace-shell.md), the brand opens Quick, and Quick shortcuts and the project tree open tables and programs in the shared workspace. Opening a table restores its selected revision. Opening a program reveals the canvas and inspector. The pane header and empty table workspace open the same local CSV mapping dialog. Export uses the selected materialized revision. The results dock starts collapsed and expands below the editors.

The [spreadsheet editor](../impl/261227_05/02-spreadsheet-table-editor.md) uses RevoGrid as a lazily loaded presentation component. It supports keyboard navigation, mouse and keyboard range selection, in-cell editing, and rectangular copy and paste. The grid reads the selected materialized revision and submits edits through the shared typed commands. One successful data-changing range paste creates one transformation node, one immutable revision, and one breadcrumb segment. An invalid paste leaves all cells and the lineage unchanged. Switching revisions clears the previous selection and any uncommitted edit.

The graph is a logical DAG with stable operation IDs, typed inputs and outputs, and serializable parameters. The planner validates the dependency graph, resolves required upstream nodes, prepares relationships, and executes operators in dependency order. Source, stochastic, commercial, and policy work uses the same operator lifecycle. Commercial outputs cross into policy programs only through explicit publication and read-only consumption. Policies cannot alter commercial state or draw fresh commercial randomness.

## 2. Operator lifecycle

Every registered composable operator implements [infer, validate, and execute](../impl/OPERATOR-LIFECYCLE-261227.md). Inference produces schema, shape, grain, row-set semantics, and dependencies, including partial schema during editing. Validation reports structured diagnostics and may request a bounded data preflight. Execution uses prepared inputs and engine-owned buffers for the requested world scope. Preview and simulation share the same registry and kernels.

## 3. World-aware columnar execution

Strict TypeScript kernels run in browser and Node environments with typed buffers. Use native ArrayBuffer storage behind a small buffer-access and ownership interface. Keep the persisted program independent of physical storage and worker transport. Reuse the worker-facing run service boundary, keyed by job, project, and revision. Keep kernel code independent of UI, network, and application-specific policy rules.

| Shape | Meaning | Example |
|---|---|---|
| `[]` | Scalar | Payout cap |
| `[N]` | World-invariant entity values | Quota |
| `[S]` | One scalar per world | Total revenue |
| `[S,N]` | Entity values per world | Attainment |
| `[S,G]` | Group values per world | Regional revenue |

Axes carry grain and identity. Equal lengths alone cannot establish alignment. World-dependent arrays start world-major, with offset `worldIndex * width + index` and typed-array views for individual worlds. World-invariant inputs broadcast without physical replication. Use Float64 for business calculations, BigInt64 where exact signed 64-bit values are required, Uint32 for checked indices, dictionary-backed categoricals when useful, and explicit validity. Keep storage width distinct from logical type, unit, currency, and grain. Define null, zero, finite-value, overflow, and conversion behavior at operator boundaries. Preserve published and inherited buffers through read-only ownership.

Prepare world-invariant joins, selection vectors, group indices, and allocation weights outside the world loop. Use immutable column versions and release temporary buffers after their last consumer. Use masks for world-varying filters over a stable entity index. Unsupported variable-row-set joins produce a diagnostic.

MVP kernels cover column and row operations, arithmetic and comparisons, conditional selection, filter, lookup/join, group/sum/count/mean, fixed and stochastic draws, probability routing, weighted allocation, publish/consume, and configurable piecewise payout evaluation.

## 4. Simulation and replay

Providers are reusable and configurable. MVP includes fixed draws for deterministic verification, Gaussian, Beta, Lognormal, Uniform, and hierarchical probability routing with stable branch streams. Allow global configuration and explicit entity-level overrides with documented precedence. Allow users to preview distributions without executing the commercial model. Provide a clearly labeled, editable Quick starting distribution.

Address draws by master seed, world ID, stable source/binding and stream IDs, draw index, and algorithm version. Preserve shared draws for eligible comparisons. Draws must be independent of row order, unrelated graph edits, dependency traversal, and batch partitioning. Record the source and graph revisions, generator config, seed, stream identities, world IDs, and semantics version needed to replay.

Workers evaluate bounded world batches with progress and cancellation. Incomplete or stale jobs cannot publish current results. A node preview evaluates only necessary dependencies for the selected world, keeps that world selected during navigation, and may use a bounded revision-aware cache. Retain required published outputs and replay metadata rather than retaining every intermediate table for every world.

A completed simulation evaluates the full required graph for every requested world. Given the same captured snapshot, seed, world identity, and execution and stream versions, replay of the same node must exactly match the corresponding simulation output. Preserve values, null validity, row identities, and row order. This guarantee holds across batch sizes, row partitions, cached execution, and optimized or full-table paths. A paged preview must equal the corresponding slice of that world and report the full output row count.

## 5. Counterfactual policies and results

Policy DAGs read the same immutable published commercial worlds. Support configurable piecewise payout curves, independently editable policies, and paired differences computed by matching world identity. Evaluate policies without rerunning the commercial simulation when the required compatible published results are available. Validate alignment before pairing.

Report total quota, unique revenue, coverage, compensation, and applicable ratios, plus P10/P25/P50/P75/P90 of relevant world totals. Compute paired distribution metrics from world-level differences. Keep unique business revenue separate from attributed amounts and avoid double counting rollups and payable components. Preserve amounts when a denominator is zero, report the ratio as undefined, and report the valid denominator count for ratio statistics. State the percentile convention and use independent expected results.

## 6. Portability, privacy, and performance

Serve a versioned static browser build with bundled runtime dependencies, generic operators, and synthetic examples. Source tables, projects, policy definitions, and results stay on the user's device. No data-dependent outbound requests, telemetry, or remote execution are required. Project import/export is explicit and versioned. Validate the schema on import and preserve the logical program, configuration, and stable identities across a round trip. Report incompatible versions or unsupported operations without a lossy import. Verify browser network behavior using the release build. Offline use is desirable where practical.

Retain the v0.4 lightweight targets of 100 KiB gzip cold Quick JavaScript, 250 KiB gzip full JavaScript, and a 60 FPS graph/router interaction target on a documented device and workload. Measure actual chunks, responsiveness, batch memory, and elapsed time. Record any exception with evidence before release.

## 7. MVP acceptance and deferrals

- A beginner imports a roster, uses an editable starter distribution, runs the model, reviews results, and changes assumptions using Quick.
- A user builds a synthetic commercial model from the UI using a roster, generator inputs, and an imported weights table. The workflow selects a source cohort, computes and publishes both its attainment and revenue, groups by a chosen key, applies weighted reallocation and a MAX rule, and publishes derived results. The user can inspect a selected world at every supported node and compare two policy definitions against the same worlds.
- Verify arithmetic and accounting with the independent [v0.4 deterministic and product fixtures](attainmesh-spec-v0.4.md#112-golden-deterministic-fixture-monetary-units). Preserve the product walkthrough, Quick, and provider checks identified in the migration matrix. Use separate stochastic distribution checks and a 40-entity, 10,000-world browser run. Compare single-world preview with batched results and record responsiveness and memory.
- Export and reopen the project and reproduce the selected-world results. Verify static deployment and local data handling. The intended public distribution is a generic static build, with deployment authorization handled separately.

The MVP defers the fixed-register VM and ABI, bytecode, mandatory AssemblyScript/WASM, custom allocation and pooling, general-purpose SQL and query optimization, Arrow binary compatibility, user-supplied executable code, SIMD/GPU/distributed execution, XLSX, cloud synchronization, and extensive layout customization. A future execution backend must preserve persisted operator semantics.
