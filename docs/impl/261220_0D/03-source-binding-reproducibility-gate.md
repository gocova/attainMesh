# Stage 4 / Increment 03 — Integrate providers into commercial world execution and prove invariance

Apply `docs/impl/COMMON-PROMPT.md` and this prompt. Work from the repository root.

**Specification anchors:** §§4.1, 4.9, 5.4, 7.1–7.4, 11.1–11.3, 14.3.

## Task
Connect resolved per-source profile/provider configs and stable bindings from Stage 2 to registry. Fill each independent source vector in simulation ID order, scatter to world-major R1 or documented equivalent without sampling dependent recipients/aggregate/component rows. Preserve validity. Run the same compiled commercial and policy VM paths for fixed and lognormal providers; publish only completed commercial worlds.
- Document profile override lineage and provider/stream versions, primitive vs evaluated metric distinction. No stochastic operations inside numerical VM or policy programs.
- Use golden fixed provider to reproduce previous results, and nondegenerate lognormal test with diverse sources/profiles. Compare direct one-world and several batch partitions, shuffled table/graph order and insertion of unrelated source with same IDs/profiles.

## Acceptance and stage gate
Exact primitive draw invariance for same source/world/profile/seed across reorder and batch partitions; changed seed alters nondegenerate draws. Different m/s under CRN use same underlying quantile, independent scenario mode distinct. Verify independent sources only valid in R1, dependent rows populated commercially, zero provider draws for policies, no mutation of config. Demonstrate empirical lognormal tests and all Stage 4 / §14.3 provider requirements, regressions and build. Obtain acceptance.

Stop after this increment. Follow the common prompt’s verification and handoff requirements.
