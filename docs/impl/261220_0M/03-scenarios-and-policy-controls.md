# Stage 7 / Increment 03 — Implement scenario profiles, policy editor and reuse-aware workflow

Apply `docs/impl/COMMON-PROMPT.md` and this prompt. Work from the repository root.

**Specification anchors:** §§6, 7.3–7.4, 9, 12 view 2.

## Task
Build controls for commercial scenarios and lognormal mean/SD/per-source overrides, theoretical tails/threshold diagnostics, seed/count/batch/memory options and fixed reference. Separate commercial changes from payout policy variants, KPI weights, target budgets, piecewise curve breakpoints and static eligibility. Show at-reference structural ratio and target, explicit overridden values/provenance, invalid input messages and no implied behavior feedback.
- Use kernel identities to determine whether commercial worlds must regenerate, policy reevaluate or target exposure only recompute. Full retained snapshot reused for compatible policy, otherwise disclose deterministic replay; no UI-invented caching semantics. A disabled pool is a policy variant.
## Acceptance
Change target incentive/disable Team A pool and observe identical commercial snapshot/world IDs and no provider or commercial VM call on cached reuse; quota/profile change invalidates worlds, financial target only updates exposure. Verify curve editing, explicit zero/false, unit/ratio display and validation. Optional Stage 6 controls only if selected feature accepted, not required.

Stop after this increment. Follow the common prompt’s verification and handoff requirements.
