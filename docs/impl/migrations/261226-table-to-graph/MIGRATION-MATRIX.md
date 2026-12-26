# AttainMesh — proposed migration matrix: table-to-graph

**Date:** 2026-12-26 · **Status:** proposal, not approved specification or implementation  
**Baseline:** `docs/initial_specs/attainmesh-spec-v0.3.md`, `docs/impl/COMMON-PROMPT.md`, all 37 increments in `docs/impl/261220_*`, and the current UI concepts.  
**Change driver:** “The table-to-graph concept may be AttainMesh's biggest product differentiator. It provides a familiar entry point for spreadsheet users without compromising the flexibility of a programmable simulation engine.”

## 1. Recommendation

Do not redesign the engine to resemble a spreadsheet. Make a spreadsheet-like workflow an *authoring language* for the existing typed model. The user can stay in tables, progressively learn to construct graph steps, or edit the graph directly. These are three ways to use one product, not three engines or model formats.

The current checkout contains the v0.3 specification, implementation prompts, UI design concept, sample workbook and a minimal `package.json`. There is no kernel/application implementation or stage STATUS evidence in this checkout. The migration is therefore primarily a versioned **specification and prompt-plan migration**. Do not claim code or gates already exist. If a later checkout contains code, inventory it and preserve accepted behavior before applying changes.

### 1.1 What is agreed, and what is proposed

- User direction: beginner can import `id, name (optional), quota, commission (optional)` and Play; the app explains what the population does, the meaning of 50%, and payout/coverage percentiles where commission is available. Keep the graph essential for the MVP, but expose it progressively for intermediate/expert users.
- User direction: generator editor with Gaussian and hierarchical under/core/over generation (two Beta distributions and one Lognormal), probability handles *inside* the three-color router chart, source/employee overrides; commercial BD → subregion aggregation → sparse reallocation → MAX → PAM subregion aggregation → final stage, explicitly publishing BD attainment as well as PAM attainment.
- Earlier design proposals to carry forward for review: Gaussian center 100% and SD 20 percentage points; initial router shares 15/75/10%; single-world, realized expected-value and distribution previews; live table projection of node results; project hierarchy and inspector, initially hidden in novice mode.
- The numerical choices (negative Gaussian support policy, precise branch boundaries and Beta/Lognormal parameterization, compensation mapping, MAX grain, credit/accounting and final PAM stage) remain approval items. Defaults are illustrative, not empirical market benchmarks.

## 2. Target architecture and model ownership

```mermaid
flowchart TD
  Q[Quick simulation: import and Play] --> A[Shared authoring commands]
  T[Table editor: transform columns or rows] --> A
  G[Graph editor: typed ports and inspector] --> A
  A --> P[Versioned project: source tables + typed graphs + profiles + policies]
  P --> B[Validate / resolve / bind / compile]
  B --> S[Stochastic provider plan]
  B --> C[Commercial instructions]
  S --> V[Commercial VM: fixed ABI]
  C --> V
  V --> W[Immutable published commercial worlds]
  B --> K[Policy instructions]
  W --> E[Policy VM: same interpreter]
  K --> E
  E --> R[Results / trace / table projections]
  V --> R
  R -. inspect selected node or world .-> T
  R -. inspect .-> G
```

**One canonical model.** Source tables own input records; typed graphs own executable transformations; generator assets own stochastic configurations; policy programs own compensation rules. The table editor displays the selected input or materialized node output, and edits the model via validated graph commands. A graph is never inferred from arbitrary displayed output cells. No second persisted executable list of table operations; no independent table interpreter; no automatic reconstruction of arbitrary graphs from flattened rows.

- Source edit → change input data through its stable row key (not a graph node).
- Transformation → create/update a typed node or a bounded composite of primitives, with stable node/port IDs and lineage. Both table and canvas show the same graph immediately.
- Temporary filter, sort, column hide, selected world, chart view and node layout → view metadata only. Explicit “Use as model step” turns a preview filter into a real scoped selection.
- Advanced graph node not fully expressible in the guided table editor → retain the node unchanged, provide typed read-only output/inspector and Open in graph. Never discard or approximate semantics on mode switches.
- Edits are transactional, validate before save/run, retain last valid revision and previous results as stale, support undo/redo without creating different identities for unchanged semantics. An invalid draft may be displayed but never silently executed. Generated graphs use deterministic IDs derived from persistent step/asset IDs, not display text or row positions.
- Graph and table edits generate the same canonical commands and compiler/manifests. Tests compare authored models, values, lineage, replay and semantic identity; labels/layout must not change draws or cause world regeneration.

**No changes to the numerical invariants:** three computational layers; one deterministic VM for both commercial and policy; 18 world-major registers (R0–R3, V0–V1, I0–I7, F0–F3), `S(48N+96)` bytes, immutable SRC/constant encoding, independent source R1 draws only, scoped R0 writes, explicit indexed LOAD/STORE, immutable published worlds, no policy feedback, unique atomic revenue and payable components, stable addressed randomness/CRN. Stochastic graph compilation produces a provider plan behind the provider interface; it is not a second commercial VM. Joins, graph traversal, string lookups and authoring operations remain outside numeric hot loops.

### 2.1 Table actions and their lowering boundary

Names in uppercase below are *authoring operations*, not required VM opcodes. Reuse existing operators, bindings and masks wherever possible.

| Table action (business language) | Canonical semantics | Lowering / execution | User-visible safeguard |
|---|---|---|---|
| Edit roster or add an input column | Input table edit | Keyed data resolver; no new node | Explicit column type, units, missing vs zero |
| Filter preview | Presentation only | None | Label “preview only”; no results invalidation |
| Select BD / choose employees | SELECT, static role/key scope | Resolve contributor/destination masks | Show matching row count; dynamic world predicates require explicit typed rules |
| Add lookup column | JOIN on declared keys | Static join/manifest; no per-world string join | Reject ambiguous cardinality and show unmapped keys |
| Calculate column: quota × attainment, difference, ratio | Typed EXPRESSION with supported operators | Existing multiply, difference, divide, etc. | Explicit units and zero policy; no arbitrary JS, Excel formula interpreter or eval |
| Group by subregion and sum | GROUP_SUM | Deterministic indexed masks/reductions; group IDs/target rows | Stable group key, scope, measure and units; no double counting |
| Allocate a measure by weighted relationships | SPARSE_ALLOCATE | Compiled numeric indexes + weights; deterministic reference lowering, preferably existing multiply/sum or bounded typed kernel op | Validate keys, orientation, weights, conservation or explicit overlapping credit semantics |
| Choose larger value / conditional value | MAX / restricted IF | Existing max; IF only if existing comparison/masked writes suffice, otherwise separately approve typed primitive | Identical grain/units; explicit missing and condition semantics |
| Share this column for later compensation | PUBLISH with a named metric and scope | Explicit STORE / published port manifest | Stable logical port ID; policy can import only compatible published data |
| Add commission or payout curve | PAYOUT_CURVE / incentive in policy | Existing policy DAG and shared VM | Policy-only edit reuses compatible retained commercial worlds |

Calculated columns are guided typed operations with explicit inputs; do not implement unrestricted spreadsheet formulas for MVP. Authoring commands may generate several nodes. A step-to-node mapping and provenance preserve comprehension without pretending visual position implies execution order. Static table joins differ from world-dependent numeric relationships; never move static joins into VM.

### 2.2 Workspace and preview semantics

Three progressive experiences:

1. **Quick simulation:** import/minimal field mapping → show assumptions → Play → interpretable results. No requirement to see/register/author nodes. The template builds a real canonical commercial graph and, if requested, policy graph.
2. **Table editor:** guided business operations on typed columns and scoped rows. Selecting a generated step reveals its output and lineage.
3. **Graph editor:** project tree, reusable data/generator/commercial/policy assets, typed connectors, node canvas and inspector. Middle/expert users can operate both table and graph. The central workspace has path/breadcrumb, graph pane, table pane, and results/debug/messages pane (panes may be collapsed); project tree/inspector hidden by default for novices. Opening a pane or switching mode never forks the model.

Preview distinguishes (1) one selected global world ID with actual node values, (2) mean of evaluated per-world outputs over a declared sample, not the result of evaluating at mean inputs, and (3) a selected metric's distribution/quantiles over declared worlds and scope. Theoretical generator diagnostics are separate from empirical model results. Show counts, scope, seed/sample size and stale/approximate status. Preview intermediate ports via opt-in trace or bounded selected-output capture in worker; do not retain every node × employee × world by default or mutate an accepted snapshot.

## 3. Prompt-level migration matrix (all 37 existing increments)

Legend: **K** keep normative requirements/gate; **E** extend with additional contract or test; **S** split/restructure authoring work; **P** promote selected optional capability into required product milestone; **D** defer, retain feature prompt and test if selected. K does not mean literal copying without updating contradictory cross-references. Existing stage IDs below are the suffixes under `docs/impl/261220_*/`; names are exact increment numbers within each folder.

| Old increment | Disposition | Migration change and acceptance evidence | Proposed stage |
|---|---|---|---|
| 01/01 contracts and decisions | E | Add one canonical graph per executable program, authoring command/projection/lineage ownership, reusable stochastic graph asset and versioning, Quick template contract and explicit pending defaults; preserve all §14.2 decisions. | 0 |
| 01/02 scaffold and test harness | K | Preserve strict TS and portable kernel; test headless authoring boundary separately, no UI or new dependency until needed. | 0 |
| 01/03 schema, fixtures and gate | E | Keep exact v0.3 golden; declare project version migration and add minimal roster and BD/PAM fixture contracts, without claiming new execution exists. Add opaque step/node/asset IDs and source/policy scopes. | 0 |
| 04/01 register memory and constants | K | No ABI/type code/layout/validity changes because of editor. | 1 |
| 04/02 typed instructions and masks | K | Existing safe operands, comparisons, masked writes/reductions. Introduce extra typed IF/allocation primitive only later if existing operations insufficient and approved. | 1 |
| 04/03 indexed external storage | K | Preserve copy/ownership/world invariants; selected preview must not allocate extra registers or expose aliases. | 1 |
| 04/04 DAG compiler and lowering | E | Explicit typed authoring op → node(s) → instruction mapping, grain/ports and lineage. Keep stable execution/topological order and all hazard tests; grouped/sparse extensions are incremental. | 1 |
| 04/05 commercial golden gate | K | Exact existing R0 and financial golden preserved; distinguish BD/PAM fixture as additional test later. | 1 |
| 07/01 portable project import | E | Add convenience roster mapping (`id`, optional `name`, `quota`, optional `commission`), explicit common units and commission semantics; canonical JSON migration preserving IDs and unsupported metadata; leading zeros. CSV/JSON first; direct XLSX import separate approval. | 2 |
| 07/02 join and override resolution | E | Bind reusable generator profiles and employee/source probability overrides; add authoring JOIN/SELECT mapping (compile-time), derived row-grain provenance; preserve fieldwise precedence/conflict and no joins in loop. | 2 |
| 07/03 bindings and imported golden gate | E | Manifest ties authoring steps/columns/keys to typed ports, entity masks and slot IDs, provenance through joins. Preserve imported golden and stable row-order invariance. | 2 |
| 0A/01 immutable snapshots and imports | E | Explicit BD/PAM published amount and ratio contracts; support multiple named business metrics, preview remains separate from policy snapshot. Keep all snapshot isolation tests. | 3 |
| 0A/02 payout curves and policy compiler | E | Add explicit quick-start linear target-incentive template, not a simulated percentage commission guess. Existing standard curve and policy compiler remain authoritative; missing commission stays absent. | 3 |
| 0A/03 accounting and reference | E | Distinguish atomic BD revenue vs reallocated/credited PAM metrics; specify coverage actual/quota, unique payout scope, commission completeness, at-reference result. Existing 9% golden unchanged. | 3 |
| 0A/04 policy paired golden gate | K | Same snapshot, zero provider/commercial calls, original exact -5.60 delta. Later acceptance repeats on generated graphs. | 3 |
| 0D/01 providers and indexed randomness | E | Preserve existing registry and stream versions; plan typed stochastic graph asset/provider plan identity, stable per-node stream addresses. No graph traversal per draw. | 4 |
| 0D/02 lognormal and diagnostics | K | Original required lognormal and mathematical tests; Gaussian product default is separate explicit profile, not replacement or reinterpretation of lognormal. | 4 |
| 0D/03 source binding reproducibility | E | Bind resolved generator asset/profile/source IDs with provenance, preserve no dependent draws and prior CRN tests; richer graph providers are separately gated. | 4 |
| 0G/01 bounded runner and snapshots | E | Bounded, cancelable selected-port/world preview; do not capture entire graph outputs unconditionally. | 5 |
| 0G/02 snapshot identity and reuse | E | Include semantic table/graph/profile/operator changes, exclude UI mode/layout/preview filters; preserve policy-only and target-only invalidation. | 5 |
| 0G/03 financial statistics | E | Add P10 and P90 alongside existing P5/P25/P50/P75/P95 and CVaR. Provide clearly scoped population distribution, quota/coverage/revenue/payout distributions and count of missing/undefined values. | 5 |
| 0G/04 paired comparison and scenario matrix | K | Preserve paired deltas/alignment; new provider family not automatically compatible CRN. | 5 |
| 0G/05 API replay, audit and export | E | Expose selected node preview, authoring lineage and versioned canonical model exchange (source + graph + generator + policy + optional view metadata). Commands/projection adapter can be completed in product extensions. | 5 |
| 0G/06 benchmark and kernel gate | K | Original 50,000 × 40 measured baseline and all mandatory gates; add new benchmark after product operators, not unsupported performance promises. | 5 |
| 0J/01 three-group mixture | P | Required composable router for product; preserve existing conditional p/q semantics and 80/10/10 uniform example as regression if shipped. Add separately versioned single-uniform 3-way router with direct unconditional shares and Beta/Beta/Lognormal branches. Do not change legacy stream mapping. | 6A |
| 0J/02 hierarchical correlation | D | Business hierarchy, mixture routing and subregion rollups do not imply correlated draws. Preserve optional factor model. | 8 |
| 0J/03 alternative providers | P/S | Promote Gaussian, scaled Beta and shifted Lognormal branch support (plus Uniform routing); split distribution contracts/tests. Fitted and other providers remain optional. | 6A / 8 |
| 0J/04 statistical shrinkage | D | Retain optional estimation gate, no automatic calibration. | 8 |
| 0J/05 richer payout policies | D | Existing piecewise continuous curves suffice for quick flow. New cliffs/threshold payout need separate business approval; do not confuse with router boundaries or commercial MAX. | 8 |
| 0J/06 factor-matrix acceleration | D | Retain policy factor-budget optimization only as optional performance work. **Not** the commercial sparse reallocation operator; add that separately. | 8 |
| 0J/07 grouped aggregation optimization | D | Required functional GROUP_SUM lowers to existing indexed-mask reductions first; optional optimized grouped operator still benchmark-driven. | 8 |
| 0J/08 Jensen and sensitivity | D | Preserve optional independent diagnostics; scenario/policy matrix remains core. | 8 |
| 0M/01 web shell and worker | E | Progressive novice→table→graph shell; cancellable previews and runs, stable project selection, worker protocol and no-upload checks. | 7 |
| 0M/02 model import and editor | S | Separate Quick import+Play, guided table action editor, typed graph editor and bidirectional synchronization tests; all use shared canonical authoring API. | 7 |
| 0M/03 scenarios and policy controls | S | Split generator studio (including router chart, branches, overrides, saved assets), independent policy editor, and reuse-aware scenario selection. | 7 |
| 0M/04 results trace and export | E | Add staged beginner dashboard and multi-mode step previews; retain advanced financial comparisons, tail risk, world trace and canonical round trip. | 7 |
| 0M/05 end-to-end privacy/release gate | E | Run both first-product journeys (roster/Play and authored BD/PAM) plus original golden, table↔graph editing, provider preview/overrides, policy reuse, network/privacy, validation/cancel/export. | 7 |

**Shared prompts:** Revise `COMMON-PROMPT.md`, spec §§1–3, 5–12, handoff and stage tables to define the new product authoring boundary, scoped exceptions to previous optional-provider and small-editor rules, and preservation of all unchanged invariants. Keep original files unchanged; the dated revision will become normative only after approval. Update every reference to optional Stage 6 / Stage 7 entry gates consistently; do not alter the fixed/lognormal baseline or claim all optional features mandatory.

## 4. Suggested new implementation sequence

Version a sibling set dated `261226`; preserve zero-padded radix-36 suffix progression (+3). Stage 6A/6B are consecutive submilestones in one extension folder; stage 8 is optional, not a release prerequisite. Names are proposed, not yet written.

| Set | Milestone | Dependencies / gates |
|---|---|---|
| `261226_01` | Revised contracts, spec delta, harness and acceptance fixtures | Approve decisions and independent expected outcomes; no code before preflight |
| `261226_04` | Existing deterministic VM/typed compiler | Unchanged ABI and commercial golden |
| `261226_07` | Tables, joins, scopes, binding/authoring provenance | Imported golden equals canonical fixture; minimal imports and mapping |
| `261226_0A` | Counterfactual policies and accounting | Original goldens, quick linear template, distinct actual vs credited amounts |
| `261226_0D` | Provider contract, indexed streams, fixed/lognormal | Retain original independent provider regression |
| `261226_0G` | Runner, statistics, replay, public API | Original usable kernel gate with expanded quantiles and preview contract |
| `261226_0J` | 6A: product extensions — Gaussian, reusable typed stochastic graph, Uniform router, scaled Beta and shifted Lognormal; 6B: headless table→graph commands and functional commercial operators, sparse reallocation, Quick template, complex product fixture | Core kernel accepted. Each capability separately tested, full headless Quick and BD/PAM fixture with table commands vs explicit graph; no UI evaluator |
| `261226_0M` | 7: web product | First vertical slice shell + Quick import/Play/results; then persist/share same canonical model with table/graph editor, stochastic studio, policy/results views, full product gate. Requires selected Stage 6 capabilities; not deferred ones |
| `261226_0P` | 8: optional enhancements | On demand; correlation, shrinkage, other providers, policy extras, optimization and sensitivity. Not required for MVP |

For the `0J` extension set, split implementation into: provider asset/compilation and stream identity; Gaussian support; bounded Beta and shifted Lognormal; router and overrides; authoring commands/projections and static scopes/joins; grouped reduction/credit allocation; Quick template; complex fixture and regression/benchmark gate. Some contracts are defined earlier but should not be implemented twice. In `0M`, test Quick as the first usable UI increment, then add table actions, graph editor/sync, generator studio, policy and advanced results, and final integrated user journey. Reuse kernel services; no need for a full spreadsheet clone, general SQL, WASM, undo history persistence, automatic formulas or optimizer in MVP.

## 5. Acceptance tests that drive the migration

### A. Original regression gate (do not replace)

Original v0.3 fixture: E1/E2/E3 quotas 100/200/100 and fixed attainments 0.50/1.20/1.00. Unique revenue 390, quota 400, Team A 290/300, overall .975; standard payout 35.15/exposure .05; disable Team A pool → 29.55/−5.55, delta −5.60 with zero revenue delta. At all-100%: revenue 400, payout 36, 9%. Preserve exact ABI/offset, validity, typed constants, cycle/hazard, CRN/invariance, CVaR, replay, privacy and benchmark requirements. No weakening to make new authoring features pass.

### B. Quick simulation (first novice journey)

- Import IDs `001`, `002`, `003` and quotas 100, 200, 100, optional names and target incentives 6, 12, 6. No role, hierarchy, generator or graph input required for this one independent source per row template. Show resolved currency/period settings and explicit optional commission mapping. Unknown currency may be declared generic monetary unit for a synthetic demo, never guessed for real data.
- Proposed explicit illustrative starter Gaussian: underlying center/median 1.0, SD .20, sample `max(0, 1 + .20Z)` using indexed normal quantile, with floor at zero clearly labeled. This is *not* an unchanged unbounded Gaussian and the realized mean/SD can differ. P(A ≥ 1)=0.5 for this nondegenerate symmetric reference with a floor below target; not a guarantee that exactly half the employees hit quota in any one world. Show theoretical 50% separately from observed employee/world shares; if SD=0 handle exact threshold separately. Explicitly approve this floor convention (or choose an alternative with its own diagnostics) before implementing.
- Proposed default commission = monetary target incentive at 100% attainment, with an explicitly displayed linear payout factor `f(a)=a` and explicit unbounded upper continuation. This is not the standard v0.3 accelerated curve. Accept amount vs rate through deliberate mapping, not guessing. With fixed inputs 0.5/1.2/1.0 and a linear policy, revenue 390, quota 400, coverage 97.5%, payout 3+14.4+6=23.4. All-100% reference payout 24. Missing commission: no policy/payout chart if absent everywhere; partial entries require an explicit complete/known-only choice and coverage disclosure, never silently treat blank as zero or label subset as total population payout.
- Play shows generated/evaluated attainment histogram and threshold shares, P10/P25/P50/P75/P90 total revenue/coverage and, where complete, total payout. Total applicable quota is deterministic in this template, coverage = unique actual/unique applicable quota per world. Separately show share of employees hitting quota (not coverage), and advanced payout/revenue/risk metrics. Quantiles come from *world totals* using existing kernel convention, not sums of individual quantiles. No chart claims exact sample frequencies; clear theoretical vs empirical labels.
- Open table/graph from Quick and verify real generated source, computation and publication nodes, a separate optional policy program, stable IDs and export/re-import. Removing a display column, dragging a node or switching mode must not invalidate results. Changing quota/profile does; changing payout only reuses complete compatible commercial worlds. Run without commission, duplicate ID, leading-zero IDs, zero quota, validation and canceled worker cases.

### C. Generator studio and composable routing

- Save/reuse Gaussian and three-group generator assets as scenario references, per-source resolved parameters and stable random streams. Editor supports an immediate theoretical or fixed-seed bounded empirical preview without commercial execution. Changing an unused asset must not invalidate unrelated worlds; editing a used asset's semantics must invalidate relevant commercial runs.
- Three colored probability segments, two draggable boundaries **inside the chart**; numeric accessible alternatives. Proposed example under/core/over = 15/75/10%; boundaries at .15 and .90. Router uses one addressed uniform U: `< .15` under, `[.15,.90)` core, `≥ .90` over. Zero-width branches allowed, normalized shares sum 1; stable branch/draw streams, no mutable sequential RNG. Keep legacy two-gate p/q provider/version separately if supported (same group probabilities but not necessarily the same world assignments); do not silently change its CRN behavior.
- Proposed branch contract: bounded Beta `L+(H−L)×Beta(alpha,beta)` for under/core, `L+Lognormal(m,s)` for over (state whether m,s refer to the positive increment). Approved ordered bands, e.g. under [0.60,.90), core [.90,1.05), over [1.05,∞); shape parameters and upper tails need user agreement. Validate support/endpoint/numeric limits, weights, Beta α/β >0, degenerate cases, statistical tolerances, and branch theoretical vs empirical diagnostics. No exact group headcount requirement. Distinguish router shares from attainment value boundaries and from P(A≥100%).
- Per employee/source override under/over shares, derive remaining core with validation; use original precedence and field/key provenance. Show before/after effective profile; preserve per-source random addresses on order/batch change. Test injected boundary uniforms, branch support, independent moments/shares and fixed/lognormal compatibility.

### D. BD/PAM commercial chain (first full model-building/product acceptance fixture)

Author the same fixture twice, once with familiar table operations and once via typed graph. Compare canonical semantics and per-world results/lineage; both compile to shared VM. Fixed inputs isolate correctness, then exercise hierarchical generator overrides. The fixture below is a **new synthetic proposal** to establish an independent oracle, not a claim about real BD/PAM crediting.

1. Select BD sources; derive realized amounts from quota × primitive attainment. BD N quota 100, attainment .80 → 80; BD S quota 200, attainment 1.10 → 220. **Publish BD attainment ratio and amount** before any rollup/allocation; aggregate by source subregion North=80, South=220.
2. Sparse allocation table (source subregion → target portfolio, weight): North→A .50, North→B .50, South→B .25, South→C .75. Target A/B/C allocated amounts 40/95/165 respectively; sum=300. Resolve keys/weights to numeric indexes once, test missing/duplicate/invalid edges, stable order, empty groups and conservation. This is credit reallocation rather than additional atomic revenue for the fixture.
3. Explicit comparable estimated attainment *amounts* at target portfolio grain: A 50, B 90, C 170. MAX → 50/95/170 respectively. This credit result can exceed atomic revenue; do not count it in the financial revenue denominator.
4. Destination subregion memberships North A+B, South C; target quotas A=50, B=100, C=150. Sum credit amounts North=145, South=170; quota-weighted PAM attainment North=145/150, South=170/150. **Publish PAM numerator and ratio** as scoped metrics, not stochastic inputs. Atomic quota/revenue both 300; PAM credited numerator summed is 315, not an additional 315 of revenue.
5. The user's real MAX grain, estimated input source, allocation/accounting rules, PAM quota definition and “last stage” remain unspecified. Do **not** implement those as actual rules from this synthetic test. As a test-only continuation after approval, use separate policy importing published BD/PAM ports, with simple target-incentive/linear curve; compare paired policy edits with zero commercial changes. If the real final stage is commercial, specify it upstream before product acceptance. Test multi-world, different batch widths, missing published ports, stale run handling and schema round trip.

### E. Authoring equivalence and lifecycle checks

- Create a calculation, selection, group, allocation and publish operation from a table; open graph and inspect exact typed ports/nodes and generated lineage; modify a supported graph step; table reflects graph edit; an unsupported graph node remains intact and inspectable. No duplicate step on repeated tab switches or repeated imports with stable existing IDs. Reorder source rows, move canvas layout, preview-sort, export/re-import and verify numerics/identity as specified. Test undo/revert, cycles, incompatible units/ports, conflicts, invalid joins and ambiguous allocation. Do not run an invalid draft.
- A policy edit, commercial edit, used/unused generator edit, reporting target edit, presentation edit and request for an unpublished metric each have explicit cache invalidation tests using call counts. Complete retained snapshots only reuse when compatible; deterministic replay must be disclosed otherwise. One world preview reproduces trace; averaged nonlinear outputs equal independent mean of world results, not function(mean input).
- Keep computational work in worker, cancel at safe boundary or isolate stale responses by job ID, show progress/error, bounded preview and full-run memory. Measure sample preview and complete run performance; no arbitrary latency claim. Actual local browser run, privacy/network inspection, build and acceptance evidence required before release.

## 6. Approval checklist (before migration is normative)

| Decision | Recommended starting choice | What it affects |
|---|---|---|
| Roster `quota` and `commission` meanings | Quota required, one source per row for Quick; currency & period explicit; commission target amount at 100%, optionally mapped from a declared rate; linear payout disclosed | Quick defaults, partial commission behavior, unit validation |
| Gaussian nonnegative domain | Underlying 100% center, 20pp SD; explicit floor at zero | Provider version, diagnostics, 50% meaning; never silently clamp lognormal |
| Router semantics and branch support | Single-uniform three-way for new asset, versioned distinctly from old p/q provider; 15/75/10 illustrative; approved bounds/shapes | CRN coupling, probability editor, generator validation |
| Commercial dependencies | Confirm BD publishes pre-allocation; approve allocation direction/weight constraints, MAX grain, estimates/source, PAM denominator and final step | Additional full-product business fixture and lowerings |
| Table/graph sync | Canonical typed graph, shared transactional commands/projections; unsupported advanced nodes inspect-only in guided mode | Versioning, identity, undo and UI parity |
| Spreadsheet import scope | CSV and canonical JSON initially, paste/mapping optional; actual XLSX workbook ingestion if explicitly prioritized | Dependency/security and parsing scope |
| Default execution size and retention | Agree small bounded preview, standard run and memory budget in preflight; preserve old benchmark | Worker UX and actual performance gates |

**Next action:** Review this matrix. Then run the companion `MIGRATION-PROMPT.md` to generate a candidate v0.4 specification and dated prompt set in parallel with the old docs. Resolve open decisions rather than encoding them silently. Do not implement application code or claim the migration accepted as a consequence of drafting it.
