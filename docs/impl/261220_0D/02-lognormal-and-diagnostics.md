# Stage 4 / Increment 02 — Implement first stochastic distribution with theoretical diagnostics

Apply `docs/impl/COMMON-PROMPT.md` and this prompt. Work from the repository root.

**Specification anchors:** §§7.3–7.4, 11.3.

## Task
Implement lognormal arithmetic mean m>0 and SD s>=0, decimal attainment. Derive sigma²=log1p((s/m)²), mu=ln(m)−sigma²/2, sigma=sqrt(sigma²) with robust range checks. Use indexed stream attainment_quantile and a documented/tested endpoint-safe inverse normal routine, or approved equivalent with versioned draw addressing. For s=0 return exactly m without unnecessary draw/exponentiation. Reject unrepresentable parameters or generated underflow/overflow/nonfinite/nonpositive values; no implicit truncation/clipping/redraw/bounds.
- Return theoretical mean/variance, median, quantiles for p∈(0,1) and threshold survival incl t<=0; degenerate diagnostics consistent with fixed m. Separate theoretical vs empirical. Avoid claiming lognormal models real behavior or exact population group/headcount shares.

## Acceptance
Independent formula check for m=1.10, s=0.20; reconstruct arithmetic moments from mu/sigma, evaluate known standard normal median/quantile points and theoretical threshold frequency. Degenerate m=.95,s=0 yields exact .95; invalid m,s, nonfinite and representability extremes, invalid p/endpoint conversion. Seeded sample at fixed size with predeclared tolerances: mean, variability, selected quantiles and threshold proportions checked against analytical expectation, binomial tolerance for shares. No mixture/correlation or fitting.

Stop after this increment. Follow the common prompt’s verification and handoff requirements.
