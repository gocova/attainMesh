# Stage 6 / Increment 02 — Implement deterministic semantic identities and cache-safe reuse

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§6.1–6.2, 4.7–4.9, 7.4, 10, 11.3.

## Task
Build deterministic canonicalized resolved identities and explicit reuse boundaries. Snapshot identity includes commercial model/graph/bindings, relevant financial revenue scope, entity/port manifest, provider/PRNG scheme versions, configs, seed, simulation IDs/count, VM/format version. Exclude presentation metadata and batch width where semantics unchanged. Policy identity includes compatible snapshot and semantically relevant resolved policy dependencies, not irrelevant commercial display data. Reporting target ratio changes exposure only; distinguish policy output cache from report.
- Full retained compatible snapshot reused without provider or commercial VM calls; missing port requires explicit rebuild/extension/replay from same assumptions, not hidden reload. Rebuild when quota/source participation/business topology/metric/profile/seed/manifest changes. New payout curve/budget/eligibility/policy KPI only invalidates policy results. Whole-program identity, not fine-grained speculative cache.

## Acceptance
Instrument provider and commercial VM invocation counts: new compatible policy on full cache adds zero; changed profile/quota/topology invalidates, changed policy leaves commercial identity unchanged, changed target ratio leaves payout unchanged (and no payout VM call when cached), order and presentation-only edits preserve appropriate identity, changed seed/world set/provider version invalidates. Missing incompatible ports and replay mode visible. Check no reuse of incomplete worlds. No assumptions about identity as security hash.


Include only semantically relevant canonical graph, data and used generator assets and versioned provider plan; labels, unused asset, layout/sort/filter/mode do not invalidate. Policy-only amount/rate mapping replay/reuse as appropriate and target-only report. No isomorphism promise for different graph IDs.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
