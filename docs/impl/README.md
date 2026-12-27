# AttainMesh implementation prompt sets

Start with the [v0.5 candidate roadmap](README-261227.md). The [v0.4 plan](README-261226.md) and the v0.3 playbook below are historical. See the [implementation tracker](../implementation-tracker.md) for executed work.

## AttainMesh v0.3 — Implementation prompt sets

This is an implementation playbook, not a replacement specification. The authoritative design is the repository's [AttainMesh v0.3 specification](../initial_specs/attainmesh-spec-v0.3.md). Follow its requirements and approved decisions. No application or kernel code is delivered by this playbook.

## How to execute a set

1. Work from the repository root. Read the specification, any applicable `AGENTS.md`, and [COMMON-PROMPT.md](COMMON-PROMPT.md).
2. Start a fresh coding session for the stage if convenient. Give the coding agent the common prompt and **one** numbered prompt from that stage. Paths are relative to the repository root; pointing the agent at the files is sufficient.
3. At the first prompt of each stage, ask the agent to present its contract, fixture and verification plan before implementing. Approve or resolve open questions. A prompt that encounters a new material ambiguity must stop for a decision rather than silently change the architecture.
4. Run prompts in their listed order. Review the actual checks and changes after each. Do not start the next prompt until the current increment is accepted; do not start the next mandatory stage until the current stage gate passes.
5. Record implementation decisions, commands/results, deviations and limitations in a living stage handoff (`STATUS.md` in that stage folder, created by the implementing agent), not by changing the specification silently. Preserve earlier tests and fixtures. If a restart is needed, give the next agent the common prompt, current prompt, handoff and code.
6. Stage 6 is entirely optional: choose individual features only if the core is accepted. Stage 7 depends on Stage 5, not on Stage 6.

Example kickoff for a coding agent:

> Read `docs/initial_specs/attainmesh-spec-v0.3.md`, `docs/impl/COMMON-PROMPT.md`, and `docs/impl/261220_01/01-contracts-and-decisions.md`. Follow the common and specific instructions. Begin with the requested preflight; do not implement subsequent increments.

## Folder map and verification milestones

The suffix is a zero-padded, uppercase two-digit radix-36 identifier, starting at 01 and increasing by 3 for each specification stage. All identifiers in this plan are also representable in the requested base-32-style range (no digit above M). These are folder identifiers, not the stage numbers themselves; the stage number remains the one in §11 of the spec.

| Spec stage | Set | Focus | Exit gate |
|---|---|---|---|
| 0 | [261220_01](261220_01/README.md) | Contracts and harness | Strict build/typecheck/tests; approved ABI/contract decisions; valid model and structured errors |
| 1 | [261220_04](261220_04/README.md) | Deterministic commercial VM | Fixed 18-register ABI, binary constants, scoped DAG execution, golden multi-world equivalence |
| 2 | [261220_07](261220_07/README.md) | Joinable tables and bindings | Imported golden model equals in-memory model; explicit lineage and stable mapping |
| 3 | [261220_0A](261220_0A/README.md) | Counterfactual policy VM | Immutable shared commercial worlds, policy-only differences, golden payout/accounting |
| 4 | [261220_0D](261220_0D/README.md) | Stochastic provider | Fixed/lognormal, theoretical checks, indexed reproducibility and CRN |
| 5 | [261220_0G](261220_0G/README.md) | Monte Carlo, reporting and replay | Bounded runner, cache/reuse, independent statistics, replay/export, observed benchmark |
| 6 (optional) | [261220_0J](261220_0J/README.md) | Independent enhancements | A separate test gate and approval for each selected feature |
| 7 | [261220_0M](261220_0M/README.md) | Local-first web MVP | Worker-backed end-to-end workflow, paired comparison, privacy and round-trip verification |

**Usable kernel:** completed Stages 0–5. Do not begin UI work or speculative acceleration before that milestone.

## Cross-stage reference checks

Use the exact §4.8 / §11.2 golden fixture across Stages 1–5 (synthetic currency and period). At fixed primitive attainments E1=0.50, E2=1.20, E3=1.00, quotas 100/200/100, the atomic revenue is 390; Team A attainment is 290/300 and overall attainment is 0.975. At the all-100% reference quota/revenue are 400 and payout is 36 (ratio 9%). With standard curve the test-world total payout is 35.15, exposure 0.05; disabling only Team A manager payout gives 29.55, exposure -5.55, paired payout/exposure delta -5.60 and revenue delta zero. Include at least two distinct worlds and a separate zero-revenue case.

The spec remains authoritative for the full worked R0 state, table schemas, curve breakpoints, statistical conventions, exceptional values, and stage gates. Do not substitute a prettier but different fixture.
