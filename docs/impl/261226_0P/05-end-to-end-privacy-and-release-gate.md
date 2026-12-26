# Stage 8 / Increment 05 — Verify full client-only workflow and MVP gate

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§1, 10, 11.1, 12–13.

## Task
Run the application in a supported local browser and exercise actual user workflow: import synthetic roster/tables → validate → join/bind → compile commercial/policy → generate worlds → evaluate policies → compare → inspect trace → export → re-import. Use canonical golden fixture with at least two distinct worlds and one lognormal run. Test meaningful UI paths, accessible labels, layout and worker run/cancel/progress.
- Inspect network from app launch through all data import, run, edits and export paths; static asset load allowed, no roster/config sensitive data/results transmission or third-party telemetry. Test deletion of optional local data and clear UI feedback. State privacy verification scope, not a security audit.
- Check kernel regression suite and actual frontend build/test/integration commands. Provide small usage README with run/build instructions, synthetic demo, expected baseline/delta, no-upload architecture, retention and memory limits, known limitations. Do not publish/deploy without explicit user authorization.
## Acceptance and stage gate
Demonstrate pairwise pool edit leaves every commercial value unchanged, correct paired delta; round-trip exact results/tolerance, cancellation/failed run never shown complete; browser network inspection shows no roster/values/config/results transmitted. Report actual observed logs/screens or test evidence, supported environments, unresolved bugs, and §11 Stage 8 gates. Obtain final MVP acceptance only when mandatory checks pass.


Actual browser tests of complete Quick and flexible synthetic commercial model, including modifying roles, grouping, weights, quota and continuation; confirm ability to define rules in tool, not approval of real rules. Verify old golden and new independent test values, browser worker responsiveness/cancel/replay, network inspection, build/typecheck/test/benchmark actual evidence. User accepts real product; no optional Set 0S dependency, no XLSX parser.

At MVP gate run the §12.1 real production lightweight measurements on agreed test device/browser and fixtures: cold Quick ≤100 KiB gzip JS, complete distinct reachable JS chunks ≤250 KiB gzip (including worker/host glue), WASM, CSS and assets reported separately; graph/router 60 FPS target, representative table editing, worker progress/cancel and memory. Compare Set 01/04 baselines; report actual raw/gzip/chunk path, frame-time/FPS distributions, workload and timing/memory with environment. Resolve significant regressions or obtain explicit exception approval; no fabricated results. Preserve original kernel benchmark and real privacy/functional gates.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
