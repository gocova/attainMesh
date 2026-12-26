# Stage 2 / Increment 02 — Implement keyed joins and separate scenario/policy overrides

Apply `docs/impl/COMMON-PROMPT.md` and this prompt. Work from the repository root.

**Specification anchors:** §§5.2–5.4, 6.1, 11.1.

## Task
Implement declarative left joins using explicit composite key tuples, optional right filter and many-to-one match cardinality. Validate uniqueness of the filtered right side, missing/unknown keys and fields, key type, overlapping ambiguity, expected cardinality. Group/validate payout-curve breakpoint records to a single curve object before joining (do not evaluate curves yet).
- Resolve sparse commercial scenarios and policy variants independently. Field precedence: model → scenario/policy defaults → matching team/role → source/employee or incentive → node; fail equal-level conflict unless explicit approved priority. Resolve inheritance cycles and unknown bases, missing vs null/false/zero, reject policy overrides of quota/source participation or commercial overrides of payout-only data.
- Capture field-level provenance: originating table/record/field, applied override IDs and diagnostics. Freeze or copy resolved inputs so downstream compilation doesn't change original tables.

## Acceptance
Independent tests for duplicate filtered right matches, composite-key collision avoidance, missing required vs inheritable fields, explicit false/zero, duplicate/unknown key, conflict/cyclic inheritance, domain separation, row-order invariance and grouped breakpoint attachment. Join employees/sources/profiles and incentives/curves on the golden data. Show exact resolved values and lineage against hand-authored expectations; no graph or stochastic execution inside joins.

Stop after this increment. Follow the common prompt’s verification and handoff requirements.
