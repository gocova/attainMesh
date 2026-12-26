# Stage 8 / Increment 01 — Join existing workbench to actual worker execution

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** Set 0M accepted.

**Specification anchors:** §§2.3, 10, 11.1, 12.

## Task
Present Set 0P integration preflight: review accepted frontend stack, actual worker message protocol, state model, navigation and privacy/persistence boundaries. Reuse accepted Set 01/04 shell and canonical model; do not rebuild views. Confirm any new dependencies before writing code. No server-side computation, account or mandatory persistence. Keep kernel UI-agnostic.
- Run numerical work in web worker through public API. Transfer/copy inputs safely, report validated model errors, run progress, completed/failed/cancel states and memory/reuse modes. Cancel at safe boundary; avoid rendering incomplete summaries as complete. No hidden browser storage, remote telemetry or automatic upload. Worker/host messages carry run ID, versioned config and appropriate results, reject stale responses.
## Acceptance
Build client and worker, run synthetic fixed and lognormal test case locally, verify UI remains responsive, progress and cancellation/status, stale message isolation, errors surfaced, no new DOM dependency in kernel. Approval of UI shell and protocol before subsequent features.


Replace explicitly labeled fixture service in production Play with real API, actual chosen WASM worker if accepted, with managed ownership and revision IDs. Demo mode remains opt-in with clear labeling. Implement actual Quick run first; test fixed original and Quick no/amount/rate/partial commission, actual results, stale/cancel/error states. No numerical fallback to demo.

Keep native Web Worker and existing framework-independent model. Use real accepted WASM host/worker interface (AssemblyScript-first), binary/JS glue lazy-loading and coarse batch calls; no numerical execution on UI main thread, no eager graph-editor import into Quick. Measure actual Quick cold-load chunks and report worker/host JS and WASM separate, compare visual baseline.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
