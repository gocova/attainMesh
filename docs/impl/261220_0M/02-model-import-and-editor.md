# Stage 7 / Increment 02 — Implement model/programs view, table import and DAG editor

Apply `docs/impl/COMMON-PROMPT.md` and this prompt. Work from the repository root.

**Specification anchors:** §§3, 5, 10, 12 view 1.

## Task
Implement local CSV/JSON import, table previews, field mappings and binding diagnostics. Present canonical entities, source and payout identities, stable scopes/units and manifest. Support straightforward commercial DAG and independent policy DAG creation/editing, named ports, node/operation configuration, explicit ordered edges, validation, published commercial ports and compatible imports. Start with table-based editing plus small visual graph editor where appropriate; layout metadata not execution order. All changes go through canonical model/resolver/compiler rather than duplicated UI business logic.
- Provide synthetic golden demo; explicit import validation and errors, editable source/entity/relationship/binding table references. Never interpret arbitrary JS or formulas.
## Acceptance
Import golden CSV/JSON, resolve exact expected SRC/source scope, display binding provenance; edit graph and see cycle/missing/invalid port validation; distinguish commercial and policy ownership, no policy-to-commercial edges. Reordering visual layout doesn't change compiled semantics. Verify import errors preserve user data and no file contents sent over network.

Stop after this increment. Follow the common prompt’s verification and handoff requirements.
