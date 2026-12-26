# Stage 8 / Increment 02 — Integrate real data, table and graph execution

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§3, 5, 10, 12 view 1.

## Task
Implement local CSV/JSON import, table previews, field mappings and binding diagnostics. Present canonical entities, source and payout identities, stable scopes/units and manifest. Support straightforward commercial DAG and independent policy DAG creation/editing, named ports, node/operation configuration, explicit ordered edges, validation, published commercial ports and compatible imports. Start with table-based editing plus small visual graph editor where appropriate; layout metadata not execution order. All changes go through canonical model/resolver/compiler rather than duplicated UI business logic.
- Provide synthetic golden demo; explicit import validation and errors, editable source/entity/relationship/binding table references. Never interpret arbitrary JS or formulas.
## Acceptance
Import golden CSV/JSON, resolve exact expected SRC/source scope, display binding provenance; edit graph and see cycle/missing/invalid port validation; distinguish commercial and policy ownership, no policy-to-commercial edges. Reordering visual layout doesn't change compiled semantics. Verify import errors preserve user data and no file contents sent over network.


Reuse actual Set 04 model, projection, editing, undo, sparse lookup and import UI; connect validated Set 0A/0M data/compiler/generator services. Run Quick import/map/Play and general configurable BD/PAM-like example through both table and graph authoring. Test changing arbitrary business rules via controls rather than hard-code. Numerically verify fixed-value lookup reordering and export/import, evaluated node means and trace, unsupported nodes preserved, diagnostics with lineage. No XLSX.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
