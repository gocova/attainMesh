# Stage 7 — Local-first web MVP

**Entry:** Stages 0–5 kernel accepted; optional Stage 6 features not required.

**Exit gate:** Local worker-based import→validate→compile→generate→compare→inspect→export/re-import; same-snapshot pool edit; verified progress/cancel, paired results and no roster/results transmission.

Read [the common prompt](../COMMON-PROMPT.md) and [the specification](../../initial_specs/attainmesh-spec-v0.3.md). Run these prompts sequentially. Stop after each increment for review; the final prompt verifies the whole stage.

| Order | Prompt | Objective |
|---:|---|---|
| 01 | [01-web-shell-and-worker.md](01-web-shell-and-worker.md) | Build client-only app shell and worker integration |
| 02 | [02-model-import-and-editor.md](02-model-import-and-editor.md) | Implement model/programs view, table import and DAG editor |
| 03 | [03-scenarios-and-policy-controls.md](03-scenarios-and-policy-controls.md) | Implement scenario profiles, policy editor and reuse-aware workflow |
| 04 | [04-results-trace-and-export.md](04-results-trace-and-export.md) | Implement results view and reproducible project export |
| 05 | [05-end-to-end-privacy-and-release-gate.md](05-end-to-end-privacy-and-release-gate.md) | Verify full client-only workflow and MVP gate |
