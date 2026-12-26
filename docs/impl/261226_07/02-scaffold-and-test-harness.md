# Stage 2 / Increment 02 — Complete portable kernel scaffold and test harness

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§2.3, 10, 11.1.

## Task
Reuse existing visual scaffold and accepted Set 07 target/ABI/tooling; no duplicate project or types. Implement the minimal project layout, TypeScript configs, public entry point, test harness and reproducible scripts. Keep production modules portable and independent from Node-specific test utilities or browser UI; avoid empty placeholder modules where not yet needed. Preserve existing package metadata and other files. Install only approved development/runtime dependencies; if unavailable report the blocker, do not fake checks.

- Create focused smoke tests for the core module and public import path; configure strict type checking for production and test code as appropriate.
- Define shared structured issue/error types with context (code/message and program/node/port/table/key/source/world when applicable), stable ID/unit types and safe numeric helpers as agreed. Do not implement later runtime behavior in stubs.
- Provide documented execution commands and fixture location.

## Acceptance
Run `npm run typecheck`, `npm test` and `npm run build` (or the approved equivalents); show zero failures and the actual exit statuses. Test error context and numeric/unit helpers that are introduced. Inspect the built kernel dependency direction; no UI, DOM, network or unneeded runtime deps. If a required command cannot run, stop and explain.


Keep strict TS host and isolated AssemblyScript/approved WASM source and compiler build; avoid treating the AS subset as ordinary tsc input. Separate compiler/dev dependencies from actual shipped runtime imports; justify runtime/allocator and bindings with common library strategy. Include actual debug/optimized WASM host tests, exact i64 codecs and no DOM/UI/network in kernel; native tests only if Rust later approved. Preserve visual build/tests and report module/host glue size.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
