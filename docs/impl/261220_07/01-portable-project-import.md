# Stage 2 / Increment 01 — Implement canonical JSON and robust CSV ingestion

Apply `docs/impl/COMMON-PROMPT.md` and this prompt. Work from the repository root.

**Specification anchors:** §§5.1–5.3, 3.2, 11.1.

## Task
Present Stage 2 preflight and get agreement on canonical table schema, parser choice, numeric parsing, import diagnostics and fixtures. Implement versioned JSON load/validation and CSV parsing of the logical tables in §5.2 as declared. Preserve current in-memory entry path. Canonicalize shorthand next_node only where unambiguous; otherwise require named ports/explicit input positions.
- Treat all business IDs as opaque case-sensitive strings, preserve leading zeros. Parse numeric/percentage columns only according to declared field and units; reject ambiguous locale or nonfinite values. Explicit blank/missing vs null/zero/false. Handle CSV quotes, escaped quotes, commas, embedded newlines, CRLF, headers and blanks. Diagnose row/field errors.
- Support simple roster convenience import only when the mapping is unambiguous; multiple independent sources and multiple components per person remain representable. No general SQL, arbitrary expressions or hidden default populations.

## Acceptance
Round-trip representative canonical model and valid synthetic CSV fixtures; test all parsing cases, bad headers/keys/units/values, quoted leading-zero ID, and explicit numeric/Boolean parsing. Validate version/schema compatibility and clear structured errors. Import must not execute numerical instructions or mutate the original input.

Stop after this increment. Follow the common prompt’s verification and handoff requirements.
