# Stage 3 / Increment 02 — Implement keyed joins and separate scenario/policy overrides

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§5.2–5.4, 6.1, 11.1.

## Task
Implement declarative left joins using explicit composite key tuples, optional right filter and many-to-one match cardinality. Validate uniqueness of the filtered right side, missing/unknown keys and fields, key type, overlapping ambiguity, expected cardinality. Group/validate payout-curve breakpoint records to a single curve object before joining (do not evaluate curves yet).
- Resolve sparse commercial scenarios and policy variants independently. Field precedence: model → scenario/policy defaults → matching team/role → source/employee or incentive → node; fail equal-level conflict unless explicit approved priority. Resolve inheritance cycles and unknown bases, missing vs null/false/zero, reject policy overrides of quota/source participation or commercial overrides of payout-only data.
- Capture field-level provenance: originating table/record/field, applied override IDs and diagnostics. Freeze or copy resolved inputs so downstream compilation doesn't change original tables.

## Acceptance
Independent tests for duplicate filtered right matches, composite-key collision avoidance, missing required vs inheritable fields, explicit false/zero, duplicate/unknown key, conflict/cyclic inheritance, domain separation, row-order invariance and grouped breakpoint attachment. Join employees/sources/profiles and incentives/curves on the golden data. Show exact resolved values and lineage against hand-authored expectations; no graph or stochastic execution inside joins.


Implement general fixed sparse keyed static lookup JOIN, default undefined with explicitly configurable default/inherit/required, only stored explicit records including zero/false; no row-position matching. Validate right uniqueness, preserve two generated logical nodes/lineage and distinct weighted relationship table. Resolve approved fieldwise precedence employee then source then node. Test arbitrary grain and override provenance; no business-specific rules.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
