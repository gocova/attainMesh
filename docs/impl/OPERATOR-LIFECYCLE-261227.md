# Operator lifecycle for the v0.5 columnar engine

The [v0.5 specification](../initial_specs/attainmesh-spec-v0.5.md) requires a single typed operator registry. Introduce it in [Set 01, Prompt 02](261227_01/02-columnar-core.md). The names below are conceptual. Adapt the types to the existing project model and diagnostics.

```ts
interface Operator<Params> {
  readonly id: string;
  infer(inputs: readonly TableSchema[], params: Params, context: InferenceContext): InferenceResult;
  validate(inputs: readonly TableSchema[], params: Params, context: ValidationContext): ValidationResult;
  execute(inputs: readonly TableView[], params: Params, context: ExecutionContext): ExecutionResult;
}
```

| Function | Contract |
|---|---|
| `infer` | Describe output columns, types, units, grain, axis roles, world dependence, row-set semantics, inherited/generated/replaced columns, and upstream dependencies. Return unresolved information for incomplete configuration. Use schema and configuration only. |
| `validate` | Verify required inputs and parameters, types, references, grain, broadcasting, and supported operations. Report stable diagnostic codes, severity, location, and actionable messages. A separate bounded preflight may inspect explicit input data for checks such as duplicate join keys. Distinguish pending checks from success, and block execution when a required check fails or remains unresolved. |
| `execute` | Resolve prepared typed views and relation indices, obtain writable destinations from the memory interface, and execute for the requested world or batch. Return descriptors and buffer references whose metadata matches the inferred schema. Reuse unchanged immutable references and release temporary ownership when consumers finish. |

Inference and validation are deterministic and side-effect-free for the same inputs and context. Authoring may call them repeatedly. The planner checks the DAG, propagates schemas, blocks execution on errors, prepares runtime inputs and performs required data preflight, then invokes the same kernels for single-world previews and multi-world execution. An execution failure or cancellation cannot publish an incomplete result. Backend replacement preserves registry IDs, persisted graph definitions, inference, and validation.

## First worked example

Given Float64 quota `[N]` and attainment `[S,N]`, infer Float64 revenue `[S,N]` at the shared entity grain. Validate numeric types, units and identity alignment, including a negative case with equal row counts and mismatched entity keys. Execute world-major multiplication using the original quota buffer and an engine-provided destination. Expose the resulting schema to a dependent node before computing values.

## Set 01 implementation

The core represents one numeric column per node with `type: 'number'` and `storage: 'float64'`. The unit and ordered entity and world axes describe the column's domain independently of storage. An absent axis broadcasts, while a present axis with zero keys describes an empty row set. Shared axes must match identity and key order. Addition requires identical units. Multiplication requires a dimensionless `ratio` operand and retains the other operand's unit. Nulls propagate independently of zero, and arithmetic rejects non-finite results.

Operators can prepare source views before any kernel runs. Required validation errors and unresolved schemas block execution. Warnings accompany successful results. The engine checks the full source schema and buffer shape, then checks validity and finite values over the requested scope. A preview selects one world from the same plan and uses zero-copy source views. Invariant inputs continue to share the original arrays and arithmetic obtains writable destinations from the execution context.

All node outputs are exposed at this stage. Published typed arrays are read-only by caller contract. Selective node execution, worker cancellation and releasing intermediate columns after their final consumer remain downstream work. See the [Set 01 evidence](261227_01/STATUS.md#increment-02-evidence-and-completion-ledger).

## Set 04 table operators

The mixed registry plans table sources, table commands, numeric-column projection, and the existing numeric operators as one dependency graph. Table command validation and inference share the editor's structural rules. Cell conversions and key uniqueness still depend on input values and are checked during the transactional command. Table and numeric sources prepare before kernels execute, and the engine publishes outputs only after successful execution.

Project program edges connect declared ports. An executable node's operation identifies its registered operator, and an explicit table input binds to the selected revision. Authoring applies one command to an immutable materialized view and appends a linked output. A full execution can replay that lineage through the same registry. Numeric projection preserves ordered row identities and converts values into a Float64 view with explicit validity. See the [Set 04 review](261227_04/STATUS.md#prompt-02-independent-review).

## Set 06 relational table operators

`table.select` persists a complete ordered permutation of stable column IDs. It preserves row order and reuses unchanged column versions. `table.filter` persists a typed predicate and retains matching rows in input order. Null and empty text are distinct. Revising a filter compares against the predicate being edited and uses its parent as the input to a sibling revision. The same predicate evaluator powers the form's match count and execution.

A filter's inferred row IDs are an ordered upper bound (`dynamicRows`) because membership depends on input values. Execution checks that the returned membership is an ordered subset and revalidates and reinfers downstream operators on that dependency path using actual input schemas. Static paths use their planned schemas. Replay can therefore produce a different subset when source values change. Schema-only planning can still reject operations whose upper-bound schemas fail validation. See the [Set 06 ledger](261227_06/STATUS.md#prompts-02-and-03-independent-review) for evidence and limitations.

`table.calculate-column` infers a numeric output from two stable column IDs and the shared arithmetic unit resolver. Addition and subtraction require matching units. Multiplication requires a ratio. Division yields a ratio for matching units and retains currency for money divided by a ratio. Null operands propagate. An evaluated division by zero yields null and a diagnostic identified by table and output column. Non-finite results fail atomically.

Calculation metadata prevents writes to computed columns through range edits or initial row values and survives SELECT and FILTER. Editing a writable operand recalculates expressions for affected rows, including dependent expressions. Revision authoring refreshes only the edited table's division warnings. See the [independent Prompt 04 review](261227_06/STATUS.md#prompt-04-independent-review) for replay and browser evidence.

`table.group-by` infers a grouped grain, a generated text key, grouping columns and typed aggregate columns before execution. Its value-derived row identities are dynamic. Execution checks that they are unique and reinfers downstream operators on the materialized rows. An empty grouped output still has the inferred schema and a row set at the grouped grain. Row count is a dimensionless ratio with whole-number values. Sum, average, minimum, and maximum retain numeric units and money currency, ignore nulls, and return null for all-null groups. Minimum and maximum initialize from the first non-null group value and use the same single pass and accumulator storage as other numeric aggregates. They follow formula extrema for signed zero. Sum and average scale on intermediate overflow, and a non-finite final aggregate fails the command atomically. The grouped grain blocks direct row and range writes through later transforms. See the [original Group by review](261227_06/STATUS.md#prompt-05-independent-review) and [Group by extrema review](270101_03-relaxed_arithmetic/03-progress.md#independent-review) for replay and browser evidence.

## Set 07 stochastic draw operator

`generator.draw` takes a table input and a canonical generator asset reference from a stochastic program. Project compilation resolves the asset, stable binding and stream, source overrides, and caller-supplied seed and world axis. Inference produces a non-nullable Float64 ratio with the selected table's entity identities and the requested world identities. Downstream schema inference uses realized rows when the input table's row set is dynamic.

`table.generate-column` takes an Input A revision and persists a per-field recipe for fixed values, typed project variables, and stable input column IDs. Inference adds a read-only ratio column. Execution stores its row-by-world values alongside shared rows, and `table.column` reuses that storage with both logical axes intact. Operators requiring invariant tables validate their input before executing.

`table.sort-rows` persists ordered stable column IDs and directions. Its schema permits a permutation of the input row identities. Execution uses typed, stable, null-last comparisons on shared-world keys and rejects world-varying keys. A sort or invariant filter can wrap generated columns in a logical row map shared by columns with the same backing layout. The execution budget charges for each allocated map, and worker metrics count shared backing buffers once. The [Set 0E ledger](261227_0E-draw_node_improvement/STATUS.md#prompt-04-independent-review) records replay and browser evidence.

`table.concat` pins two input revisions and persists either typed append mappings or positional side-by-side output columns. Append allocates world buffers where a result combines input segments, broadcasts invariant numeric cells and preserves validity. It retains Input A’s business key when the realized values are visible, nonempty, and unique. Side-by-side reuses input world buffers and row-index layouts while rebinding their entity axis to Input A. Realized row counts are checked before positional pairing, including after dynamic filters. Updating an upstream join refreshes dependent concat revisions using the other input's pinned lineage. See the [Set 0E review](261227_0E-draw_node_improvement/STATUS.md#prompt-05-independent-review).

Execution prepares a sampler for each source before filling the world-major value and validity buffers. The source table remains borrowed, and generator outputs own their numeric buffers. World and source axes require unique nonempty identities. The Inspector's bounded preview uses the same sampler and stable address for the selected source. The [stage ledger](261227_07/STATUS.md#prompt-01-completion-ledger) records the stream and override contracts. The [independent review](261227_07/STATUS.md#prompt-01-independent-review) verifies the draw operator through downstream money arithmetic.

## Set 07 worker execution

The browser worker receives a structured-cloned execution snapshot with the selected lineage and referenced generator assets. It uses the unified registry and checks the cumulative column buffer budget against each resolved output schema before execution. Structured cloning preserves ownership of live authoring buffers. A completed run retains bounded previews from the last world. The Inspector can replay one world for a selected node and its upstream dependencies from the same versioned snapshot. See the [worker review](261227_07/STATUS.md#prompt-02-independent-review) for bounds and measurements.

## Set 0A commercial operators

The unified registry supports keyed table lookup, numeric allocation and grouped sums, including relationships supplied by table columns. Lookup checks that keys match each column's declared type and rejects duplicate right-side keys. The missing-match policy controls whether an unmatched left row receives nulls or fails execution. A worker-local cache reuses resolved relationship indices for matching node, source axis and relationship content.

Publications are inherited numeric views with optional name and scope metadata. Policy consumers can reference a published node or resolve a unique name within a scope. Project planning checks declared output port types against inferred schemas. The worker counts shared output buffers once in its peak column buffer metric. See the [stage ledger](261227_0A/STATUS.md#prompt-01-independent-review) for evidence and open work.

## Acceptance

- Every registered operator supplies all three functions and each is independently testable.
- A partial edit can propagate known structure without executing arithmetic or allocating result buffers.
- Invalid structure, incompatible alignment, and failed required preflight yield actionable diagnostics and block execution.
- Actual results match inferred schema and independently calculated values. Two distinct worlds agree when run as individual previews or as one batch.
- Later relational, stochastic, and policy prompts extend the same registry and verify buffer ownership, deterministic replay, and publication in their respective gates.
