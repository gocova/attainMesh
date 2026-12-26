# Stage 6 — Optional independent enhancements

**Entry:** Stage 5 kernel accepted. Each feature requires separately approved scope, contracts, baseline tests and feature gate. Stage 7 does not depend on these.

**Exit gate:** Only selected modules are implemented, independently tested against reference semantics. Unselected prompts remain deferred without blocking UI.

Read [the common prompt](../COMMON-PROMPT.md) and [the specification](../../initial_specs/attainmesh-spec-v0.3.md). Each selected prompt is optional; follow its feature-specific prerequisites and acceptance gate.

| Order | Prompt | Objective |
|---:|---|---|
| 01 | [01-three-group-mixture.md](01-three-group-mixture.md) | Optional pluggable three-group mixture distribution |
| 02 | [02-hierarchical-correlation.md](02-hierarchical-correlation.md) | Optional hierarchical correlated latent shocks |
| 03 | [03-alternative-providers.md](03-alternative-providers.md) | Optional alternative distribution/fitted provider contracts |
| 04 | [04-statistical-shrinkage.md](04-statistical-shrinkage.md) | Optional estimation and shrinkage of input assumptions |
| 05 | [05-richer-payout-policies.md](05-richer-payout-policies.md) | Optional explicit threshold/cliff or other deterministic policy operator |
| 06 | [06-factor-matrix-acceleration.md](06-factor-matrix-acceleration.md) | Optional linear target-budget factor shortcut |
| 07 | [07-grouped-aggregation-optimization.md](07-grouped-aggregation-optimization.md) | Optional grouped indexed aggregation with baseline equivalence |
| 08 | [08-jensen-and-sensitivity.md](08-jensen-and-sensitivity.md) | Optional dispersion and sensitivity diagnostics |
