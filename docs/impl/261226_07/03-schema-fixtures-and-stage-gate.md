# Stage 2 / Increment 03 — Complete runtime contracts and unchanged deterministic golden fixture

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§3.1–3.2, 4.1–4.4, 5.1, 5.2, 7.1, 10, 11.1–11.3, 14.3.

## Task
Extend and reuse the canonical authoring project schema, completing provider, VM/snapshot and manifest runtime contracts from the accepted target preflight; no competing model. Use runtime validation at the input boundary; report structured errors with actionable context rather than relying on casts. This increment need not execute a graph or resolve joins.

- Encode case-sensitive opaque IDs, named ports, entity/source/incentive distinctions and explicit units/currency/period. Reject duplicate IDs in their proper scope, unknown or incompatible units, nonfinite business configuration, bad schema versions and malformed required objects.
- Create reusable, synthetic in-memory fixtures: the exact §4.8 entity-state example with E1/E2/E3, manager/team/region entities, SRC, distinct source and payable masks; §11.2 all-100% and test-attainment worlds and policies; zero-revenue variant. Keep expected outcomes independent of implementation, including all values in the golden table.
- Validate the fixture schema; retain any genuinely unimplemented downstream operation as future behavior, not a mock result. Add independently defined expectations for 18 register roles and constant types as contracts, to be exercised in subsequent Set 07 increments.

## Acceptance and stage gate
Valid minimal model and golden model validate. Tests reject duplicate IDs, invalid units/currency/period, nonfinite parameters, malformed IDs/version, missing required structures; preserve leading-zero IDs. Record the accepted draft defaults and unresolved choices, run the schema/contract suite, earlier visual regression and build; record the contract/schema sub-gate in §11.1. No numerical graph runtime, join or stochastic behavior should be claimed complete. Obtain increment acceptance before the register-memory increment; complete Stage 2 acceptance only at increment 08.


Record all original golden expected values separate from synthetic Quick and flexible commercial model. Verify workspace draft migration/compatibility, no organization-specific rule constants. Preserve Set 01/04 visual/authoring tests.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
