# Stage 3 / Increment 03 — Bind resolved tables to VM contracts and verify imported model

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§3.2, 4.1–4.7, 5.4, 6.1–6.3, 11.1–11.2.

## Task
Integrate import → validate → resolve scenario/policy → bind → compile. Construct stable entity directory, SRC, typed constant arrays (memberships, destinations, policy target budgets, curve parameters), source descriptors mapping source ID to R1 row, scopes/state versions, and indexed storage/published-port bindings. Validate distinct source/component rows where needed, compatible units, entity assignments and accounting roles; aggregate quotas explicit/derived and excluded from unique denominator.
- Manifest includes logical source/record keys/field, override lineage, entity or scope, metric/unit, constant directory or slot index, program/node/access mode. Preserve canonical entity ordering independent of CSV row order; policy entity space must match or be explicitly incompatible. No join, named ID lookup or scenario precedence work inside VM hot path.
- Create CSV/JSON representation of exact golden fixture and independent imported-vs-in-memory comparison. Demonstrate separate employee/source IDs, multiple membership masks and explicit component identities (additional synthetic case).

## Acceptance and stage gate
Imported golden model has identical deterministic commercial outcomes and entity/port semantics to Stage 2; shuffled table rows produce same bindings and outputs. Validate manifests with independently checked field lineage, zero/false overrides, leading-zero IDs, duplicate key failures, invalid mappings/allocations and source descriptors. Test policy-bound constants without executing policy VM. Inspect/instrument compiler vs VM boundary to show no join in execution; run full regression and record §11 Stage 3 gate. Obtain acceptance.


Verify fixed-value lookup binding from source key/value and JOIN to aligned typed constants/validity and node/column lineage; no runtime string lookup. Test row reorder, zero, missing/default and duplicate ID. Distinguish source vs credited rows and retain original imported golden. Real fixture parsing/mapping contracts accepted; keep early UI tests.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
