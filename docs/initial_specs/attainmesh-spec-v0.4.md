# AttainMesh — Product and Kernel Specification

**Version:** 0.4 — visual-first, table-to-graph authoring and lightweight WASM-first entity-state architecture\
**Status:** Candidate specification following migration-preflight approval with the user's D8 and D10 revisions; implementation and release not started.  
**Supersedes on acceptance:** v0.3. Keep v0.3 and the historical prompts unchanged; preserve every unaffected numerical contract and test gate.  
**Primary deliverable:** A free local-first workbench that lets a non-expert create and run a model from tables, progressively expose typed graphs, and compare independent compensation policies. Implement the visual/authoring stages first, then a deterministic fixed-register VM with a portable WebAssembly-compatible numerical boundary and a strict TypeScript host. Prefer SolidJS for the UI and a TypeScript-like language compiled to WASM (AssemblyScript as first candidate) for the numerical VM; confirm actual compiler and bridge at the kernel preflight. Rust is a later alternative if justified.\
**Change anchors:** the updated `docs/impl/migrations/261226-table-to-graph/MIGRATION-PROMPT.md`, companion historical matrix, accepted preflight D1–D10 and the user's latest corrections. In particular, D8 is a generic modeling capability, not a commitment to any BD/PAM business rules; D10 uses native 64-bit value representations and a portable WASM ABI, with the latest user direction to start with TypeScript-to-WASM (AssemblyScript first) rather than requiring Rust.

## 1. Purpose and product principles

AttainMesh enables RevOps, Finance and compensation teams to design, compare and stress-test sales incentive plans (SIPs) under uncertainty. An initial use case is an organization of approximately 40 employees transitioning from a company-wide bonus to individual and pooled incentives. The business question is whether variable compensation remains financially sustainable relative to unique incremental revenue (for example, within a 9% ratio), across different commercial conditions and compensation policies.

AttainMesh is a planning and decision-support tool, not a payroll engine, quota-setting system, behavioral prediction system, or causal estimator of the impact of compensation changes.

### Fundamental distinction

A sampled attainment ratio is a primitive commercial input, not necessarily an employee's final business attainment or compensable attainment. Commercial outcomes can be transformed, aggregated, allocated and combined into business KPIs before a compensation policy decides how to weight metrics, determine eligibility and calculate payouts.

The central architecture supports both:

- **Stress testing:** Evaluate a single compensation policy against many possible commercial outcomes.
- **Counterfactual evaluation:** Evaluate many compensation policies against the same commercial outcomes, isolating the financial consequences of policy changes.
- **Robustness:** Compare policies across different commercial assumptions, while making any assumed behavioral response an explicit scenario change rather than an implicit causal prediction.

### Product principles

- Separate stochastic assumptions, evaluated commercial realities and compensation policy.
- Develop the visual application and real canonical authoring first using labeled fixture results; then implement a deterministic, inspectable VM. Randomness is never hidden inside numerical operators.
- Represent business dependencies declaratively; compile them into simple numerical instructions.
- Prefer reusable primitives, explicit units, auditable joins and verifiable stage gates over a general-purpose rule language.
- Preserve simulation identities and common random numbers when comparing scenarios.
- Distinguish unique incremental revenue from overlapping rollups and distinct payable components from payout summaries.
- Preserve full computational precision and apply rounding only at defined boundaries.
- Keep compensation data local; the kernel must run independently of a UI.
- Quick, Table and Graph are progressively disclosed views of one model. Familiar table actions generate typed graph operations; they never introduce a second execution engine. A user can define unfamiliar commercial rules interactively without hard-coded role logic.
- SolidJS-first, browser-native-first, headless-library-first. Keep presentation reactive and lightweight, but canonical domain state, authoring commands and execution framework-independent. Prefer native CSS, controls, browser APIs and focused components to general UI suites, external state-management frameworks or complete spreadsheet engines.
- Prefer existing lean libraries. If simplification is needed or a candidate has more than two direct runtime dependencies or burdensome transitive dependencies, evaluate a simpler alternative or a reduced, appropriately licensed implementation; scratch implementation is the last resort. For the graph canvas, prefer Solid Flow if its SolidJS integration and maintainability prove better; its dependency count alone is not a disqualifier. Prefer Drawflow instead only if the same comparison demonstrates consistently easier integration and maintenance while meeting functional requirements and bundle targets. Investigation of a reduced library is appropriate if neither fits. Approve exact versions, measured bundle costs, exceptions, licenses, transitive burden and reproducible tooling before installation.

### Initial scope and non-goals

| Required initial product / MVP | Deferred or excluded |
| --- | --- |
| Visual-first Quick, Table and Graph experiences; real canonical authoring and typed graph synchronization | Full spreadsheet clone, unrestricted formulas, arbitrary executable JavaScript or generic SQL |
| Versioned canonical JSON, CSV, automatic editable commission mapping, sparse lookup tables and keyed joins | XLSX import is long-term only; no workbook parser, formula engine or XLSX dependency for MVP |
| Two independently compiled DAG programs on one fixed-register VM; portable WASM-compatible 64-bit ABI | Additional VMs, dynamic runtime topology, general-purpose bytecode, feedback loops, speculative optimization or GPU/SIMD |
| Fixed/lognormal core plus mandatory Gaussian with optional zero clamp and configurable Uniform→Beta/Beta/Lognormal generator graph | Other fitted distributions, correlation, shrinkage and legacy optional provider extensions |
| Functional grouping, sparse allocation, MAX and explicit publication; configurable commercial authoring | Predetermined BD/PAM/SE/Lead business rules; grouped aggregation acceleration and automatic optimization |
| Immutable commercial snapshots, counterfactual policies, financial reports, exact paired risk metrics, bounded execution, traces and reproducibility | Policy-driven implicit behavior, payroll, cloud computation, mandatory account, telemetry, server-side roster processing |

**Important:** a synthetic BD/PAM walkthrough verifies the general-purpose authoring and numerical operations, but does not encode real business rules. The user must be able to construct, change and validate such rules with the tool. Neither delivery of the plan nor release of the general-purpose MVP is contingent on specifying a particular organization's final role-based calculation today.

## 2. Three-layer architecture

```mermaid
flowchart TD
    Q[Quick / Table / Graph] --> A[Shared canonical authoring commands]
    I[CSV and canonical JSON] --> A
    A --> P0[Versioned project: tables, typed graphs, generators, policies]
    P0 --> J[Validate, resolve scenarios, join tables and bind inputs]
    J --> S[Layer 1: Stochastic provider]
    J --> C[Compile commercial DAG]
    J --> P[Compile policy DAGs]
    S --> V[Layer 2: Commercial program on entity-state VM]
    C --> V
    V --> W[Immutable materialized commercial worlds]
    W --> E[Layer 3: Counterfactual policy programs on the same VM]
    P --> E
    E --> R[Financial evaluation, paired risk comparisons and traces]
```

| Layer | Responsibility | Inputs | Outputs |
| --- | --- | --- | --- |
| 1. Stochastic provider | Generate primitive, exogenous numerical values | Resolved source profiles, seed, source IDs, simulation IDs | Vectors of primitive attainment or other defined exogenous inputs |
| 2. Commercial VM | Execute a deterministic commercial program | Primitive vectors, joined constants, commercial DAG | Evaluated revenue, quota, team/region rollups, business metrics and published ports |
| 3. Counterfactual policy evaluator | Execute independent compensation programs against the same commercial worlds | Published commercial registers, policy-specific joined constants, policy DAG | Compensable attainment, payout factors, payable components, total payout and financial outputs |

A canonical authoring layer, data resolver/compiler and reporting layer support the three computational layers but are not competing simulation engines. The compiler, validation and input-binding machinery are shared by both commercial and policy programs. UI components do not own calculation semantics. A temporary fixture execution service is clearly labeled and separate from the production worker; it never satisfies a numerical gate.

### 2.1 One VM, two independently compiled programs

Both DAGs compile to the same numerical VM instruction contracts. The distinction is semantic and directional, not a second execution engine.

- The commercial program owns business calculations such as revenue, quota, credit allocation, aggregation and business KPI computation. It cannot read policy outputs.
- The policy program imports published commercial outputs by stable node/port ID and derives policy-specific weights, eligibility, thresholds, compensable attainment, payout factors and payout amounts.
- A policy may contain its own DAG, including aggregations of payable components or multiple KPI components. It cannot mutate the world snapshot or redefine its underlying revenue.
- A business metric may be a final commercial output without being the compensation metric. If a KPI weight is a compensation-plan choice, keep it in the policy program. If a KPI is an agreed business measure independent of compensation, keep it in the commercial program.
- If the intended plan changes employee behavior, revenue participation, business topology or other upstream assumptions, construct a new commercial scenario. No implicit payout-to-attainment feedback is allowed.

### 2.2 Commercial-world snapshot

At the layer boundary create an immutable, versioned collection of evaluated commercial worlds. Each world has a stable simulation ID and contains the commercial outputs published for policy use.

Snapshots may retain all published commercial storage slots within a memory budget, but need not retain intermediate registers that are not exposed to policies. A new policy can use any published compatible port; if an unpublished port is needed, rebuild or extend the snapshot by rerunning the commercial program with the same inputs and indexed random streams.

Policy evaluation may allocate independent scratch buffers, but cannot overwrite shared world data. Enforce buffer ownership at the VM/API boundary: do not expose writable snapshot backing buffers to callers or operators that could mutate imports; read-only TypeScript annotations alone do not make typed arrays immutable. A complete snapshot must correspond to a fully evaluated commercial program, even when its implementation is processed one batch at a time.

### 2.3 Suggested module boundaries

```text
src/
  app/              # Workbench, navigation and screens
  ui/               # Reusable visual controls; local bundled assets
  model/            # Versioned project schema, stable IDs and shared types
  authoring/        # Transactional commands, structural validation, projections, history
  services/         # Typed execution service, job IDs and result contracts
    demo/           # Explicitly labeled fixture adapter (not production execution)
    worker/         # Real worker bridge, when engine is implemented
  core/             # Units, errors and portable helpers
  data/             # CSV/JSON, keyed joins, bindings, resolution
  graph/            # Normalization, types, topology, compiler
  vm/               # Host interface to single numerical VM; checked ABI buffers
  operators/        # Typed operator contracts and lowering
  stochastic/       # Provider plans, deterministic random access and diagnostics
  commercial/       # Commercial compilation, generation and publication
  policies/         # Policy compilation, snapshot imports, evaluation
  scenarios/        # Layered overrides, semantic identity and reuse
  simulation/       # Batches, cancellation, traces
  statistics/       # Financial results and exact statistics
  index.ts          # Small public host API
assembly/         # Proposed AssemblyScript VM compiled to WASM; introduce only at Set 07 after target approval
fixtures/
tests/
```

Introduce directories only as needed, and avoid duplicated model or evaluator implementations. Strict TypeScript for the SolidJS UI and host, including portable compiler, data resolution, stochastic provider orchestration and reporting. Prefer one numerical interpreter built in AssemblyScript (a TypeScript-like statically compiled subset with WASM f64/i64 types, not arbitrary TypeScript) and compiled to WebAssembly for Node/browser workers. Confirm the exact compiler/runtime and bridge with a bounded experiment at Set 07. Keep WASM source isolated from the normal TypeScript host build and keep the VM ABI language-independent. Rust→WASM is a later alternative only if the first target shows material limits or measured need; a strict TypeScript-to-JavaScript VM is an explicitly approved contingency, not the default and not a second production engine. Do not install numerical compiler tooling or speculative libraries during visual work. Keep the numerical and host kernel independent of DOM, UI, account, storage and network. Begin with scalar CPU execution and explicit numerical contracts; WASM is a deployment/runtime target, not a claim of optimization.

### 2.4 Visual-first service boundary

During Sets 01/04 build actual draft state, import/mapping UX, graph edits, table commands, controls and project round-trip. Define minimal typed request/response and `jobId`, `projectRevision`, scenario/policy IDs, source/world scope, status and diagnostics contracts before numerical implementation. Demo runs may show a documented static synthetic result only when clearly identified as such, never invent new financial results for arbitrary user edits. Invalid drafts cannot run; a completed result for an older semantic revision is stale. Keep demo service adapters isolated; later replace execution with real worker service using the same contracts. Project state and real authoring actions should not be discarded or rewritten. Status updates, background results and cancellation are matched to job/revision; stale results cannot overwrite newer results. Only actual engine execution satisfies kernel or release gates.

## 3. DAG model and compiler

Typed graphs are the authoritative executable declarations for stochastic, commercial and policy programs; source tables own input records. Numerical registers and instructions are compiled implementation artifacts. Visual grouping/layout/selection is presentation metadata, not execution order. A typed graph operation can apply a scoped role, entity or relationship selection; the underlying primitives never assume that a BD, PAM, Solutions Engineer or Lead follows a predetermined business program.

### 3.1 Primitives

| Node type | Responsibility | Typical outputs |
| --- | --- | --- |
| `source` | Primitive input, joined field, fixed input, typed source table, stochastic source or policy snapshot import | quota, primitive_attainment, value, typed table ports |
| `aggregator` | Combine compatible numerical inputs | value |
| `transform` | Deterministic mathematical transformation or allocation | value or named split outputs |
| `metric` | Explicitly defined business or policy performance metric | value |
| `incentive` | Policy-only calculation of a distinct payable component | payout, payout_factor |
| `output` | Publish a named result or declare a monitored output | value |

A revenue contributor is a source specialization with outputs for quota, primitive attainment and revenue. The compiler can lower a multi-output node into multiple instructions, for example source quota, stochastic input binding and revenue multiplication. Each logical output is computed once per world unless a declared later transformation updates its state version; fan-out reuses the appropriate version or saved external slot.

Each node has a stable ID, node type, operation, configuration, named input ports and output ports. Use canonical references `(program_id, node_id, port_id)`. Edges connect a named output to a named input. Preserve explicit ordering where semantics depend on input order.

### 3.2 Validation and compilation

Compilation must:

1. Resolve scenario inputs, IDs, table joins, port types and configuration.
2. Normalize shorthand edges and source bindings.
3. Validate unique IDs, references, program boundaries, units, required ports, finite constants and operator contracts.
4. Reject cycles within either DAG and reject policy-to-commercial dependencies.
5. Topologically order nodes; use a documented deterministic tie-breaker and stable input ordering for order-independent operations.
6. Assign stable entity rows, constant IDs, indexed external storage slots and explicit read/write scopes; use the fixed physical register bank and node-local scratch conventions.
7. Lower each node or bounded group of nodes to a typed instruction sequence with masked state updates and explicitly ordered dependencies.
8. Produce an entity directory, node/state binding directory, storage descriptors, output manifests, resolved parameters, diagnostics and a reproducible compiled-program identity.
9. For each policy, validate imported port IDs, units, availability and world alignment against the snapshot interface.

Do not run graph traversal, named-ID lookup, CSV parsing, join logic or scenario precedence resolution in the hot numerical loop. Numerical register offsets are compilation-local and must not determine random streams or persistent business identity.

### 3.3 Initial operators

| Operator | Inputs / semantics |
| --- | --- |
| `identity` | Bind or pass through an input |
| `sum` | Sum compatible inputs; require at least one unless an explicit zero identity is configured |
| `mean` | Arithmetic average of compatible scalars |
| `weighted_sum` | Sum input values multiplied by explicit weights |
| `weighted_mean` | Weighted sum divided by weight sum; reject zero denominator |
| `difference` | Ordered inputs a − b |
| `multiply` | Multiplication with declared output unit |
| `divide` | Ordered numerator / denominator with explicit zero policy |
| `min`, `max`, `clamp` | Explicit bounds, no hidden clipping |
| `split` | Allocate one input to named outputs using nonnegative fractions summing to one within tolerance |
| `payout_curve` | Evaluate an attainment-to-payout-factor curve; explicit extrapolation behavior |
| `incentive` | Multiply payout factor by target incentive; respect explicit enabled/eligibility configuration |

Use a small unit vocabulary (currency, count, ratio, scalar), with currency and period compatibility. Attainment and payout factors are decimals (1.0 = 100%). Do not silently infer percentages or currencies. The first release can require one currency and period per model. Support static eligibility switches initially; explicit deterministic threshold predicates and discontinuous payout rules are follow-up operators, not arbitrary executable expressions.

A conventional independent revenue contributor produces `revenue = quota × primitive_attainment`. Commercial transformations may then adjust or allocate business values according to declared accounting semantics. A revenue-attainment metric equals applicable actual revenue / applicable quota; it is not an unweighted mean of employee attainment unless expressly specified.

### 3.4 Canonical authoring commands and table projections

Quick, Table and Graph are views of one canonical project, not separate execution formats. Source tables own input data, generator assets own stochastic configuration/graph, commercial and policy DAGs own executable transformations. A table view projects a selected source or evaluated node output with stable row keys, typed columns, producing node/port, entity scope and lineage. All changes route through shared validated commands/atomic graph patches with stable step/asset/node/port IDs; table-generated and graph-authored equivalent models use the same resolver/compiler. Reversible commands support undo/redo; an invalid edit is rejected or retained as an expressly invalid draft without silently running it. Keep last valid result marked stale. Layout, preview-only sort/filter/hide, display names, chosen world and view mode do not change execution. Independently authored graphs with different IDs need numeric/semantic equivalence, not an identical fingerprint unless canonical IDs and resolved semantic dependencies match.

| Authoring action | Model operation / validation |
| --- | --- |
| Edit existing source field | Change one keyed source record; no derived node |
| Filter/sort view | Presentation only; no graph mutation unless explicitly converted into a model step |
| Select rows, e.g. role | SELECT static entity scope/typed mask |
| Lookup | JOIN on declared keys, grain and unique right match; resolve static join before numeric execution |
| Add fixed-value column | Exactly two logical nodes: typed sparse keyed table/source + keyed JOIN (§5.3); general, not role-specific |
| Calculate column | Supported typed EXPRESSION operators; explicit units and ordered inputs; no eval or unrestricted Excel formulas |
| Group and sum | GROUP_SUM with explicit group key, measure, contributor/destination masks; deterministic reference lowering |
| Reallocation | SPARSE_ALLOCATE from explicit relationship keys/weights, conserved or overlapping credit (§5.4) |
| MAX / conditional | Compatible grain/unit and operands; MAX over explicitly aligned amounts; restricted IF lowered to typed comparison/mask/select if needed, otherwise separately approve an operator |
| Publish | Expose a typed stable named port for compatible later programs; no access to unpublished scratch |
| Payout curve | Create/update independent policy DAG nodes and payable component scope |

These are authoring names, not automatically proposed physical opcodes. Use existing numerical instructions where possible, adding a minimal typed primitive only if necessary with its own approved tests. Static joins and masks are resolved at compile time; a JOIN attached to a computed result aligns a static field by stable key, not by displayed row position or world-dependent string keys. Unsupported advanced graph constructs survive mode switches unchanged; show read-only projection and Open in Graph. Use named ports/types/units and explicit grain; table actions that cannot be expressed safely fail with a diagnostic. Do not attempt to infer an arbitrary graph from flat displayed cells.

## 4. Fixed-register entity-state VM

### 4.1 Entity space and architectural invariants

The computational unit is an entire entity population within an independent simulated world. Let M be the employee roster size, N the total entity count (M employees plus explicit team, region, country or other required rows), and S the number of worlds in a batch. Every population register has exactly N elements per world; every scalar register has one. Entity indexes are stable across commercial and compatible policy programs and all batches. Entity IDs, not row positions, determine stochastic stream identity.

Additional rows are ordinary numerical addresses, not extra register types. If multiple independent revenue sources or payout obligations cannot be represented unambiguously by an employee row, allocate explicit source/component rows as needed, with ownership links to the employee. Never silently merge independently sampled sources or duplicate payable obligations. Masks identify employees, atomic contributors, aggregate entities and payable components independently; an entity can have several roles. A manager's dependent attainment is not an independent draw.

R0 is the incrementally constructed result state, not a register allocated separately for every DAG output. Nodes target only their designated rows. R1 contains sampled primitive attainment (not probability density or CDF). A commercial program declares its primary result metric as a ratio or quota-based amount, consistently across valid R0 rows; the recommended first fixture uses attainment ratios. Revenue, additional business KPIs and other metrics are kept in indexed external storage when needed. A policy program may use R0 for payout amounts, with an independent declared metric and state initialization.

### 4.2 Fixed register file (normative)

| Register bank | Count | Type | Logical batch shape | Role |
| --- | ---: | --- | --- | --- |
| R0–R3 | 4 | Float64 | N × S | R0 result state, R1 stochastic input, R2–R3 scratch |
| V0–V1 | 2 | Int64 | N × S | Masks, indexes, classifications |
| I0–I7 | 8 | Int64 | 1 × S | World-local counts, flags and integer scratch |
| F0–F3 | 4 | Float64 | 1 × S | World-local aggregates and floating scratch |

Exactly 18 working registers. SRC is a separate immutable Float64 population source of length N, normally quota, shared across worlds/batches; it is not counted among the 18. Additional invariant values belong to the constant segment. External storage does not create additional physical registers. There are no variable-sized register banks, implicit register spills or dynamic register allocation. R1 is initialized by the stochastic provider for the commercial program and preserved by default; a policy program does not call the provider and must explicitly load any required primitive values from exposed external storage. Uninitialized values cannot be read.

### 4.3 World-major physical memory

The logical N × S notation describes shape only. The working buffer is physically world-major: all 18 registers of world 0, then all 18 of world 1, etc. Within each world use the register bank order shown below. Within a population register all N entity elements are contiguous. All working elements are eight bytes.

```text
Shared immutable constant segment (directory and payload)
Shared immutable SRC[N] (Float64)
Batch working memory:
  world 0: R0[N], R1[N], R2[N], R3[N], V0[N], V1[N],
           I0, I1, ..., I7, F0, F1, F2, F3
  world 1: same layout
  ...
  world S-1: same layout
External indexed storage: separate from the register file
```

Let B be the aligned base address of the working buffer and W = 48N + 96 bytes. World s starts at B + sW. Within that world, byte offsets are:

| Operand | Offset |
| --- | ---: |
| Rk[e], 0 ≤ k < 4 | 8(kN + e) |
| Vk[e], 0 ≤ k < 2 | 8((4+k)N + e) |
| Ik, 0 ≤ k < 8 | 48N + 8k |
| Fk, 0 ≤ k < 4 | 48N + 64 + 8k |

Each population entity index e must satisfy 0 ≤ e < N. Use checked arithmetic for byte sizes and offsets; no silent integer overflow. The working memory requirement is S(48N+96) bytes; for N=40 and S=4096 it is 7.875 MiB, for N=50 it is 9.75 MiB. Constants, SRC, external slots, validity metadata and statistical outputs are additional. Align SRC and working buffer starts to eight bytes. The constant segment, SRC and working buffer may be separate allocations; no duplicate per-world constants. Each resolved program's immutable constants remain unchanged across all its batches; policy-specific constants may differ from commercial constants.

World-major storage does not mandate interpreter loop ordering. Executing all nodes for one world or a node across worlds is equivalent when dependencies and deterministic reduction order are preserved. Benchmark later; first implementation may use world-by-world execution over a batch. Internal operator loops over N are expected, but the instruction stream does not encode per-employee loops. No VM instruction reads or reduces across worlds; Monte Carlo statistics are outside the VM.

### 4.4 Constant segment binary contract

The constant segment is a contiguous read-only byte array, with directory followed by payload. The first four bytes are a uint32 count K (number of directory entries). Entry j consists of exactly two uint32 fields, relative byte offset and type code, at byte 4+8j and 8+8j respectively. Offsets are relative to the beginning of this segment, not pointers and not relative to the directory end. Payload offsets must be outside the directory. The directory is indexed from zero. Use the user-defined type codes unchanged:

| Code | Value | Payload |
| ---: | --- | --- |
| 0 | Single integer | signed Int64 |
| 1 | Single double | Float64 |
| 2 | Integer array | uint32 element count, 4-byte alignment padding, Int64 elements |
| 4 | Double array | uint32 element count, 4-byte alignment padding, Float64 elements |

For an array read, the first four bytes at its destination offset are the element count. Use an explicit little-endian binary ABI, eight-byte-aligned payloads, four zero padding bytes after array length and elements at offset+8+8i. Scalar payloads occupy eight bytes. These are approved language-independent WASM-compatible conventions. The enclosing compiled program identifies constant format version and byte length; no extra header. Retain uint32 structural count/type/offset fields in the existing directory format, plus compact validity metadata; these are exceptions to the 64-bit numerical-value rule. Validate size arithmetic and actual length/allocation limits before narrowing. WASM32 memory addresses are not raw persistent pointers; use bounded relative offsets, checked conversion and explicit byte codecs. Do not rely on host endianness, implicit language object/struct ABI, padding or pointer layout.

Reject unknown type codes, truncated directories, out-of-bounds or misaligned payloads, invalid lengths, incompatible operand types, and nonfinite Float64 business constants before execution. Constants are sealed after construction; writable typed-array aliases must not escape. Arrays may have arbitrary validated lengths; only arrays bound as entity operands must have length N. Curve breakpoints and other parameter arrays are not automatically broadcast as population arrays.

Use f64 and signed i64 for numerical values (including register integers, counts and scalar/population masks); unsigned u32/u64/usize only for explicitly structural/index/size/stream metadata as appropriate, with range checks. TypeScript bridges use Float64Array/DataView and BigInt64Array/DataView BigInt methods, never silently coerce arbitrary i64 to Number. Persistent JSON uses a documented decimal-string codec for full-width integer fields; IDs remain opaque strings. Simulation IDs at the public JS boundary are nonnegative safe integers, with checked conversion to wider internal indexes if needed. Explicitly trap or report structured overflow using explicit checked arithmetic helpers, including signed division MIN/-1, in both debug and optimized WASM builds; WASM wrapping integer arithmetic, compiler unchecked modes, or a language-specific build-mode overflow behavior are not the contract. Float operations remain f64, no f32 narrowing or fast-math; preserve stable reduction order. Numerical state is distinct from validity. Binary instruction encoding is not required; a typed host instruction program can be marshaled once into checked language-neutral numerical instruction data (no parsing per world).

### 4.5 Node programs and row-level dependencies

The DAG is a declarative dependency graph of small node programs (or bounded groups of nodes), not a graph of dynamically allocated numerical registers. Topological compilation establishes instruction order and emits masks, external slot references and small typed programs. A node reads already calculated rows, reduces or transforms them, and writes only its declared destination rows. It must not recalculate unrelated entities or wipe R0. Independent employee attainment, team aggregation, region aggregation, factors and dependent manager attainment can be distinct nodes.

Node metadata declares input/output metric, unit, entity scope, read/write sets for R0 and external slots, required initialized values and dependencies. Derive static sets from joined masks; dynamic masks must be subsets of declared conservative scopes. Validate read-after-write dependencies, ordered write-after-read and write-after-write hazards, including external slots. Reject unordered overlapping writes; permit deliberate sequential updates (such as applying a factor) with explicit state versions/dependencies. If a consumer needs a pre-update version, execute it before the overwrite or STORE that version. Disjoint writes are legal. Use a deterministic topological tie-breaker. No automatic global register allocation or spills are required.

Node calling convention: SRC and constants always preserved; R0 preserved outside declared destination rows; R1 preserved throughout commercial execution; R2–R3, V0–V1, I0–I7, F0–F3 are node-local scratch, undefined at node entry unless the compiler explicitly groups nodes under one scratch lifetime contract. Store durable intermediate metrics externally. Nodes run deterministically without hidden randomness, recursion, or cross-world dependencies. Track initialized/valid state separately from numeric zero; verification mode must detect reads of unwritten required rows and scratch before assignment. Runtime validity semantics must remain correct in every mode, including undefined ratios and masked-out invalid inputs.

### 4.6 Initial instruction semantics

Instruction names and operand order below are illustrative Set 07 choices, not a frozen binary ISA. Type/shape checking occurs before execution; source and constants are read-only. Arithmetic may use compatible population operands, scalar operands or explicit scalar-to-population broadcast. No implicit unit conversion. `MASKED_WRITE` preserves nonselected destination values and validity state. Static masks are loaded from constants into V0/V1; dynamic masks are computed in V0/V1. A mask selects elements whose signed integer value is nonzero; comparison operators produce 0 or 1.

| Primitive | Semantics |
| --- | --- |
| LOAD_CONST dst, constant_id | Load compatible scalar/array, or explicit broadcast |
| MOVE dst, src | Copy compatible typed operands |
| ADD/SUB/MUL/DIV dst, a, b | Typed elementwise or scalar arithmetic; DIV declares zero policy |
| CMP / AND / OR / NOT | Compare numeric operands or combine integer masks (boolean result 0/1) |
| MASKED_WRITE dst, src, mask | Population destination; population source or scalar broadcast; preserve unselected rows |
| SUM/MIN/MAX/MEAN dst, src, mask | Population numeric source, population Int64 mask, scalar result per world |
| COUNT dst, mask | Count selected rows into scalar Int64 |
| ANY/ALL dst, mask | Boolean scalar Int64 over population |
| CLAMP / CURVE | Explicit bounds or validated piecewise-linear curve evaluation |
| STORE index, src | Copy typed value to indexed external storage for the same world |
| LOAD dst, index | Copy compatible typed external value into register for the same world |
| HALT | Complete program; R0 is its primary return value |

For masked aggregation, the source is SRC or a compatible N-element register; the separate N-element Int64 mask determines contributors; destination is a 1-element Int64 or Float64 register per world. Sum preserves numeric type, count is Int64, mean is Float64 (explicit checked conversion if source is integer). Iterate selected rows in stable entity order. SUM/COUNT over empty scope return zero; MIN/MAX/MEAN over empty scope are undefined and require explicit handling. ANY empty=false, ALL empty=true if an empty logical scope is intentionally allowed. Do not evaluate invalid values in unselected rows. Selected invalid or uninitialized operands fail or propagate explicit validity according to operator contract; never silently skip. Float overflow and integer overflow trap or surface a structured invalid result according to the contract. Integer reduction never silently loses precision.

Separate source membership mask and destination mask; e.g., SUM F0,R2,V0 then MASKED_WRITE R0,F0,V1. This handles dependent employees who are not themselves contributors. Weighted sums and split/credit allocation lower to multiplication and masked writes/reductions; verify units and conservation. An optional future grouped indexed aggregation can reduce repeated scans, but is not required in MVP. Complexity of G separate reductions is O(GNS), with small N anticipated initially. No arbitrary expressions or business-specific opcodes are needed.

### 4.7 Indexed external storage (general LOAD/STORE)

Both commercial and counterfactual programs can load and store additional values outside the fixed register file by numerical slot index. `PUBLISH`/`IMPORT` are semantic aliases or compiler annotations for STORE/LOAD on exposed slots, not separate mandatory VM mechanisms. Each slot descriptor specifies stable business ID, numeric index, element type, shape (N or 1 per world), unit, owner, access mode, lifetime, entity-space identity, world IDs, and validity metadata. A node may store a full typed register; if only a subset is meaningful, record validity/scope explicitly. Slots can hold temporary batch intermediates or durable published outputs. STORE captures a copy, not a mutable register alias; LOAD copies into compatible working memory. No automatic spilling. Initial storage can be an in-memory host-managed indexed buffer collection; “external” does not imply disk or network. Physical slot layout is host-managed, not part of the working register ABI.

Storage indexes are resolved at compilation and bound to a run-specific namespace. Commercial scratch slots are writable during commercial execution. On successful completion, exposed commercial slots and R0 result (if required downstream) are sealed into the immutable snapshot. Policy programs have read-only access to explicitly exposed commercial slots and independent read/write private policy storage. They may not mutate commercial snapshots, access unrelated policy outputs or cause commercial re-execution implicitly. Validate bounds, type, shape, world alignment, initialization, ownership and access before copying. Publish only completed worlds; failed/cancelled runs cannot become complete snapshots.

For batch mode, map slot values to global simulation IDs rather than transient batch positions. Persistent slots may be retained across all batches subject to memory budget. Temporary slots may be released after their last consumer or batch completion. A new compatible policy reuses a full retained snapshot without stochastic calls. If only a subset of worlds/slots was retained, explicit deterministic replay may be needed; disclose this. The host records source identity, slot descriptors, dependencies and final result metric. No cross-world mutable state is exposed to instructions.

### 4.8 Worked entity-state execution

Use the original golden fixture with entity order `[E1,E2,E3,ManagerA,ManagerRegion,TeamA,Region]`. SRC = `[100,200,100,0,0,300,400]`; the manager rows are not atomic contributors. Commercial R1 contains `[0.5,1.2,1.0,undefined,undefined,undefined,undefined]` (undefined represented by validity metadata, not a numerical literal). R0 is attainment ratio state. For readability, mask constants and external indices below are named aliases resolved numerically by the compiler.

```text
Node individual attainment:
  LOAD_CONST V0, atomic_employee_mask
  MASKED_WRITE R0, R1, V0
  # Compute revenue only on selected rows (lower via safe masked inputs
  # or a masked arithmetic variant; no reads of undefined R1 rows).
  MOVE R2, zero_population
  MASKED_WRITE R2, R1, V0
  MUL R2, R2, SRC
  STORE atomic_revenue, R2
Node Team A attainment:
  LOAD R2, atomic_revenue
  LOAD_CONST V0, team_a_contributor_mask
  SUM F0, R2, V0                  # 290
  SUM F1, SRC, V0                 # 300
  DIV F2, F0, F1                 # 290/300
  LOAD_CONST V1, team_a_row_mask
  MASKED_WRITE R0, F2, V1
Node region attainment:
  LOAD R2, atomic_revenue
  LOAD_CONST V0, atomic_employee_mask
  SUM F0, R2, V0                  # 390
  STORE unique_revenue, F0
  SUM F1, SRC, V0                 # 400
  DIV F2, F0, F1                 # 0.975
  LOAD_CONST V1, region_row_mask
  MASKED_WRITE R0, F2, V1
Node dependent manager attainment:
  LOAD_CONST V0, team_a_row_mask
  SUM F0, R0, V0
  LOAD_CONST V1, manager_a_row_mask
  MASKED_WRITE R0, F0, V1
  LOAD_CONST V0, region_row_mask
  SUM F0, R0, V0
  LOAD_CONST V1, manager_region_row_mask
  MASKED_WRITE R0, F0, V1
  STORE commercial_attainment, R0
  HALT
```

`zero_population` is a typed zero vector constant. The final R0 is `[0.5,1.2,1,290/300,0.975,290/300,0.975]`. Atomic revenue remains `[50,240,100,0,0,0,0]` with declared contributor scope. For the policy, LOAD commercial attainment, evaluate curves and multiply target incentives only for the five payable employee/manager rows, then STORE payout components and use a payable mask to reduce total payout. Policy R0 can return the payout vector. The golden total is 35.15; disabling ManagerA yields 29.55 with unchanged commercial revenue 390. Never sum all R0 rows indiscriminately. More complex factors or policy weights use separate node programs or external slots.

### 4.9 Batching, replay and audit

A batch contains S independent worlds, each initialized with its source-specific stochastic samples in R1. The provider may generate source vectors and scatter into world-major R1 or fill strided destinations directly; this is a host implementation choice. Non-source rows are not sampled and are invalid until the commercial program computes them. The shared constant segment and SRC are reused for every batch of the resolved program. Preserve global world IDs and deterministic reduction order across batch sizes. Reset scratch/state and validity at the start of each program/world, avoiding data leakage between policies or batches.

Retain named commercial slots for compatible counterfactual policies where practical. Bounded batches can evaluate several policies before release; later policy evaluation may require replay when slots were not retained. Trace mode replays a single world and captures node IDs, row scopes, changes to R0, selected operands, validity, scalar reductions and slot writes. Report actual memory and timing, including external storage, rather than assuming fixed working registers bound total process memory. WASM-compatible execution is preferred for the initial VM; defer SIMD, GPU, binary opcodes, operator fusion, optimized sparse/group aggregation and sophisticated caching until benchmarked. Functional group/sparse operations are mandatory and may initially use existing typed primitives.

### 4.10 TypeScript-like WASM-first execution-target and bridge gate (Set 07)

The ABI is independent of language and intentionally WASM-friendly: f64/i64, explicit offsets and byte order, 8-byte numerical alignment, compact structural metadata, checked conversions and no host pointers in portable files. Start with a TypeScript-like source-to-WASM toolchain: AssemblyScript is the preferred first candidate ([language and compiler documentation](https://www.assemblyscript.org/introduction.html)). It is not a general TypeScript-to-WASM compiler; use its explicit f64/i64 and low-level memory types, keep host BigInt in strict TypeScript, and do not assume JavaScript objects, exceptions, closures or ordinary npm packages work in WASM. Keep compilation/runtime dependencies separate from the browser UI and choose the smallest runtime compatible with explicit buffer ownership; do not use unmanaged memory unsafely to save bytes.

During Set 07 first demonstrate a minimal actual AssemblyScript→WASM→TypeScript round trip (or an explicitly approved equivalent TypeScript-like toolchain) for f64 and i64 including negative and >2^53 values and signed limits, byte offsets, constant layout, checked arithmetic and actual Node/browser-worker instantiation. Exercise debug and optimized WASM binaries, structured errors/status codes, checked allocation/size/offset/narrowing, memory growth and view refresh, and deterministic cleanup. Avoid relying on exceptions/traps for routine validation failures; turn unexpected traps into host error states without publishing incomplete worlds. Prove actual compiled WASM behavior, not JavaScript emulation or generated JS alone. Pin compiler/runtime and record commands/version/size. Select one implementation target at that gate; if the first choice cannot meet checked arithmetic, ABI, toolchain, maintainability or memory requirements, document actual evidence before proposing Rust→WASM as a later alternative or an ABI-compatible TypeScript-to-JavaScript contingency for explicit approval. Never maintain two production evaluators. An installed Rust target is historical preflight context only, not an implementation requirement or a benchmark.

Use a small versioned batch interface: validate and marshal immutable compiled programs/constants/inputs before execution, own/release buffers, refresh views after memory growth, copy exposed snapshot slices, and do not cross JS/WASM boundary per instruction or employee. Browser worker and Node host must use matching semantics; compare actual golden results, errors and invariance, document target-specific float tolerances. If a future Rust port is approved, preserve the same ABI and independent oracle suite, replace rather than duplicate the production interpreter, and measure benefit against the accepted baseline. No speed claim until benchmarked.

## 5. Canonical data, joins and register binding

### 5.1 Canonical model

Store a portable versioned JSON project internally; CSV is a convenient import/export format. No database is required. Required project sections: schema version, tables and sparse keyed assets, reusable generator graphs/assets, commercial and policy graph definitions, curve definitions, commercial scenario definitions, policy definitions, published output manifests, financial scope selections, configuration and seed. Store presentation metadata separately from semantic content. A draft and valid executable revision are distinguished; migrate supported earlier model versions explicitly, reject unknown incompatible versions without data loss.

Use case-sensitive opaque string IDs and preserve leading zeroes. Separate employee ID (business entity), source ID (independent stochastic/revenue source), node ID (graph node), port ID (output), incentive ID (payable obligation) and simulation ID (world index).

### 5.2 Joinable tables

Illustrative logical tables (CSV filenames are examples; store normalized tables in JSON). Composite keys are tuples, not ambiguous concatenated strings.

| Table | Primary key | Contents / role |
| --- | --- | --- |
| employees | employee_id | Roster, team, region, role, descriptive fields |
| entities | entity_id | Entity type, employee/source/component reference, stable row mapping; may be derived from joined model |
| sparse_lookups | (table_id, declared key tuple) | Only explicitly entered typed fixed records, including zero/false; declared value column, unit, grain and join/missing policy |
| generator_assets | generator_id | Versioned typed stochastic graph or simple provider configuration, named outputs and stable stream/binding IDs |
| entity_relationships | (relationship_id, from_entity_id, to_entity_id) | Membership or dependency edges, optional explicit allocation weight |
| node_scopes | (program_id, node_id, scope_id) | Read/contributor/destination entity selections and declared metric/state versions |
| storage_slots | (program_id, slot_id) | Typed external index binding, shape, units, scope, access, lifetime and publication |
| revenue_sources | source_id | Employee reference where applicable, quota, currency/period, enabled, stochastic profile reference |
| nodes | (program_id, node_id) | Node type, operation, configuration |
| edges | (program_id, edge_id) | Named source/target ports, optional weights, explicit input position |
| performance_profiles | profile_id | Provider type, provider parameters |
| source_profiles | (commercial_scenario_id, source_id) | Sparse profile/provider overrides |
| commercial_scenarios | commercial_scenario_id | Base references, commercial overrides and profile defaults |
| policies | policy_id | Policy program reference, policy defaults and overrides |
| incentives | (policy_id, incentive_id) | Recipient reference, target incentive, curve ID, enabled, policy metric binding |
| payout_curves | (curve_id, attainment) | Factor breakpoints; curve-level out-of-range policy |
| bindings | (program_id, binding_id) | Binding kind, source table/field or imported port, resolved unit and target port |
| financial_scopes | scope_id | Explicit atomic revenue source IDs and payable incentive IDs (scoped to corresponding program) |

For simple Quick employee rosters, create one independent revenue source per row from required opaque `id` and `quota`; `name` and `commission` are optional. Explicitly map currency/period (generic currency label for synthetic demo only); preserve leading zeros. Generate real commercial and, if requested, independent policy DAGs, not a special evaluator. Pooled incentive recipients need not be independent revenue generators. A person may have multiple sources or distinct payout components, so do not assume a one-to-one mapping outside Quick. The raw commission column is unchanged; recommend amount vs rate from header (commission_amount/commission_rate, etc.), declared units, percent/currency syntax and consistent pattern; do not guess solely by magnitude. Show evidence and preview, allow easy override without re-import, confirm ambiguous/mixed values or run commercial-only. Persist mapping/scale/unit and lineage. Explicit amount = target incentive at 100%; rate × applicable quota = target incentive for the Quick template; do not confuse percentage scale or rate with payout factor. Policy-only mapping edits do not invalidate commercial worlds. Distinguish blank/unknown from explicit zero.

A shorthand node row with `next_node` is allowed only for an unambiguous single edge. Normalize it to port-aware edges; require explicit named ports for multi-output nodes, ordered input positions or splits.

### 5.3 Keyed joins and data resolution

Use declarative left joins with a known key set, a filter where required and a unique right match. Resolve joins once per relevant scenario/policy compilation.

Typical lineage:

```text
revenue_sources.employee_id -> employees.employee_id
revenue_sources.profile_id -> performance_profiles.profile_id
revenue_sources.source_id + commercial scenario filter -> source_profiles
incentives.recipient_id -> employees.employee_id (if roster-backed recipient)
incentives.curve_id -> payout_curves (group breakpoints into validated curve objects first)
incentives.metric_binding -> published commercial port or policy metric port
```

A declarative example:

```json
{
  "left_table": "revenue_sources",
  "right_table": "source_profiles",
  "keys": ["source_id"],
  "right_filter": {"commercial_scenario_id": "$commercial_scenario_id"},
  "cardinality": "many_to_one",
  "missing": "inherit"
}
```

Validate key completeness, type compatibility, uniqueness after filtering, unknown references, ambiguous overlapping fields and expected cardinality. Reject duplicate right rows rather than multiplying contributors. Missing required fields or references are errors; missing optional overrides inherit with a diagnostic where useful. Preserve explicit zero and false. A join that would normally be one-to-many, such as attaching curve breakpoints, must first normalize to one validated grouped object per curve ID. Do not build a general SQL engine.

CSV ingestion must handle quotes, embedded commas and newlines, CRLF, blank fields and headers. Parse declared numeric/percentage columns explicitly, reject ambiguous locale and nonfinite values, and never guess whether 90 means 90 or 0.90. CSV and canonical JSON only for MVP; no XLSX parser.

**Fixed-value column operation:** adding a new fixed value column to any keyed input or evaluated table creates exactly two logical nodes: a source/table node for a sparse asset with `{id (or key tuple), value}` records and a JOIN to the selected left port. Existing input-field edit is not a new node. Store only entered records, including zero/false, preserve stable IDs/units/grain and default missing to undefined (explicit default/inherit/required handling configurable). Duplicate right matches are errors; never multiply left rows or key by position. Later edits change the asset rather than create duplicate nodes; both table and graph reflect edits. At compile time bind aligned values and validity with stable IDs; no per-world string lookup. Test arbitrary keyed entity types and multi-source/aggregate grains, not only the example.

### 5.4 Entity, constant, source and register binding manifest

Resolve joined tables before compilation into a stable entity directory (entity ID ↔ row), SRC quota array, immutable constant segment, stochastic source bindings, node read/write masks and external slot descriptors. No table joins or string ID lookups inside numerical loops. Choose canonical entity order independent of CSV row order (e.g. stable employee IDs first, then other entities ordered by type and ID); preserve the mapping in snapshots. A policy must share the commercial entity space or be rejected as incompatible; adding policy-specific component rows requires reserving them in the common entity space or rebuilding a compatible snapshot with explicit mapping.

| Binding | Example | VM treatment |
| --- | --- | --- |
| Joined quota | source S001 quota | SRC[entity_index] |
| Joined target incentive | policy × recipient/component | Float64 constant array aligned to entity rows |
| Joined membership | Team A contributors | Int64 constant array length N, loaded into V0 |
| Joined destination | Team A entity or dependent manager | separate Int64 mask loaded into V1 |
| Joined curve | curve ID and breakpoints | validated constant arrays/operator parameter |
| Stochastic binding | source profile S001 | provider fills R1[world, entity_index] |
| Published business metric | commercial attainment | typed external slot; LOAD into policy register |
| Computed node result | team attainment | masked update of declared R0 rows and/or STORE |

A binding manifest records stable source/record key, field, scenario override lineage, entity row or scope, metric/unit, constant directory index or storage slot, node program and access mode. Physical working register references are fixed, not allocated per port. Stable logical ports refer to declared state versions, entity scopes or external slots. A snapshot exposes named contracts mapped to numeric indexes, not the transient contents of scratch registers.

Example: a roster join yields employee E001 at entity row 0, quota 100000 in SRC[0], source S001 profile mapped to R1[world,0], membership in Team A represented by contributor mask, and a separate mask targeting the Team A entity row. A policy join yields target incentive in a constant array and maps its commercial metric to a read-only indexed slot. Aggregate quotas are explicit or derived consistently from atomic quotas and validated; they must not enter atomic accounting a second time. Multiple memberships can produce separate masks without requiring a tree.

Test roster + profiles + incentive/curve joins against in-memory fixture, validate complete and unique entity references, reject conflicting row assignments and ambiguous allocation, preserve explicit zero/false and stable IDs. Changing input row order must not change resolved semantics, row mapping or sampled worlds.

**Functional sparse allocation (distinct from fixed-value joins):** a reusable typed relationship table maps source IDs to destination IDs with finite nonnegative weights. Declare orientation, input/output grain/unit, destinations, missing memberships/empty groups, and whether the output is conserved allocation (each participating source's outgoing weights sum to one within documented tolerance) or explicit overlapping credit (weights may total more than one; declare policy and never count resulting credits as additional atomic revenue). No hidden normalization, missing-weight guessing or hard-coded organizational logic. Bind numeric indexes and weights once; reference lowering can use typed multiply and masked reductions; a dedicated deterministic operator only if approved after verifying baseline. GROUP_SUM and MAX use explicit contributor/destination grain and matching units. Keep atomic revenue identity independent of role credits. The user authors the actual commercial model in the workbench.

## 6. Scenarios, counterfactuals and reuse

### 6.1 Separate scenario dimensions

A commercial scenario defines a complete resolved commercial model and stochastic assumptions. A policy defines a compensation program to evaluate against compatible commercial outputs. An analysis run selects pairs of commercial scenario IDs and policy IDs; it can request a cross-product when useful.

```json
{
  "commercial_scenario_id": "baseline_performance",
  "base_model_id": "commercial_base",
  "profile_id": "default_lognormal",
  "source_overrides": {"S001": {"quota": 100000}}
}
```

```json
{
  "policy_id": "no_team_pool",
  "base_policy_id": "standard_sip",
  "incentive_overrides": {
    "team_a_manager": {"enabled": false}
  }
}
```

```json
{
  "commercial_scenario_ids": ["baseline_performance", "downside"],
  "policy_ids": ["standard_sip", "no_team_pool"],
  "iterations": 50000,
  "seed": 42,
  "common_random_numbers": true,
  "financial_target_ratio": 0.09
}
```

The commercial/policy models may store sparse differences from named base versions. Topology changes are explicit model variants or documented edits. Reject cycles in inheritance and ambiguous conflicts.

Precedence per field: model/generator defaults → scenario/policy defaults → matching team/role overrides → employee override → specific revenue-source override (or incentive-specific override on policy dimension) → explicit node override. Specify priority if a same-level team and role override conflict; otherwise fail. Resolve fields independently; missing means inherit, zero and false are explicit, and null is allowed only where declared. A commercial scenario cannot override payout-only fields; a policy cannot override upstream quotas or source participation.

### 6.2 Snapshot identity and alignment

Record resolved model/graph/binding fingerprints or equivalent versioned identities, provider configuration and implementation version, master seed, random-stream scheme version, global simulation IDs, iteration count, published port manifest, numerical VM version and applicable financial revenue scope. The identity must include all semantically relevant inputs, using deterministic canonicalization; exclude purely presentational metadata. These identities are cache keys, not cryptographic security guarantees.

A policy compatible with the snapshot's published contracts may reuse it without stochastic or commercial recomputation. Invalidate cached results when a dependency changes. Keep simple whole-program identities first rather than implementing a fine-grained dependency cache.

| Change | Regenerate commercial worlds? | Evaluate policy again? |
| --- | --- | --- |
| Quota, commercial KPI rules, contributor scope, stochastic profile | Yes | Yes |
| Payout curve, incentive amount, policy metric weights, eligibility | No | Yes |
| Financial target ratio only | No | No payout recalculation; recompute risk/exposure |
| New policy importing an unpublished metric | Rebuild/extend snapshot from same commercial assumptions | Yes |
| User-facing labels or layout | No | No |

Each complete policy run must report which snapshot it evaluated. Compare policies on the same worlds by simulation ID, not matrix position alone. Comparing different commercial assumptions may use common indexed draws where explicitly compatible; mark differences as commercial assumptions rather than policy effects. If runs have unrelated seeds or unverified alignment, report unpaired summaries instead of claiming a paired comparison.

### 6.3 Revenue accounting versus compensation accounting

Declare the financial denominator as an explicit set of unique, atomic incremental revenue source output IDs. Sum only these outputs once and exclude team/region aggregates and split outputs representing the same underlying revenue. If a dataset contains duplicated underlying deals, allocate or deduplicate them before declaring atomic sources. If source participation is changed, apply it consistently to applicable quota, revenue and commercial rollups. Do not infer atomicity merely from graph shape.

Declare an explicit set of distinct payable incentive component IDs for each policy. A recipient may have multiple components if they are distinct obligations. Never sum an incentive summary together with the underlying components.

- Disabling a payout or pool sets that obligation to zero and cannot change commercial performance or revenue.
- Disabling a contributor excludes applicable revenue and quota from the commercial model and denominator. Its associated payout eligibility must be explicitly addressed by the policy; do not silently redistribute quotas or budget.
- Credits, split metrics and pooled attainment may affect incentives without creating new financial revenue.
- Payout-only modifications must preserve identical commercial snapshot outputs.

### 6.4 Payout policies

An incentive is computed as:

```text
payout = enabled ? target_incentive × payout_curve(compensable_attainment) : 0
```

Store ordered breakpoints with curve_id, attainment and payout_factor. Implement continuous piecewise-linear interpolation. Out-of-range behavior is explicit: clamp (proposed default) or linear_extrapolate. Reject duplicate/non-increasing breakpoints, malformed curves and invalid or negative factors; if extrapolation creates a negative factor under an otherwise nonnegative plan, surface an invalid policy result rather than silently clipping it. No negative recovery/clawback in MVP. Signed commercial attainment, if explicitly permitted, requires a compatible nonnegative payable policy (for example, an expressly authored input MAX with zero or a curve with explicit lower clamp); never silently floor negative payout or alter upstream revenue. A truly discontinuous payout cliff requires a dedicated step/threshold operator later; do not approximate it silently using continuous interpolation.

Illustrative curve:

```csv
curve_id,attainment,payout_factor
standard,0,0
standard,0.8,0.6
standard,1,1
standard,1.2,1.3
standard,1.5,1.75
```

Quick template: for confirmed monetary commission, use the amount as target incentive; for rate, normalize with its confirmed scale and multiply by applicable quota. On nonnegative attainment, use a disclosed linear factor f(a)=a (breakpoints 0→0 and 1→1, explicit linear extrapolation above 1); no hidden cap. It does not replace the standard accelerated golden curve. If no commissions are present, commercial-only results are valid. If some are missing, default to commercial-only; optional known-only payout must be explicitly accepted and labeled with covered rows/quota, never as total population payout. An explicitly signed commercial model must author/confirm its own compatible payout handling; do not allow negative payable factors under the Quick template.

A policy may import several commercial metrics and combine them before applying a curve, or apply separate curves to distinct KPI components. Nonlinear curves mean these approaches are not generally equivalent, so express them explicitly. Weights and any normalizations must be declared. Policy-level eligibility and incentive budget allocations must be explicit; the world snapshot remains unchanged.

### 6.5 Optional matrix acceleration for fixed policy structures

If commercial worlds and payout factors are fixed, a change in target incentive amounts is linear in those amounts:

```text
F[c,s] = payout factor for component c, world s (0 for disabled component)
P[s]   = sum_c(T[c] × F[c,s])
P_all  = W × F
```

Rows of W represent alternative plans' target incentive amounts, columns of F represent worlds. This is an exact shortcut when components, factors, eligibility (or equivalent zero weights), and metric semantics remain fixed. Changes to curves, KPI weights, payout interactions or eligibility may require recalculation of the relevant policy program or factor vectors. More complex cross-component rules are not generally a linear weighting problem.

Keep the policy VM as the source of truth in MVP. If future workloads require this shortcut, test the result against VM execution, using the same components, numerical tolerance and simulation IDs. This is a potential optimization, not a requirement for counterfactual evaluation.

## 7. Layer 1 — Stochastic provider

### 7.1 Provider contract and ownership

A stochastic provider generates primitive numerical input vectors. It does not know about the business DAG, organizational rollups, incentive recipients, payout curves or financial ratios. Commercial and policy programs are deterministic given resolved inputs.

Each independently stochastic source has a stable source ID and a resolved provider configuration. Use source ID rather than employee ID where one employee has multiple independent sources. Multiple uses of the same stochastic output read its bound entity row in R1 or an explicitly saved copy. Pooled recipients are not sampled independently when their metrics depend on commercial outcomes.

The following TypeScript-like contracts describe the intended boundary, not a final interface or implementation:

```typescript
type SimulationId = number; // nonnegative safe integer, globally indexed per run
type Unit = "ratio" | "currency" | "count" | "scalar";

interface RandomAccess {
  uniform(sourceId: string, simulationId: SimulationId,
          stream: string, drawIndex?: number): number;
  // Defined range [0,1); distributions needing (0,1) use a documented
  // deterministic endpoint-safe conversion.
}

interface ProviderContext {
  sourceId: string;
  simulationIds: readonly SimulationId[];
  random: RandomAccess;
}

interface StochasticProvider<Config> {
  readonly kind: string;
  readonly version: string;
  validate(config: Config): readonly ValidationIssue[];
  fill(config: Config, context: ProviderContext, out: Float64Array): void;
  diagnostics?(config: Config): DistributionDiagnostics;
}
```

The initial contract assumes a single primitive output vector per binding; generator assets may contain composable typed branches/router but publish the single contracted primitive output. Later multi-output providers require explicit approval. Each provider must validate parameters, write exactly the requested output width, preserve simulation order, and produce finite values in the declared domain (or a structured numerical error). The runner allocates output buffers, supplies random access and binds output vectors to the appropriate R1 entity rows in each world. A per-source contiguous staging vector is permitted before scatter into world-major memory; do not sample dependent or synthetic aggregate rows. Providers do not perform table joins, mutate configuration or allocate unrelated graph results. Batch width and execution order must not change a provider's results for the same simulation/source ID.

Maintain a small explicit registry of supported provider kinds and versions; configuration is data, not executable code. Per-source configuration can vary through joined overrides. Provider diagnostics optionally report theoretical moments, quantiles and threshold probabilities where known; they do not replace actual simulation results.

### 7.2 Fixed input path (deterministic verification)

Before adding randomness, support a fixed provider or equivalent explicit fixed-input override. A general fixed provider returns a finite declared value for every requested simulation ID. This supports the all-100% primitive-attainment reference, deterministic fixtures, and edge testing at exactly zero. No random draws are necessary.

The same commercial and policy VM path must run with fixed inputs or stochastic vectors. A fixed provider is a testing and deterministic-scenario facility, not the first stochastic distribution.

### 7.3 First stochastic provider: lognormal attainment

Use a lognormal distribution for nonnegative, right-skewed primitive attainment, not for the final computed compensable attainment. It is a simple continuous starting point; it does not imply that sales performance actually follows this distribution. Review plausibility and tail diagnostics before using results for decisions.

Accept arithmetic mean attainment m (m > 0) and standard deviation s (s >= 0) as the business-facing parameterization. Both use decimal ratio units; for example m = 0.95, s = 0.20 means 95% arithmetic mean, 20 percentage points standard deviation. Resolve an illustrative default profile only from explicitly configured values; do not assume these values for actual customers.

Transform to log-space parameters:

```text
sigma² = ln(1 + (s/m)²)
sigma  = sqrt(sigma²)
mu     = ln(m) − sigma²/2
Z      ~ Normal(0, 1)
A      = exp(mu + sigma × Z)
```

For an inverse-transform implementation, define Z = inverse_standard_normal_CDF(u) where u is derived from the indexed random stream and lies strictly in (0,1). Use a documented, tested normal quantile routine with endpoint handling. Another seeded normal-sampling implementation is acceptable if its draw addressing, algorithm version and CRN behavior are specified and tested. For s = 0, return exactly m as a deterministic case without unnecessary exponentiation.

Validate finite m and s, the transformed parameters, supported numerical range and generated values; reject overflow/underflow that makes output nonfinite or violates the declared positive support. Prefer numerically stable calculations (e.g. log1p for the logarithmic transformation where applicable) and test limiting cases. No silent maximum attainment, clipping, rescaling, hidden truncation or redraw-until-accepted. A lognormal has positive, unbounded theoretical support and may generate extreme ratios; a desired business cap or bounded distribution is an explicit modeled rule or future provider. Exact zeros require a fixed input, explicit zero mechanism or another provider, not a plain lognormal draw.

Expose theoretical diagnostics for s > 0:

```text
E[A]       = m
Var(A)     = s²
Median(A)  = exp(mu)
Q(p)       = exp(mu + sigma × inverse_normal_CDF(p)), 0 < p < 1
P(A >= t)  = 1 − Phi((ln(t) − mu) / sigma), t > 0
P(A >= t)  = 1, t <= 0
```

For s = 0, derive probabilities and quantiles from the fixed value m. Report empirical moments, quantiles and threshold shares separately for primitive generated attainment and any selected evaluated commercial/business or compensation metrics; they need not agree. For an untransformed revenue source, the expected revenue is quota × m, but subsequent non-linear transformations or pooled payouts need not equal calculations at expected attainment.

Example normalized configuration and optional overrides:

```json
{
  "profile_id": "baseline_lognormal",
  "provider_kind": "lognormal",
  "parameters": {"mean_attainment": 0.95, "stddev_attainment": 0.20}
}
```

```csv
commercial_scenario_id,source_id,mean_attainment,stddev_attainment
historical,S001,1.08,0.13
historical,S002,0.82,0.25
```

The example assumes these are business assumptions, not fitted estimates. With 40 independent sources, realized proportions at/above thresholds vary between worlds rather than enforcing exact headcount proportions. The simple lognormal provider does not directly encode three separate population groups; use diagnostics to quantify implied percentages. A desired percentage can be compared with the implied CDF, but do not silently solve arbitrary overlapping constraints.

### 7.4 Random access and common random numbers (CRN)

Randomness is a deterministic function of master seed, global simulation ID, stable source ID, stream name, draw index (if used) and the documented PRNG/stream version. Use a tested seeded/counter-based or random-access generator. No Math.random(), wall-clock seeds or dependence on loop order. Implement stable stream addressing so adding a source, adding a policy, changing topological order or changing batch width does not alter existing source draws.

For the initial lognormal, use a named stream such as `attainment_quantile`. If a source later has more than one independent stochastic primitive, include its stable binding/output identity in the stream namespace so unrelated primitives do not accidentally share draws. A fixed input does not need a draw; addressing is independent of consumption. Pooled and policy nodes do not draw randomness.

With CRN enabled, do not include commercial scenario or policy IDs in the shared stream key. Identical provider inputs yield identical primitive draws; changing lognormal m or s may change attainable amounts while preserving common random quantiles. Policies operating on the same materialized snapshot require no stochastic provider calls at all.

A different provider kind or stream scheme is not guaranteed to couple outcomes via the same quantile; document coupling deliberately rather than claiming equivalence. If independent random streams across commercial scenarios are requested, identify the intentional scenario isolation in the stream configuration and prohibit treating those runs as paired CRN samples. Store master seed, stream algorithm/version and provider versions with run results.

## 8. Mandatory MVP stochastic graph extensions and optional enhancements

Set 0G delivers fixed + lognormal core; Set 0M adds Gaussian, Uniform routing and configurable scaled Beta/shifted Lognormal. Do not replace the original fixed/lognormal contract. Other extensions in §§8.1–8.3 remain optional in Set 0S except the new provider graph and required distributions explicitly specified in §§8.4–8.5. Separate provider gates and versions; no statistical fitting or implicit correlation from role hierarchy.

### 8.1 Legacy two-gate three-group mixture (optional, retained from v0.1)

Users may prefer assumptions about typical, bottom and top performers. The label normal denotes the typical performance group, not necessarily a Gaussian distribution.

For each independent contributor in each world use indexed uniforms u1, u2, u3 in [0,1):

1. If u1 < p_normal, select normal.
2. Otherwise, if u2 < p_top_given_extreme, select top; else bottom.
3. Sample the selected band's distribution using u3.

```text
P(normal) = p
P(top)    = (1 − p) × q
P(bottom) = (1 − p) × (1 − q)
```

Support either conditional parameters or unconditional population shares. Convert with p = share_normal and q = share_top / (share_top + share_bottom); if p = 1, canonical q = 0.5. Validate probabilities, unconditional sums and inconsistent simultaneous representations.

Example: 80% normal, 10% bottom, 10% top; p = 0.8, q = 0.5. Initial conditional distributions: fixed and uniform; later triangular. Ordered non-overlapping half-open bands: bottom [0.60,0.90), normal [0.90,1.05), top [1.05,1.40). The example produces mean 0.9775 and expected group counts 32 / 4 / 4 for 40 independent sources. Realized counts vary; exact headcount constraints are a separate future sampling policy with explicit rounding and assignment rules.

Name independent streams `group_gate`, `extreme_gate` and `within_group`; address all independently of branch execution. If group labels are exposed for reporting, retain them as optional categorical diagnostics keyed by source/world, not floating-point business register semantics.

Population moments are derived, not independently enforced:

```text
E[A]       = sum(w_g × mu_g)
Var(A)     = sum(w_g × (sigma_g² + mu_g²)) − E[A]²
P(A >= t)  = sum(w_g × P(A_g >= t))
```

Uniform [a,b) mean = (a+b)/2; variance = (b−a)²/12. Distinguish group label from numeric thresholds: typical performers can exceed quota; a below-quota source need not belong to the bottom group.

Employee/source-specific priors adjust both p and q through the same joined configuration mechanism. As a check, p = 0.4, q = 0.9 implies normal 40%, top 54%, bottom 6%; p = 0.4, q = 0.1 implies normal 40%, top 6%, bottom 54%. Do not automatically convert arbitrary historical mean/SD into mixture priors.

### 8.2 Other providers and correlated performance

The direct Gaussian provider is mandatory in §8.4. Other fitted or alternative distributions remain optional. A distribution provider may be selected per source if compatible with its binding contract.

Initial lognormal worlds assume independent contributors conditional on profiles. A team or regional rollup does not itself create stochastic dependence. A later simple hierarchical Gaussian factor construction can generate latent shared shocks:

```text
Z_i = sqrt(rho_region) × F_region
    + sqrt(rho_team) × F_team(i)
    + sqrt(1 − rho_region − rho_team) × epsilon_i
```

Factors are independent standard normals per relevant simulation and stream; shared stable factor IDs induce dependence. Validate nonnegative factor shares with total <= 1. For lognormal, use Z_i in the lognormal transformation; for the mixture, transform to uniforms Phi(Z_i), using separate factor streams for different gates/draws as declared. This preserves marginal distribution semantics under the stated assumptions. Latent rho values are not necessarily exact Pearson correlations of final nonlinear attainment. A full covariance matrix is out of scope.

### 8.3 Statistical input estimation and shrinkage

Use any shrinkage to estimate uncertain future performance assumptions, never to alter actual earned pay. For categorical history, Dirichlet-multinomial smoothing is (group_count + alpha × population_probability) / (n + alpha), using comparable peers and documented strength alpha. Convert to conditional mixture priors. For lognormal inputs, estimation from repeated observations and appropriate hierarchical shrinkage can be later additions; distinguish arithmetic moments and log-space moments, test data quality and uncertainty, and preserve predictive variability. Do not label simple fixed-weight smoothing as classical James–Stein estimation.

### 8.4 Gaussian (mandatory Quick profile)

Default illustrative profile: center/median 1.00, standard deviation 0.20 (20 pp), clamp negative draws enabled. Use a documented indexed standard-normal quantile on an open interval, shared base draw for compatible CRN comparisons. Editable `clamp_negative_to_zero` is an explicit versioned semantic option; on returns max(0, center+SD×Z), off returns the raw signed Gaussian. No silent clipping, truncation, resampling or forced normalization. Center/SD describe the underlying Gaussian, not necessarily its realized moments after clamping. Report theoretical and empirical results distinctly, including point mass P(raw≤0), transformed moments/quantiles and support. With center 1.00 and positive SD, theoretical probability A≥1 is 0.5 in both modes; not exactly half a finite group/world. At SD=0 handle exact thresholds and deterministic value. For incompatible negative domain when clamp off, report a clear validation error and let the user choose clamp or explicitly configure a signed-capable commercial model. Raw signed draws work for approved compatible metrics; no automatic negative revenue or clawback assumption. Validate finite parameters and nonnegative SD, generated values and endpoint handling. Signed input compatibility is explicit per binding; preserve signed revenue/exposure if such a commercial model is explicitly defined; nonpositive revenue/zero quota follows §9. Do not silently alter draws when a business node is incompatible.

### 8.5 Generator assets and configurable hierarchical router

A saved generator asset is a typed, acyclic stochastic graph compilable to a provider plan. Validate graph references, declared supports, finite parameters and compatible output unit/shape. Resolve overrides once; no graph traversal/joins/string resolution in numeric sampling loops. Share existing provider math, keep sampling outside VM, and expose theoretical or bounded empirical preview independently of commercial compilation. Version stream scheme/operator/asset semantics (exclude label/layout and unused assets from run identity); maintain per-source and per-binding addresses with common random numbers where explicitly compatible.

Starter template (editable, illustrative—not empirical claims):

| Branch | Share | Distribution/support | Suggested parameters |
| --- | ---: | --- | --- |
| Under | 15% | scaled Beta [0.60, 0.90] | alpha=2, beta=2 |
| Core | 75% | scaled Beta [0.90, 1.05] | alpha=2, beta=2 |
| Over | 10% | shifted Lognormal above 1.05 | mean increment .15, SD .10 |

Use one independent addressed uniform `router_gate`, in [0,1): under for u<share_under, core for share_under≤u<1-share_over, over otherwise. Shares finite/nonnegative and sum to one; under+over≤1; core is the remainder; zero-width branches legal and never sampled. Address branch samples through stable node/binding/branch stream IDs and explicit draw indexes; no stream consumption dependence on branch/order or workers. Use open-unit uniforms for quantile functions, or an independently tested bounded/versioned sampling design with indexed draw indices. New router is distinct from legacy two-gate p/q; do not claim sample coupling across schemes. Employee/source overrides set under and over fields independently using §6.1 precedence, validate resolved totals, derive core, show effective/inherited profile lineage. Do not enforce exact headcount or infer correlation.

The scaled Beta is L+(H−L)×Beta(alpha,beta), alpha,beta>0, finite L<H; adjacent continuous supports can touch, define half-open routing/value-band display conventions and test numerical endpoints. For over, use L+Lognormal(m,s), m>0 and s≥0 defined on the positive increment (arithmetic moments). All shapes, shifts and band limits editable during setup and later. Default upper bound is unbounded; if a finite upper bound is offered, require an explicitly chosen mathematical treatment (e.g. cap at U, with point mass and diagnostics, versus a separately approved conditional truncation). No automatic redraw or interpretation of capped parameters as unchanged moments. The exact optional bounded-tail mode is approved at provider preflight, not guessed; support editing the lower boundary and configuration of the upper support policy. Reject incompatible/inverted bands, invalid/nonfinite values or unsupported numerical ranges. Test zero-share, endpoints, degenerate SD and stability of draw addressing. For this starter, component means .75/.975/1.20 yield mixture mean .96375 and P(A≥1)=.10+.75×(7/27)=.294444… . These differ from Gaussian P(A≥1)=.5; group membership is not a quota attainment threshold. No hard-coded parameters or bands. Controller provides two draggable boundaries inside the three-color probability chart plus exact accessible numeric controls, separate attainment value bounds and live preview. Save/share and edit generator assets through canonical commands.

## 9. Financial evaluation and statistical reporting

For each world s and policy p:

```text
Revenue_s     = sum(unique enabled atomic incremental revenue outputs)
Quota_s       = sum(applicable unique atomic quota outputs)
Payout_p,s    = sum(unique payable components in policy p)
Exposure_p,s  = Payout_p,s − target_ratio × Revenue_s
OverallAtt_s  = Revenue_s / Quota_s, if quota > 0
Ratio_p,s     = Payout_p,s / Revenue_s, if revenue > 0
```

Revenue and quota depend on the commercial world, not a payout policy. A zero or negative revenue produces an undefined (null) ratio and must not exclude that world from monetary payout/exposure analysis. Report count and proportion of undefined ratios. Quick defaults assume nonnegative quota and attainment (clamping enabled). A deliberate signed-capable commercial model may permit signed attainment/revenue, with visible domain declaration and signed exposure; no negative quota or implicit negative compensation. Undefined-ratio and validation semantics remain unchanged. Zero applicable quota yields an undefined quota-based metric and requires an explicit downstream missing-value policy. Never silently divide by zero or coerce undefined ratios to zero.

Report by commercial scenario × policy:

- A deterministic all-100%-primitive-attainment reference with applicable fixed non-attainment inputs, target incentive budget, evaluated at-reference revenue and structural compensation ratio/exposure. It is an evaluated reference, not expected payout, and does not imply every derived metric equals 100%.
- Employee-weighted mean attainment (define employee/source mapping and scope) and quota-weighted aggregate attainment separately. For multiple sources per employee, derive employee-level metrics explicitly before employee weighting; do not label a source-weighted mean as employee-weighted.
- Primitive and evaluated attainment diagnostics, threshold counts, and conditional group counts when a provider supports group labels. Show Quota coverage = unique actual/unique applicable quota (quota-weighted); quota achievers = share of explicitly scoped employees with attainment≥1 (not share of sources when multiple sources per employee); compensation ratio = payout/unique actual if positive. Display population diagnostics separately from world-total distributions. Quick shows P10/P25/P50/P75/P90 of total revenue, coverage and where applicable aggregate payout, with total quota, assumption explanation and missing/known-only scope; advanced reporting retains all original tail and paired metrics. Calculate quantiles from world totals, not sums of employee quantiles.
- Revenue, payout, exposure and valid ratio mean, standard deviation, P5/P10/P25/P50/P75/P90/P95. State empirical percentile convention (recommended linear interpolation on sorted values, index (n−1)p).
- Ratio of expected payout to expected revenue (when expected revenue is positive), separately from the mean of defined per-world ratios.
- Probability of positive monetary exposure; probability of valid ratio exceeding target, with valid denominator count.
- Expected shortfall/CVaR95 of monetary exposure, defined as the mean of the worst 5% using fractional weight at the boundary (document any later convention change). Dollar risk is useful even when ratios are undefined.
- Per-team, per-component and published metric summaries; never count duplicate accounting flows.
- Paired world-by-world differences versus a baseline in revenue, payout, exposure and defined ratios. Ratio pairs require both defined. Report mean, quantiles and optionally Monte Carlo standard error of paired mean differences, with alignment/eligibility counts. Do not subtract independent marginal quantiles as if they were paired observations.
- Optional trace of selected high-risk world(s), with per-source stochastic inputs, register-level business outputs and per-component payout contributions.

For paired policies on the same snapshot, commercial revenue is identical for every simulation ID. Payout/exposure delta is determined by policy. Across different commercial scenarios, report both revenue and payout differences and the coupling assumptions; this does not quantify causal behavior changes.

Exact empirical percentiles and paired metrics generally require retaining the selected per-world values or a documented equivalent method. Batch size must not cause quantiles to be computed by averaging batch quantiles. Compute necessary statistics across all retained outcomes; streaming approximate summaries are a later explicit feature.

### 9.1 Jensen's inequality diagnostic

Do not implement Jensen's inequality as a payout rule. For compatible weights and one common payout curve, calculate weighted_mean(f(A_i)) − f(weighted_mean(A_i)). A convex curve can show a positive dispersion premium; capped, mixed-slope or discontinuous curves need not have that sign. The diagnostic scope and weighting must be visible. Different target-incentive weights and quota weights mean this is not automatically a direct comparison of individual versus pooled payouts. The policy program determines actual cost.

### 9.2 Sensitivity and robustness

MVP sensitivity is an explicit collection of commercial and policy scenarios with shared worlds or CRN where suitable. There is no optimizer initially. A matrix of policy × commercial scenario summarizing exposure, cost and probability of exceeding target supports robust choices. Show changed assumptions, financial deltas and whether the same world snapshot was reused. Changing a SIP alone must not be presented as changing employee behavior.

## 10. Public API and result contracts

The API should expose the three layers while offering a simple end-to-end convenience call. The following is illustrative rather than frozen TypeScript:

```typescript
const project = loadProject({ tables, programs, profiles, commercialScenarios, policies });
const commercial = compileCommercial(project, "baseline_performance");
const worlds = generateWorlds(commercial, {
  iterations: 50_000,
  seed: 42,
  batchSize: 4096,
  commonRandomNumbers: true
});
const policyA = compilePolicy(project, "standard_sip", commercial.publishedPorts);
const policyB = compilePolicy(project, "no_team_pool", commercial.publishedPorts);
const results = evaluatePolicies(worlds, [policyA, policyB], { targetRatio: 0.09 });
const comparison = compare(results, { baselinePolicyId: "standard_sip" });
const trace = traceWorld(project, {
  commercialScenarioId: "baseline_performance",
  policyId: "standard_sip",
  seed: 42,
  simulationId: 137
});
```

The snapshot handle may represent a complete in-memory matrix or a deterministic batch source. For batch sources, the runner should evaluate requested policies together per batch to avoid repeated commercial calculations; disclose reuse and regeneration behavior. The public API should not require consumers to manipulate register offsets.

Expose structured validation and execution errors (code, message, program ID, node/port, table/key/field, source/world context as relevant); compile warnings; resolved input manifest; entity and state binding directory; external slot descriptors; snapshot identity, world alignment and provider versions; deterministic outputs; summary results; optional raw per-world financial outputs, published metrics and trace data. Include status/progress and cancellation at externally safe batch boundaries for long runs. Preserve rounding policy and numeric tolerance in tests. The visual service exposes validateDraft/apply command (headless authoring), previewGenerator, previewNode, run, cancel, compare, traceWorld and portable export/import through a small versioned contract; names illustrative, not a second execution engine. Preview modes: one global world ID and actual selected output/trace; mean across evaluated worlds (not output at mean inputs); distribution/quantiles across a declared scope/sample. Label theoretical generator versus empirical commercial output and sample counts. Bound selected captures; do not retain all node × entity × world data. Defaults: generator preview 2,000 samples, Quick 10,000 worlds, Advanced 50,000 worlds, requested batch width 4096, managed buffer budget 256 MiB (not total process memory), CRN on, full compatible snapshot retention when estimated and actual budget permit. Configure all; disclose summary/bounded replay or rejection if budget insufficient. Record seed and identities. No latency claim before measurement.

## 11. Verifiable implementation sequence and stage gates

### 11.1 Working agreement

Implement only the current stage. Before writing code, agree on its contracts, expected outcomes and test fixture. After each stage, run the relevant checks; report actual commands, observed results, changed files, assumptions and limitations. Do not advance just because code compiles. Preserve earlier tests, keep backward compatibility with accepted fixtures or document a deliberate version migration, and justify additional dependencies.

Suggested commands: npm run typecheck, npm test, npm run build, and later npm run test:integration / npm run benchmark. Use synthetic IDs and data. Test deterministic cases with exact comparisons where appropriate and documented numerical tolerances otherwise. Test statistical behavior against theoretical distributions with fixed seed and statistically justified tolerances; do not require realized sample statistics to equal expected values exactly.

| Stage / dated set suffix | Deliverable | Mandatory verification gate |
| --- | --- | --- |
| 0 / 01 | Visual product first: SolidJS-first contracts, shell, Quick, workbench, generator and policy/results views | Actual browser interactions, graph-library comparison, measured initial/full frontend bundle and interaction baseline; fixture results visibly illustrative; no VM required |
| 1 / 04 | Interactive canonical authoring: commands, graph/table synchronization, fixed-value sparse lookup, mapping, assets and round-trip | Real shared project/draft edits, validation, undo/redo, stable IDs, exact two generated nodes, editable mapping/controls; numerical results not claimed |
| 2 / 07 | Core contracts and deterministic VM: target/bridge decision, register/constant ABI, typed operations, slots, compiler | Original §4/§11.2/§14.3 checks, build/typecheck/test; actual compiled WASM debug/optimized and Node/worker checks (native tests additionally only if Rust is later selected); widths one/multi-world equivalent |
| 3 / 0A | CSV/JSON, joinable tables and binding | Imported golden equals in-memory, explicit cardinality, sparse missing/zero, mapping, provenance and row-order invariance; no join in hot loop |
| 4 / 0D | Independent counterfactual policy VM, Quick policy and accounting | Original 9% baseline and -5.60 paired delta, zero revenue, snapshot ownership, correct amount/rate and missing compensation |
| 5 / 0G | Fixed/lognormal stochastic provider and indexed randomness | Fixed golden, analytical/lognormal checks, seed/row/batch invariance, independent sources only |
| 6 / 0J | Bounded runner, reporting incl P10/P90, replay, API and benchmark | Original independent statistics/paired alignment/reuse/cancellation gates, measured 50,000×40 benchmark. Usable core kernel |
| 7 / 0M | Mandatory provider graph, Gaussian clamp, Beta/Beta/Lognormal and router, generic group/lookup/MAX/sparse operations, Quick and flexible commercial model-building fixtures | Distribution-specific tests, actual headless table/graph equivalence, original regression plus synthetic configurable BD/PAM-like fixture; no hard-coded real business rules |
| 8 / 0P | Real worker integration and MVP release | Real Quick Play with/without commission; user-authored editable commercial graph; generator, policy and results/trace, round-trip, cancel/reuse, browser privacy/network inspection; actual kernel/benchmark evidence |
| 9 / 0S | Optional independent enhancements and long-term XLSX | Separate approved feature-specific tests; no MVP dependency |

**Visual milestone:** Sets 01/04 complete before numerical implementation. **Usable kernel:** Set 0J after original core gates. **MVP:** Set 0P after selected mandatory extensions. This order supersedes the kernel-first schedule without weakening any original numerical gate. Functional early authoring uses real project state and validated edits; fixture-backed numerical services are not passing numerical tests. Keep original benchmark workload (40 independent contributors + necessary entities, 50,000 worlds, two policies, actual elapsed/memory and environment). No speculative acceleration. Keep Stage 9 independent.

### 11.2 Golden deterministic fixture (monetary units)

Use this exact fixture across core Sets 07–0J and all later regressions. Map E1/E2/E3 to independent source IDs, publish atomic revenue/quota and team/regional attainment, then evaluate the individual and pooled policy obligations against those commercial worlds. All amounts use the same currency and period.

| Employee | Team | Quota | Target incentive | Test attainment |
| --- | --- | ---: | ---: | ---: |
| E1 | A | 100 | 6 | 0.50 |
| E2 | A | 200 | 12 | 1.20 |
| E3 | B | 100 | 6 | 1.00 |

Team A manager target incentive = 6, measured on Team A's quota-weighted attainment. Regional manager target incentive = 6, measured on all three sources' quota-weighted attainment. All five components use the illustrative standard curve in Section 6.4. The unique revenue scope is the three atomic source outputs mapped to E1/E2/E3; the payable scope is all five incentives. Target financial ratio = 0.09.

Expected results:

| Metric | All at 100% | Test attainment | Test attainment; Team A manager payout disabled |
| --- | ---: | ---: | ---: |
| Unique quota | 400 | 400 | 400 |
| Unique revenue | 400 | 390 | 390 |
| Team A revenue | 300 | 290 | 290 |
| Team A attainment | 1 | 290/300 | 290/300 |
| Overall attainment | 1 | 0.975 | 0.975 |
| Employee payouts (E1/E2/E3) | 6/12/6 | 2.25/15.60/6 | 2.25/15.60/6 |
| Team A payout | 6 | 5.60 | 0 |
| Regional payout | 6 | 5.70 | 5.70 |
| Total payout | 36 | 35.15 | 29.55 |
| Compensation ratio | 0.09 | 35.15/390 | 29.55/390 |
| Target exposure | 0 | 0.05 | -5.55 |

Compared with the test-attainment standard policy, the test-attainment policy with the Team A manager payout disabled must have payout change -5.60, revenue change 0 and target exposure change -5.60 per paired evaluation. Test tolerance, e.g., absolute error <= 1e-9 for these small amounts. Add a separate zero-revenue fixture to verify null ratios and amount-based risk reporting.

### 11.3 Statistical and architectural golden checks

- Fixed inputs: a commercial model with fixed primitive attainment and no other varying source inputs produces identical business outcomes for every world. All policies evaluated against those worlds reproduce the deterministic reference exactly within the declared numerical tolerance.
- Lognormal parameter conversion: choose m = 1.10 and s = 0.20. Verify sigma² = ln(1 + (0.20/1.10)²), mu = ln(1.10) − sigma²/2; independently rederive m and variance from lognormal closed-form expressions. Test median, theoretical threshold probability and quantile transformation against known values (e.g., standard normal median at u = 0.5 is 0).
- Lognormal degeneracy: m = 0.95, s = 0 yields exactly 0.95 for every world. Nonpositive mean, negative SD, nonfinite input and unrepresentable parameters fail. A fixed zero fixture is valid where the source domain permits it; a lognormal does not generate a zero-mass component.
- Seeded lognormal sample: for moderate configured m and s and a fixed sample size, compare empirical mean, variance, threshold proportions and selected quantiles with theoretical values using documented statistical tolerances. For threshold proportions, binomial standard-error bounds are useful under independence. Avoid brittle exact-frequency assertions or treating heavy-tail sample variance as a precise estimate.
- Two policy programs with different target incentives/curves read identical commercial snapshot vectors. Validate that no commercial provider calls occur on cached world reuse and that a policy cannot overwrite shared buffers. Test a disabled policy component, policy-specific KPI reweighting, and a policy import referencing an unpublished port.
- Same seed plus unchanged source profile yields identical primitive vectors despite graph/table/scenario order changes, unrelated source insertion and different batch partitions. Source IDs and simulation IDs, not register position, govern draws. Different seeds alter nondegenerate draws.
- Test replay: for a selected world ID, a width-one trace matches its prior batch outcomes, including each retained published port and payout component.
- Test cancellation or partial failure explicitly; incomplete runs must not be reported as complete snapshots or risk summaries. Verify results from distinct commercial scenarios are paired only when alignment and shared stream configuration justify it.
- For 100 sorted exposures 0, 1, ..., 99, empirical CVaR95 = 97 (worst five 95–99). Include fractional-boundary tail-size case and separate exact percentile fixture.
- Zero-revenue cases retain payout and monetary exposure but produce null ratios, excluded from ratio statistics with denominator counts.
- Check the ratio-of-expectations and mean-of-ratios on a fixture where they differ; ensure paired delta quantiles are computed from world-level differences.
- Test memory estimates, complete-snapshot versus batched/regenerated evaluation, and equality of full versus summary/trace results. Avoid claiming optimized performance without a benchmark.

### 11.4 Optional-provider checks (only when included; Set 0S)

- Three-group mixture p = 0.8, q = 0.5 with bands in Section 8.1 gives theoretical 80/10/10 group shares and mean 0.9775. Assert branch cases p = 1, p = 0/q = 1, p = 0/q = 0 and exact boundary comparisons using injected uniforms.
- p = 0.4, q = 0.9 yields 40/54/6 normal/top/bottom. Verify formulas and seeded samples.
- For equal weights, attainment 0.70 and 1.30, payout f(x)=x up to 1 and f(x)=1+1.5×(x−1) above, individual mean payout factor is 1.075, pooled factor is 1 and dispersion premium is 0.075.
- Hierarchical correlation must preserve marginal distribution behavior and demonstrate appropriate latent dependence. Check zero-correlation implementation behavior and grouped stress scenarios.
- Shrinkage with n = 0 returns the prior; with increasing n and fixed observed proportions, smoothed estimate approaches observed proportions; categorical probabilities remain normalized.
- If implementing factor-matrix shortcuts, compare payout matrices to policy VM results on fixed metrics/factors and varied target budgets. Verify that any changed curve/metric/eligibility invalidates the affected factor calculation.

### 11.5 New product acceptance fixtures (independent of the original regression)

**A — Visual and authoring:** exercise actual browser navigation, import/mapping, real graph edits, typed ports/validation, undo/redo, node/column lineage, accessible drag/numeric router and distribution setup, stale revision and portable draft round-trip. Numerical demo is labeled as illustrative, not a real calculation. Do not accept an invalid draft or erase unsupported advanced nodes.

**B — Quick:** CSV roster `001,002,003`, quotas 100,200,100; target amounts 6,12,6 or explicitly confirmed rates 6%,6%,6% on quota. Fixed draws .5,1.2,1.0 → actual 50/240/100, total quota 400/revenue 390/coverage .975, linear payouts 3/14.4/6 total 23.4. All-100% payout 24. Commission missing everywhere → commercial-only. Partial → default commercial-only; known-only scope explicit, zero distinct from missing. Test ambiguous/header/percent/currency/mixed input, mapping override/provenance, malformed rows, zero quota, no payout/negative factor ambiguity. Nondegenerate Gaussian default P(A≥1)=.5 and clamp mass Φ(-5) about 2.8665e-7; show theoretical vs empirical; clamp on/off shares base draws, including injected negative/zero/positive draws, signed compatibility errors and degenerate variance. Totals/quantiles come from complete world totals; tests for P10/P90 as additions, exact tail and null denominators unchanged.

**C — Fixed-value column:** on any keyed table with IDs 001/002/003 add values 12/0/absent; exactly two logical nodes and two stored sparse records, joined 12/0/undefined; edit 001 to 15 and reorder rows, same node IDs and correct lineage; duplicate/missing key policy, explicit zero and portable JSON round-trip. Demonstrate another non-roster grain and supported graph-to-table edit; no string joins in numeric hot loops.

**D — Generator:** editable router, 15/75/10 with two boundaries .15/.90 in chart, accessible fields, branch bounds and shape changes both in setup and later. Inject exact boundary values and zero-share cases; use independently derived moments/probabilities §8.5, finite checks/tolerances and seeded appropriate empirical tests. Show source override precedence and stable stream addressing; preserve fixed/lognormal regressions. Changing used asset invalidates relevant worlds, unused asset or layout does not; provider versions and seeds recorded.

**E — Generic commercial modeling walkthrough (synthetic BD/PAM-like example only):** author the following as a model through table commands and separately through an explicit typed graph, compare per-world outputs, lineage and errors. No role-specific rule engine or fixed organizational assumptions. This is an independent acceptance oracle, not the user's chosen business rules. The product must let the user define and revise actual grain, allocations, MAX operands, quotas, publish ports and next steps themselves.

1. Synthetic sources BD N/S quotas 100/200, fixed ratios .80/1.10 → atomic amounts 80/220, explicitly publish source amounts AND ratios. Sum by chosen source subregion N/S.
2. Synthetic weighted relationship N→A .50, N→B .50, S→B .25, S→C .75 → allocated target amounts 40/95/165, total 300. Test keys, weight/conservation or explicit overlapping credit and grain; configurable generated graph.
3. Enter fixed estimated amounts 50/90/170 via the general sparse table+JOIN operation on target portfolio grain; MAX these versus allocation → 50/95/170. Explicit comparable amount units. The user could choose a different source, grain or operator; this example does not require actual estimates to be fixed.
4. Choose destination memberships N=A+B and S=C; synthetic quotas 50/100/150 → credited N=145, S=170; publish ratios 145/150 and 170/150 plus amounts. Unique atomic revenue/quota 300/300; credits 315 are not additional revenue.
5. User-authored continuation: demonstrate an explicit independent test policy importing both scoped published ports, or another compatible authored step, with test-only assumptions disclosed. For reproducible arithmetic choose e.g. sum of two PAM target incentives of 6 each times synthetic PAM ratios (5.8+6.8=12.6), then disable one → 6.8 and unchanged atomic revenue; no requirement that this is how any real PAM, SE or Lead is compensated. Allow edits to relationships, quota grain, estimates and final calculations; test missing/invalid scope, duplicate keys, reordering, two distinct worlds, alternate batch widths, real export/re-import and policy reuse. No pending real organization-specific business rule blocks generic MVP acceptance. The exercise is successful when a user can build, inspect, change and verify such a sequence using generic tools without new code for each rule.

**F — Lifecycle:** valid/invalid draft, static scope, cycles, unsupported advanced nodes, view-only edits (no regeneration), used vs unused asset, policy-only edit (no provider/VM rerun when full compatible snapshot retained), commercial edit invalidation, report-only target, stale job/revision/cancel, bounded capture/replay, worker/browser local-first and no roster/config/results network transmission. Include actual measurable benchmark as specified; do not equate mocked output or visual evidence with numerical correctness.

## 12. Web application (visual-first, integrated after kernel milestone)

A free client-side application with no account or computation backend initially. A static host serves assets; numerical work runs locally, preferably in a web worker. Compensation data is sensitive: no server uploads or third-party telemetry capable of sending roster values, configuration or results. Persistence is optional, with clear export and deletion controls. Verify privacy claims through network inspection; this is not a formal security audit.

Start with Quick import → map and show assumptions → Play → interpretable results. This entry point requires only ID/quota and optional name/commission, not technical model input. Default generator Gaussian configured as §8.4. A real generated canonical commercial graph and optional independent policy graph are visible when users choose deeper modes. Quick shows total quota, attainment population histogram and probability explanation, world-level total revenue, quota coverage and aggregate payout (when complete) with P10/P25/P50/P75/P90; also quota achievers and explicit compensation coverage/ratio when applicable. Show default curve and mapping for changes without reimport. No synthetic example presented as real data or actual results before execution adapter integration.

Progressive workbench:

1. **Quick** — beginner view, hide project hierarchy/inspector initially; show input mapping, clear Play/progress and results, open individual sections as needed. No account or network requirement.
2. **Table** — familiar editable input/table projection of selected model step, typed column actions including two-node fixed-value lookup; select single-world, mean of evaluated worlds, or distribution preview; state clearly what is source input versus computed or theoretical preview. Temporary filter/sort does not change model. Show error location and lineage; Open in Graph for unsupported edits.
3. **Graph** — left project hierarchy (tables, reusable generators, commercial programs, policies, results/snapshots), central breadcrumb/path, node canvas with typed connectors, table pane and results/debug/messages pane; right inspector. Collapsible panes and graph-first expert workflow. Selecting/connecting/moving/validating nodes changes canonical draft only through shared commands. Keep source/reporting/graph modes always interoperable. Typed graph assets editable for both stochastic and programs; not a tiny read-only graph.
4. **Generator studio** — saved profiles/assets, editable Gaussian and clamp, configurable Beta/Beta/Lognormal branches and draggable two boundaries directly in three-color router chart, exact accessible numeric alternatives, separate attainment bands, individual/source overrides, lineage and immediate labeled theoretical or bounded empirical previews. No commercial execution for theoretical preview.
5. **Scenarios, policies and results** — explicit scenario/policy separation, KPI weights, target budgets, curves, eligibility, all-reference, paired matrix, exposure/CVaR, ratio conventions, per-team/component distributions and trace; display reuse/regeneration and changed assumptions. Export portable project/options/seed/results and re-import; user owns their data, optional persistence only with controls/delete. No imposition of particular role rules.

Use a responsive desktop-first workbench and meaningful accessible controls. Existing design HTML/images are references, not binding pixel copies or permissions to add unapproved providers. Build visual prototype as real UI using canonical draft operations and separate fixture adapter (§2.4), then integrate through worker at Set 0P and run real privacy/reproducibility/release tests. No third-party runtime telemetry/CDN dependencies or roster/results upload. User approval is required before deployment.

### 12.1 Lightweight frontend architecture and acceptance budgets

Prefer SolidJS with strict TypeScript and Vite, native CSS/Grid/Flexbox, Solid signals/stores as presentation projections, native Web Workers and browser primitives; no Redux, duplicate stores, heavyweight component kit, CSS runtime, spreadsheet clone, additional framework or SSR/backend unless separately justified. The canonical Project and commands stay headless; Solid state projects committed revisions and view metadata. Keep fine-grained keyed updates: changing one cell does not rebuild the full table or graph; moving a node modifies layout only. Coalesce pointer moves/worker progress/render notifications, retain stable IDs, compute statistics in the worker and render summarized data. Lazy-load Graph/advanced panels and heavy chart/data modules when actually needed; Quick entry must not fetch the graph editor by default.

| Capability | Preferred candidate or approach |
| --- | --- |
| UI and build | SolidJS + Vite + strict TypeScript, exact compatible versions at Set 01 |
| Editable table | Native HTML/CSS + headless TanStack Table Core / compatible Solid adapter if needed; separate grid model prohibited |
| Long tables | TanStack Solid Virtual if measurements justify virtualization; keyboard/focus and editing remain correct |
| Graph | Solid Flow first candidate if materially better Solid integration and maintainability; Drawflow may win only with consistently easier implementation/maintenance on the same interaction fixture |
| Charts | uPlot candidate for histograms/distributions/results; small accessible SolidJS probability router using native CSS/SVG/pointer events if appropriate, with keyboard/numeric controls |
| CSV | Papa Parse preferred for eventual actual local parsing; preserve raw values/leading zeros and mapping semantics |
| Worker | Native Web Worker; no calculation or simulation loop in UI components |

Compare graph candidates in a bounded Set 01 compatibility proof: same small typed-node/edge fixture, external canonical IDs, controlled state, create/connect/delete/reject invalid edges, drag/pan/zoom, selection, undo/redo through commands, custom port/node rendering, keyboard/accessibility and disposal. Record implementation effort, required adapters/workarounds, lifecycle/version compatibility, licenses, maintenance risks, direct/transitive runtime dependency counts and measured production bundle/interaction costs. Solid Flow's dependency count may exceed the general two-direct-dependency guideline; inspect it and its core dependency tree rather than reject it categorically. If both meet the constraints and Solid Flow integrates well with comparable or better maintainability, prefer it; if Drawflow is consistently easier, select Drawflow. If a candidate demonstrably fails functional, compatibility, or agreed performance constraints, document that blocker rather than adopting it by default. An approved graph-specific exception does not waive review for other libraries. If neither fits, evaluate a suitably licensed reduction and only then a scratch implementation. Do not install both in production.

Engineering targets (not measured results; confirm practical measurement protocol and document any needed exception for approval):
- Cold Quick workspace: ≤100 KiB gzip JavaScript needed to make Quick interactive, including shared/vendor/runtime chunks and any needed deferred chunks, not merely the entry module. Exclude test/dev assets, sourcemaps and WASM; report CSS/fonts/assets separately. Before real execution measure fixture-backed Quick; repeat with real integration and report startup/execution module costs separately.
- Complete MVP frontend: ≤250 KiB gzip JavaScript across distinct reachable production JS chunks (UI, advanced features and JS worker/host glue; count each once; exclude WASM binary and dev/test assets). Report main UI, graph, worker/host and WASM raw/gzip sizes separately plus CSS/assets and total transfer. Use a consistent production build and gzip setting; no double counting shared chunks or hiding startup dependencies.
- Target smooth 60 FPS graph dragging and probability-router manipulation on a defined representative 60 Hz device/browser; record frame time/FPS distribution, graph/table size and workload, warmup/repetitions and memory where observable. Use normal 40-source and larger synthetic fixtures agreed in Set 01 (e.g., 1,000 table rows and 100 nodes/150 edges as a stress probe), not a performance assertion. Verify cell edits update affected projections, keyboard/focus work and simulation stays off main thread. Report regressions and practical bottlenecks; adjust a library or seek explicit approval on unmet targets rather than silently weakening usability or numerical features.
- General library guideline ≤2 direct runtime dependencies, including consideration of transitive/peer dependencies, license and operational size; graph-specific exception is conditional above. Reuse where appropriate, no custom fork merely to save small bytes if integration/maintenance is worse.

Establish actual visual bundle/interaction baseline in Set 01; preserve and check it during Set 04, then measure real application and worker at Set 0P alongside original numerical benchmark and privacy gates. No invented performance numbers or empirical claims before measurement.

## 13. Developer handoff prompt

Use this specification and `docs/impl/COMMON-PROMPT-261226.md` as the candidate source of truth after acceptance; apply exactly one numbered prompt from the revised dated sets. Present the current increment's preflight, wait for approval where required, implement only its scope and report actual tests and handoff. First deliver the visual Quick/workbench and canonical authoring milestones with labeled synthetic-result adapter, then implement a single numerical VM using portable WASM ABI with AssemblyScript-first target-selection spike/approval at Set 07. Preserve all original numerical invariants, goldens, privacy, performance gates and mandatory new provider/authoring features. No real BD/PAM or other organization-specific rule is a prerequisite: provide generic typed operations and example test models for user-defined rules. No XLSX in MVP, no speculative GPU/SIMD/optimizer, other optional distributions/correlation/advanced estimation before their selected Set 0S features. No blanket rewrite, duplicate numerical engine or misleading results from mocks.

## 14. Approved changes and remaining implementation gates

### 14.1 Accepted architecture and migration decisions

- D1/D2: Gaussian center 100%, SD 20 pp, zero clamp on by default, user toggle; raw signed compatibility explicit.
- D3/D4: editable amount/rate recommendation; rate×quota and disclosed linear Quick template, explicit partial payout handling; distinguish coverage/achievers/compensation ratio.
- D5/D6: editable starter 15/75/10 Beta/Beta/shifted Lognormal and single addressed uniform router, fieldwise override precedence, no implicit correlation/coupling to legacy provider.
- D7: exactly two nodes for fixed-value column; missing undefined by default, explicit configurable behaviors; conserved/overlapping credit distinct.
- **D8 (user correction):** do not fix real role-specific business rules. The point of AttainMesh is to let the user define these. Preserve a synthetic configurable model with independent outputs as an oracle; MVP requires generic model-building capability, not approval of actual BD/PAM commercial rules or final stage. Do not require the user to define real quota/dependency rules before implementation or bake them into editor/kernel.
- D9: preview 2,000, Quick 10,000, Advanced 50,000, batch 4096, managed buffers 256 MiB, CRN on, retain compatible full snapshot when possible. All adjustable, no performance claims.
- **D10 (latest user correction):** WASM-compatible defaults, almost all numerical data 64-bit f64/i64; little-endian, 8-byte aligned explicit layout, checked arithmetic, stable entity order, scoped scratch/validity, indexed copies/ownership; u32 structural directory and explicit compact metadata retained by design. Start with a TypeScript-like compiler to WASM (AssemblyScript first), subject to the Set 07 bridge/toolchain spike; Rust→WASM is not a prerequisite and should only be reconsidered for documented limitations or measured benefit. Strict TypeScript host/authoring. No implicit language layout assumption, unnecessary 32-bit numeric conversion or two production interpreters.
- Visual-first order and lean-library policy confirmed, with SolidJS-first/browser-native/headless UI, conditional preference for Solid Flow over Drawflow and measurable frontend budgets (§12). XLSX long-term only. Historical fixture and all unaffected verification gates retained.

### 14.2 Implementation choices to confirm at relevant increments (not reopening approved product decisions)

At Set 01 confirm exact compatible SolidJS/Vite and library/tooling versions/licenses/dependency trees, actual graph comparison, baseline device/browser, bundle/interaction measurement protocol and fixture/service adapter. At Set 07 confirm one numerical implementation target, beginning with AssemblyScript→WASM, plus checked buffer/bridge ownership/serialization, opcode object/enum representation and relevant test commands, respecting §4.10 and approved ABI. At Set 0G choose versioned PRNG/stream algorithm, key encoding and reproducibility behavior. At Set 0J choose documented empirical SD convention and memory instrumentation. At Set 0M approve exact optional finite-upper-bound treatment and validated sampling algorithm/ranges before implementing; keep approved editable starter semantics. Reject hidden assumptions. Organization-specific business models are user-authored through features, not pending implementation decisions. Any change to a confirmed requirement needs an explicit recorded decision.

### 14.3 Additional mandatory VM verification gates

Before advancing past Set 07 (Stage 2), verify the 18-bank count and exact byte offsets for several N/S combinations, including S=1 and an incomplete final batch; constants binary round-trip (all four codes, empty arrays, negative and large Int64 values, exact length and alignment), rejection of malformed directory/offset/type/size, immutable constants/SRC, masked writes preserving unselected values, masked reductions using different contributor/destination scopes, legitimate zero versus uninitialized rows, empty scopes, selected invalid operands and integer overflow. Verify scratch isolation at node boundaries and explicitly ordered overlapping R0 writes; reject uninitialized reads and unordered write conflicts. Test the worked entity-state example and original golden financial fixture with at least two distinct worlds.

Before advancing past Set 0D (Stage 4), verify external slot load/store copy semantics, shape/type/range/access checks, read-before-store rejection, no policy mutation of commercial snapshots, no cross-policy storage leakage, consistent global world indexing across batches, and same-world results from full snapshots versus replay. Validate distinct accounting masks for atomic revenue and payable obligations, including an aggregate row that would otherwise double count. Set 0G (Stage 5) tests must show only independent sources populate R1, dependent rows receive commercial outputs, and changing batch size or unrelated entity ordering does not change indexed random draws.

This is a candidate specification revision only. No VM or application code has been implemented or benchmarked.
