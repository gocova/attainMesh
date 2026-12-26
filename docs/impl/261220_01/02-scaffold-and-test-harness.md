# Stage 0 / Increment 02 — Establish strict kernel scaffolding and test commands

Apply `docs/impl/COMMON-PROMPT.md` and this prompt. Work from the repository root.

**Specification anchors:** §§2.3, 10, 11.1.

## Task
Use the accepted Stage 0 contract and tooling choices. Implement the minimal project layout, TypeScript configs, public entry point, test harness and reproducible scripts. Keep production modules portable and independent from Node-specific test utilities or browser UI; avoid empty placeholder modules where not yet needed. Preserve existing package metadata and other files. Install only approved development/runtime dependencies; if unavailable report the blocker, do not fake checks.

- Create focused smoke tests for the core module and public import path; configure strict type checking for production and test code as appropriate.
- Define shared structured issue/error types with context (code/message and program/node/port/table/key/source/world when applicable), stable ID/unit types and safe numeric helpers as agreed. Do not implement later runtime behavior in stubs.
- Provide documented execution commands and fixture location.

## Acceptance
Run `npm run typecheck`, `npm test` and `npm run build` (or the approved equivalents); show zero failures and the actual exit statuses. Test error context and numeric/unit helpers that are introduced. Inspect the built kernel dependency direction; no UI, DOM, network or unneeded runtime deps. If a required command cannot run, stop and explain.

Stop after this increment. Follow the common prompt’s verification and handoff requirements.
