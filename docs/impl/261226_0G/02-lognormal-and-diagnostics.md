# Stage 5 / Increment 02 — Implement first stochastic distribution with theoretical diagnostics

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§7.3–7.4, 11.3.

## Task
Implement lognormal arithmetic mean m>0 and SD s>=0, decimal attainment. Derive sigma²=log1p((s/m)²), mu=ln(m)−sigma²/2, sigma=sqrt(sigma²) with robust range checks. Use indexed stream attainment_quantile and a documented/tested endpoint-safe inverse normal routine, or approved equivalent with versioned draw addressing. For s=0 return exactly m without unnecessary draw/exponentiation. Reject unrepresentable parameters or generated underflow/overflow/nonfinite/nonpositive values; no implicit truncation/clipping/redraw/bounds.
- Return theoretical mean/variance, median, quantiles for p∈(0,1) and threshold survival incl t<=0; degenerate diagnostics consistent with fixed m. Separate theoretical vs empirical. Avoid claiming lognormal models real behavior or exact population group/headcount shares.

## Acceptance
Independent formula check for m=1.10, s=0.20; reconstruct arithmetic moments from mu/sigma, evaluate known standard normal median/quantile points and theoretical threshold frequency. Degenerate m=.95,s=0 yields exact .95; invalid m,s, nonfinite and representability extremes, invalid p/endpoint conversion. Seeded sample at fixed size with predeclared tolerances: mean, variability, selected quantiles and threshold proportions checked against analytical expectation, binomial tolerance for shares. No mixture/correlation or fitting.


Use vetted deterministic numerical functions where appropriate (jStat subset or better alternative after license/dependency and accuracy checks). No random sampling function with hidden RNG; test quantile endpoints and extreme parameters. Preserve lognormal unchanged.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
