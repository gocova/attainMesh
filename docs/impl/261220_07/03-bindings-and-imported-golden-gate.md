# Stage 2 / Increment 03 — Bind resolved tables to VM contracts and verify imported model

Apply `docs/impl/COMMON-PROMPT.md` and this prompt. Work from the repository root.

**Specification anchors:** §§3.2, 4.1–4.7, 5.4, 6.1–6.3, 11.1–11.2.

## Task
Integrate import → validate → resolve scenario/policy → bind → compile. Construct stable entity directory, SRC, typed constant arrays (memberships, destinations, policy target budgets, curve parameters), source descriptors mapping source ID to R1 row, scopes/state versions, and indexed storage/published-port bindings. Validate distinct source/component rows where needed, compatible units, entity assignments and accounting roles; aggregate quotas explicit/derived and excluded from unique denominator.
- Manifest includes logical source/record keys/field, override lineage, entity or scope, metric/unit, constant directory or slot index, program/node/access mode. Preserve canonical entity ordering independent of CSV row order; policy entity space must match or be explicitly incompatible. No join, named ID lookup or scenario precedence work inside VM hot path.
- Create CSV/JSON representation of exact golden fixture and independent imported-vs-in-memory comparison. Demonstrate separate employee/source IDs, multiple membership masks and explicit component identities (additional synthetic case).

## Acceptance and stage gate
Imported golden model has identical deterministic commercial outcomes and entity/port semantics to Stage 1; shuffled table rows produce same bindings and outputs. Validate manifests with independently checked field lineage, zero/false overrides, leading-zero IDs, duplicate key failures, invalid mappings/allocations and source descriptors. Test policy-bound constants without executing policy VM. Inspect/instrument compiler vs VM boundary to show no join in execution; run full regression and record §11 Stage 2 gate. Obtain acceptance.

Stop after this increment. Follow the common prompt’s verification and handoff requirements.
