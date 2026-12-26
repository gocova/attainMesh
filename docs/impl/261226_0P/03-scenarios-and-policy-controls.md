# Stage 8 / Increment 03 — Implement scenario profiles, policy editor and reuse-aware workflow

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§6, 7.3–7.4, 9, 12 view 2.

## Task
Build controls for commercial scenarios and lognormal mean/SD/per-source overrides, theoretical tails/threshold diagnostics, seed/count/batch/memory options and fixed reference. Separate commercial changes from payout policy variants, KPI weights, target budgets, piecewise curve breakpoints and static eligibility. Show at-reference structural ratio and target, explicit overridden values/provenance, invalid input messages and no implied behavior feedback.
- Use kernel identities to determine whether commercial worlds must regenerate, policy reevaluate or target exposure only recompute. Full retained snapshot reused for compatible policy, otherwise disclose deterministic replay; no UI-invented caching semantics. A disabled pool is a policy variant.
## Acceptance
Change target incentive/disable Team A pool and observe identical commercial snapshot/world IDs and no provider or commercial VM call on cached reuse; quota/profile change invalidates worlds, financial target only updates exposure. Verify curve editing, explicit zero/false, unit/ratio display and validation. Optional Stage 9 controls only if selected feature accepted, not required.


Connect full Gaussian clamp and hierarchical router branch controls to actual preview and immutable asset revisions. Test edit used/unused asset, source overrides, true policy-only reuse and report-only changes using instrumentation, amount/rate override. Maintain explicit signed/partial handling. No real business rule assumption.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
