# Stage 6 / Increment 06 — Optional linear target-budget factor shortcut

Apply `docs/impl/COMMON-PROMPT.md` and this prompt. Work from the repository root.

**Specification anchors:** §§6.5, 11.4.

## Feature preflight
Show measured Stage 5 workload motivating this optional optimization. Approve scope limited to fixed metrics/factors/component identities/eligibility and varied target amounts; VM remains reference.

## Task
Compute F[component,world], zero for disabled components; W plan budget rows, result P_all=W×F. Preserve stable component/world alignment, explicit units, bounds, numerical precision and memory budgeting. Only reuse factors when commercial snapshot, curves, metric weights, eligibility and interactions identical; invalidate if any factor-affecting input changes. Separate exact shortcut from approximate algorithms; no general optimizer.
## Acceptance
Compare multiple distinct target vectors with independent VM execution over same worlds within documented tolerance; zero weights, disabled components, invalid mappings, changed curves/metric/eligibility invalidation; prove unchanged commercial worlds. Measure actual timing/memory against baseline before claiming improvement. Keep fallback VM available.

Stop after this increment. Follow the common prompt’s verification and handoff requirements.
