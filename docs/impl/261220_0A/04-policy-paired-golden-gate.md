# Stage 3 / Increment 04 — Integrate two policy programs and prove snapshot isolation

Apply `docs/impl/COMMON-PROMPT.md` and this prompt. Work from the repository root.

**Specification anchors:** §§2.2, 4.7–4.9, 6.2–6.4, 11.1–11.3, 14.3.

## Task
Run standard and no-Team-A-pool policy DAGs independently on the same complete snapshot of at least two distinct golden worlds, including all-100% and test attainment. Wire the minimal public compile/evaluate entry points and results with snapshot/world IDs, imported metric manifests, distinct payable scopes and structured errors. Verify policy-specific KPI reweighting as a separate fixture; no stochastic provider calls.
- For test world team-disabled payout=29.55, ratio=29.55/390, exposure=-5.55. Paired deltas vs standard: payout -5.60, exposure -5.60, revenue 0. For all-100% team-disabled payout=30 and revenue unchanged 400. Preserve every commercial published value and validity; policy order independent.
- Show same-world full snapshot vs width-one fixed replay and separate policy storage. Treat no unpublished port as silently regenerated.

## Acceptance and stage gate
Instrument/assert zero commercial-provider calls and no commercial re-execution when two compatible policies share retained worlds. Compare snapshot contents before/after both policies and attempted mutation; tests cover all §14.3 through Stage 3 plus golden payout/9% reference, missing ports, isolation, caps/boundaries, disabled components, zero revenue and accounting masks. Run full suite/build and record exact stage gate, then request acceptance.

Stop after this increment. Follow the common prompt’s verification and handoff requirements.
