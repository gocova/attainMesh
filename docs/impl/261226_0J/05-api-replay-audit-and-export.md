# Stage 6 / Increment 05 — Expose the public kernel API, trace and reproducible export/import

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§4.9, 5.1, 6.2, 9, 10, 11.3.

## Task
Consolidate a small stable public API following §10's illustrative boundaries: load/validate project, compileCommercial, generateWorlds, compilePolicy, evaluatePolicies, compare, traceWorld; adapt names to approved contracts rather than duplicate implementation. Include status/progress/cancel, structured diagnostics, resolved manifests, entity and slot bindings, versioned identities, per-world outputs where requested and summary-only mode. Clients need not touch register offsets.
- Trace selected global simulation ID by deterministic replay, capturing source configs/draws, node IDs and row scopes, R0 changes, selected operands/validity, reductions and slot writes, retained commercial ports, policy components and resulting monetary exposure. No arbitrary mutable backing access. Trace is opt-in; do not inflate ordinary runs with full traces.
- Implement versioned portable project/config/seed/export manifest and results export suited to re-import/reproduction. Explicit versions and units, assumptions and nulls; no private roster examples. Preserve global world IDs and scenario/policy IDs. Distinguish complete retained, regenerated and partial run statuses.

## Acceptance
Trace a selected nontrivial simulation ID from earlier batch; compare exact primitive and recorded published values/payout components to replay width=1. Re-import exported project/config and reproduce outputs, identity and paired summaries (within declared tolerance where needed); reject unsupported/corrupt versions and missing necessary config. Test cancellation/status/errors through public API and no stale aliases. Confirm browser-worker-portable kernel with no DOM/UI/network.


Expose versioned execution service adapter for real worker, bounded selected-node single-world/mean evaluated outputs/distribution previews with lineage/scope, actual job/revision stale/cancel/progress. Canonical project includes authoring sparse assets and generator graph, JSON full-width integer safe encoding. Do not duplicate evaluator.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
