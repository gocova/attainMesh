# Stage 5 / Increment 05 — Expose the public kernel API, trace and reproducible export/import

Apply `docs/impl/COMMON-PROMPT.md` and this prompt. Work from the repository root.

**Specification anchors:** §§4.9, 5.1, 6.2, 9, 10, 11.3.

## Task
Consolidate a small stable public API following §10's illustrative boundaries: load/validate project, compileCommercial, generateWorlds, compilePolicy, evaluatePolicies, compare, traceWorld; adapt names to approved contracts rather than duplicate implementation. Include status/progress/cancel, structured diagnostics, resolved manifests, entity and slot bindings, versioned identities, per-world outputs where requested and summary-only mode. Clients need not touch register offsets.
- Trace selected global simulation ID by deterministic replay, capturing source configs/draws, node IDs and row scopes, R0 changes, selected operands/validity, reductions and slot writes, retained commercial ports, policy components and resulting monetary exposure. No arbitrary mutable backing access. Trace is opt-in; do not inflate ordinary runs with full traces.
- Implement versioned portable project/config/seed/export manifest and results export suited to re-import/reproduction. Explicit versions and units, assumptions and nulls; no private roster examples. Preserve global world IDs and scenario/policy IDs. Distinguish complete retained, regenerated and partial run statuses.

## Acceptance
Trace a selected nontrivial simulation ID from earlier batch; compare exact primitive and recorded published values/payout components to replay width=1. Re-import exported project/config and reproduce outputs, identity and paired summaries (within declared tolerance where needed); reject unsupported/corrupt versions and missing necessary config. Test cancellation/status/errors through public API and no stale aliases. Confirm browser-worker-portable kernel with no DOM/UI/network.

Stop after this increment. Follow the common prompt’s verification and handoff requirements.
