# Stage 2 / Increment 07 — Compile commercial DAGs into scoped typed node programs

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§3.1–3.3, 4.5–4.8, 5.4, 6.3, 14.3.

## Task
Implement graph normalization/validation, deterministic topological order and lowering to the accepted numerical VM. Use the canonical in-memory model now; CSV/join resolution belongs to Stage 3. Resolve named ports, unambiguous next_node shorthand, ordered inputs, types/units, entity row indexes, scopes, masks, constant IDs and slot indexes. Produce entity directory, node/state bindings, output/slot manifests, resolved parameters, diagnostics and versioned compiled identity (full cache semantics Stage 6).

- Validate unique/reference IDs, missing ports, invalid operators/configuration, cycles and illegal policy-to-commercial edges. Stable tie-breaker; explicit ordering for noncommutative ops; order-insensitive graph input must compile to equivalent results.
- Track R0 read/write scopes, state versions/dependencies and slot hazards. Reject uninitialized required reads and unordered overlapping writes, permit disjoint writes and explicitly ordered versions; save pre-update result externally when consumers need it. Dynamic masks must be bounded by declared conservative scopes.
- Lower source/aggregator/transform/metric/output nodes and the commercial operators in §3.3: identity, sum/mean/weighted variants, difference, multiply/divide, min/max/clamp, split. Use explicit weighted denominator/split conservation, unit checks, safe selected inputs without reading undefined source rows; fan-out reuses a correct state version or stored result. No register per logical port, graph lookups in hot loop, general rule language or payout-only nodes.

## Acceptance
Compile deterministic graphs and execute real typed instruction sequences. Tests cover cycles, illegal cross-program refs, missing/wrong ports, order-sensitive difference, stable topo order, weighted operations/zero denominator, invalid weights and splits, fan-out/version reuse, ordered overlap and unordered conflict, required reads/scratch. Ensure node effects preserve R0 outside scopes and no string/graph traversal in numeric execution. Explain limits of supported declarative syntax; no join/provider implementation or UI rebuild.


Reuse normalized canonical project/authoring validation and IDs; adapt typed host compiler into checked VM program representation once (no graph parsing or bridge calls per world instruction). Table action names not automatically opcodes. Real group/sparse extension at Set 0M; exact original deterministic compiler/gates now. No role-specific business rules.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
