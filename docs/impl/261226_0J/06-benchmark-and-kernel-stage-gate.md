# Stage 6 / Increment 06 — Run the staged integration suite and observe performance

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§4.3, 4.9, 9–11, 14.3.

## Task
Complete end-to-end integration and a reproducible benchmark command under the approved toolchain. Construct a synthetic model with 40 independent contributors plus any necessary dependent/aggregate/component rows; run 50,000 worlds using lognormal and at least two compatible policies, declared seed, widths and retention strategy. Keep this a measured baseline, not optimization work.
- Record environment (Node/OS/CPU as available), seed/config, N, S, iteration count, retention mode, published slots, policy count, theoretical working-buffer bytes and estimated extras; measure actual elapsed time and observed memory (specify which measurement, e.g. process RSS/heap/ArrayBuffers). Do not equate working ABI bytes with total memory. Report unavailable measurements or failures. Test full-retained and bounded paths on feasible fixture; instrument reuse counts.
- Review trace/round-trip, all-reference and golden cases, zero ratios, fractional CVaR, paired alignment, cache invalidation, provider invariance, cancellation, full/summary equivalence and all prior gates. Run actual typecheck, test, integration, build and benchmark scripts as available; add missing required integration/benchmark scripts rather than claiming them.

## Acceptance and usable-kernel gate
Publish a requirement-to-evidence checklist against §11 Stages 2–6, §11.3 and §14.3 with exact command/results and limitations. No failed mandatory checks, incomplete run claimed complete, unmeasured latency or unsupported optimization claims. If 50,000×40 run cannot complete, report actual bottleneck and stop before acceptance. Obtain kernel milestone approval; Stage 7 required product extensions precede Stage 8 real integration; Stage 9 is optional.


Measure actual chosen numerical execution target (including boundary costs/managed memory, Node host and worker as feasible), preserve original 50,000×40 workload. No optimization claim from theoretical bytes. Usable core after this gate; Set 0M required product extensions before real UI release, Set 0S optional.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
