# Stage 4 / Increment 04 — Integrate two policy programs and prove snapshot isolation

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§2.2, 4.7–4.9, 6.2–6.4, 11.1–11.3, 14.3.

## Task
Run standard and no-Team-A-pool policy DAGs independently on the same complete snapshot of at least two distinct golden worlds, including all-100% and test attainment. Wire the minimal public compile/evaluate entry points and results with snapshot/world IDs, imported metric manifests, distinct payable scopes and structured errors. Verify policy-specific KPI reweighting as a separate fixture; no stochastic provider calls.
- For test world team-disabled payout=29.55, ratio=29.55/390, exposure=-5.55. Paired deltas vs standard: payout -5.60, exposure -5.60, revenue 0. For all-100% team-disabled payout=30 and revenue unchanged 400. Preserve every commercial published value and validity; policy order independent.
- Show same-world full snapshot vs width-one fixed replay and separate policy storage. Treat no unpublished port as silently regenerated.

## Acceptance and stage gate
Instrument/assert zero commercial-provider calls and no commercial re-execution when two compatible policies share retained worlds. Compare snapshot contents before/after both policies and attempted mutation; tests cover all §14.3 through Stage 4 plus golden payout/9% reference, missing ports, isolation, caps/boundaries, disabled components, zero revenue and accounting masks. Run full suite/build and record exact stage gate, then request acceptance.


Keep exact original golden and independent at-reference. Instrument actual selected VM target; no fixture adapter used for the accounting gate.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
