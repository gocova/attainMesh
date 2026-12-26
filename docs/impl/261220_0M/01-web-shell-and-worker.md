# Stage 7 / Increment 01 — Build client-only app shell and worker integration

Apply `docs/impl/COMMON-PROMPT.md` and this prompt. Work from the repository root.

**Specification anchors:** §§2.3, 10, 11.1, 12.

## Task
Present Stage 7 preflight: propose small frontend stack and worker message protocol, state model, navigation and privacy/persistence boundaries. Confirm approved dependencies before writing code. Build a distinct, functional simple local-first shell with Model/Programs, Scenarios & Policies, and Results views. No server-side computation, account or mandatory persistence. Keep kernel UI-agnostic.
- Run numerical work in web worker through public API. Transfer/copy inputs safely, report validated model errors, run progress, completed/failed/cancel states and memory/reuse modes. Cancel at safe boundary; avoid rendering incomplete summaries as complete. No hidden browser storage, remote telemetry or automatic upload. Worker/host messages carry run ID, versioned config and appropriate results, reject stale responses.
## Acceptance
Build client and worker, run synthetic fixed and lognormal test case locally, verify UI remains responsive, progress and cancellation/status, stale message isolation, errors surfaced, no new DOM dependency in kernel. Approval of UI shell and protocol before subsequent features.

Stop after this increment. Follow the common prompt’s verification and handoff requirements.
