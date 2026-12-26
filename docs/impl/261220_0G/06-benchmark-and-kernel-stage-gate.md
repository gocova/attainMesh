# Stage 5 / Increment 06 — Run the staged integration suite and observe performance

Apply `docs/impl/COMMON-PROMPT.md` and this prompt. Work from the repository root.

**Specification anchors:** §§4.3, 4.9, 9–11, 14.3.

## Task
Complete end-to-end integration and a reproducible benchmark command under the approved toolchain. Construct a synthetic model with 40 independent contributors plus any necessary dependent/aggregate/component rows; run 50,000 worlds using lognormal and at least two compatible policies, declared seed, widths and retention strategy. Keep this a measured baseline, not optimization work.
- Record environment (Node/OS/CPU as available), seed/config, N, S, iteration count, retention mode, published slots, policy count, theoretical working-buffer bytes and estimated extras; measure actual elapsed time and observed memory (specify which measurement, e.g. process RSS/heap/ArrayBuffers). Do not equate working ABI bytes with total memory. Report unavailable measurements or failures. Test full-retained and bounded paths on feasible fixture; instrument reuse counts.
- Review trace/round-trip, all-reference and golden cases, zero ratios, fractional CVaR, paired alignment, cache invalidation, provider invariance, cancellation, full/summary equivalence and all prior gates. Run actual typecheck, test, integration, build and benchmark scripts as available; add missing required integration/benchmark scripts rather than claiming them.

## Acceptance and usable-kernel gate
Publish a requirement-to-evidence checklist against §11 Stages 0–5, §11.3 and §14.3 with exact command/results and limitations. No failed mandatory checks, incomplete run claimed complete, unmeasured latency or unsupported optimization claims. If 50,000×40 run cannot complete, report actual bottleneck and stop before acceptance. Obtain kernel milestone approval; Stage 6 is optional and Stage 7 may start without it.

Stop after this increment. Follow the common prompt’s verification and handoff requirements.
