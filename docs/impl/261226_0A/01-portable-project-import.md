# Stage 3 / Increment 01 — Implement canonical JSON and robust CSV ingestion

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** Set 07 accepted.

**Specification anchors:** §§5.1–5.3, 3.2, 11.1.

## Task
Present Stage 3 preflight and get agreement on canonical table schema, parser choice, numeric parsing, import diagnostics and fixtures. Implement versioned JSON load/validation and CSV parsing of the logical tables in §5.2 as declared. Preserve current in-memory entry path. Canonicalize shorthand next_node only where unambiguous; otherwise require named ports/explicit input positions.
- Treat all business IDs as opaque case-sensitive strings, preserve leading zeros. Parse numeric/percentage columns only according to declared field and units; reject ambiguous locale or nonfinite values. Explicit blank/missing vs null/zero/false. Handle CSV quotes, escaped quotes, commas, embedded newlines, CRLF, headers and blanks. Diagnose row/field errors.
- Support simple roster convenience import only when the mapping is unambiguous; multiple independent sources and multiple components per person remain representable. No general SQL, arbitrary expressions or hidden default populations.

## Acceptance
Round-trip representative canonical model and valid synthetic CSV fixtures; test all parsing cases, bad headers/keys/units/values, quoted leading-zero ID, and explicit numeric/Boolean parsing. Validate version/schema compatibility and clear structured errors. Import must not execute numerical instructions or mutate the original input.


Complete real CSV/JSON adapter (reuse approved parser and prior mapping UI/services); no XLSX or generic formulas. Quick ID/quota required, name/commission optional, explicit unit/period; actual amount/rate recommendation and evidence, ambiguous confirmation/override, preserve scale and leading zero IDs. Keep metadata and canonical graph IDs. Test true CSV cases plus approved mapping scenarios. Replace fixture input only; numerical worker integration later.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
