# Stage 0 / Increment 03 — Implement versioned contracts, validation and the golden fixture

Apply `docs/impl/COMMON-PROMPT.md` and this prompt. Work from the repository root.

**Specification anchors:** §§3.1–3.2, 4.1–4.4, 5.1, 5.2, 7.1, 10, 11.1–11.3, 14.3.

## Task
Introduce the minimal versioned canonical project schema with the required sections; typed graph, provider, VM/snapshot and manifest boundary contracts agreed in increment 01. Use runtime validation at the input boundary; report structured errors with actionable context rather than relying on casts. This increment need not execute a graph or resolve joins.

- Encode case-sensitive opaque IDs, named ports, entity/source/incentive distinctions and explicit units/currency/period. Reject duplicate IDs in their proper scope, unknown or incompatible units, nonfinite business configuration, bad schema versions and malformed required objects.
- Create reusable, synthetic in-memory fixtures: the exact §4.8 entity-state example with E1/E2/E3, manager/team/region entities, SRC, distinct source and payable masks; §11.2 all-100% and test-attainment worlds and policies; zero-revenue variant. Keep expected outcomes independent of implementation, including all values in the golden table.
- Validate the fixture schema; retain any genuinely unimplemented downstream operation as future behavior, not a mock result. Add independently defined expectations for 18 register roles and constant types as contracts, to be exercised in Stage 1.

## Acceptance and stage gate
Valid minimal model and golden model validate. Tests reject duplicate IDs, invalid units/currency/period, nonfinite parameters, malformed IDs/version, missing required structures; preserve leading-zero IDs. Record the accepted draft defaults and unresolved choices, run the whole Stage 0 suite and build, and demonstrate the first gate in §11.1. No graph runtime, join or stochastic behavior should be claimed complete. Obtain Stage 0 acceptance before Stage 1.

Stop after this increment. Follow the common prompt’s verification and handoff requirements.
