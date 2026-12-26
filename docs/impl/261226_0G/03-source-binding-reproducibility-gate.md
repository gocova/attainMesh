# Stage 5 / Increment 03 — Integrate providers into commercial world execution and prove invariance

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§4.1, 4.9, 5.4, 7.1–7.4, 11.1–11.3, 14.3.

## Task
Connect resolved per-source profile/provider configs and stable bindings from Stage 3 to registry. Fill each independent source vector in simulation ID order, scatter to world-major R1 or documented equivalent without sampling dependent recipients/aggregate/component rows. Preserve validity. Run the same compiled commercial and policy VM paths for fixed and lognormal providers; publish only completed commercial worlds.
- Document profile override lineage and provider/stream versions, primitive vs evaluated metric distinction. No stochastic operations inside numerical VM or policy programs.
- Use golden fixed provider to reproduce previous results, and nondegenerate lognormal test with diverse sources/profiles. Compare direct one-world and several batch partitions, shuffled table/graph order and insertion of unrelated source with same IDs/profiles.

## Acceptance and stage gate
Exact primitive draw invariance for same source/world/profile/seed across reorder and batch partitions; changed seed alters nondegenerate draws. Different m/s under CRN use same underlying quantile, independent scenario mode distinct. Verify independent sources only valid in R1, dependent rows populated commercially, zero provider draws for policies, no mutation of config. Demonstrate empirical lognormal tests and all Stage 5 / §14.3 provider requirements, regressions and build. Obtain acceptance.


Use real selected VM target on original golden; no sampling of dependent entities. Bind resolved provider asset references without requiring advanced router yet. Keep stream/address version and lineage.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
