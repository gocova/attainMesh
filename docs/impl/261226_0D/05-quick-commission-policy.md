# Stage 4 / Increment 05 — Implement the Quick amount/rate linear policy template

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§5.2, 6.3–6.4, 9, 11.5B.

## Task
From confirmed commission mapping create distinct payable components and a separate explicit policy DAG, target amounts directly or rate×applicable quota. Nonnegative attainment linear factor (0→0,1→1, explicit linear extrapolation above 1), not replacement of accelerated original curve. No negative payout/clawback; signed-compatible commercial model must explicitly select a valid policy. Default partial/no commission commercial-only; known-only payout only on explicit scope acceptance, label covered rows/quota, never imply total. Preserve zero and missing. Changing commission mapping/amount/rate is policy-only when commercial fields/graph unchanged, use compatible snapshot without regeneration. Keep editable mapping/provenance and re-use the policy VM.

## Acceptance
Fixed 001/002/003 quotas 100/200/100, attainments .5/1.2/1, target 6/12/6 or rate 6% each: revenue 390, payout 23.4, all-reference 24; verify independent per-row 3/14.4/6, zero/missing/partial, ambiguous mapping rejected for payout only, no commission commercial-only. Confirm original golden unchanged, same-world policy-only reuse (runner instrumentation later), invalid negative factors and explicit units. Stage 4 gate.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
