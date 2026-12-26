# Stage 2 / Increment 08 — Execute the worked enterprise-state commercial fixture

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§4.8–4.9, 7.2, 11.1–11.3, 14.3.

## Task
Integrate in-memory project → compile → fixed-input fill of R1 → world-major execution → published commercial outputs. Use the exact worked example with entity order/mapping [E1,E2,E3,ManagerA,ManagerRegion,TeamA,Region] and SRC [100,200,100,0,0,300,400] or the accepted canonical mapping with explicit translation. Independent source rows only have valid primitive inputs; dependent rows remain unwritten until computed. Publish atomic revenue/quota, unique revenue and commercial attainment/rollups for later policy use; do not calculate payout in the commercial program.

- At test attainments 0.5,1.2,1.0, assert R0 [0.5,1.2,1,290/300,0.975,290/300,0.975] under the stated mapping; atomic revenue [50,240,100,0,0,0,0], unique revenue 390, quota 400, Team A revenue 290, overall attainment 0.975. At all-100% confirm 400 revenue and quota, all relevant attainments 1. Include at least two distinct worlds in one batch and compare each with separately run S=1. Check partial final batch, deterministic row/scoped updates, explicit no-double-count scope, and fixed zero fixture.
- Demonstrate versioned overwrite/fan-out, masked partial updates, dependent manager not sampled. Verify stored commercial outputs have the declared scope and mapping. Expose a minimal deterministic commercial execution API useful to Stage 3.

## Acceptance and stage gate
Run actual full build, typecheck, tests and independently compare all commercial golden outputs. Produce a gate checklist for §11 Stage 2 and every §14.3 requirement through Stage 2 (including ABI, constants, validity, masks, scratch, hazards, overflow, cycle/split/zero/fan-out), with concrete tests/results. Payout values are expected fixture data only until Stage 4. Obtain Stage 2 acceptance.


Gate actual chosen execution target on original in-memory worlds; verify same fixture through real instantiated debug and optimized WASM host/worker when WASM chosen; native tests additionally only if Rust later selected; document tolerances. The existing UI remains fixture-backed until Set 0P; do not claim actual user simulation yet.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
