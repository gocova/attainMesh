# Architecture audit and implementation prompts

The goal is to shorten the path from a new operator idea to a working feature, with Node tests for behavior that does not need the browser. This package covers applying a cell batch, updating an existing join, and previewing a generated-column table.

## Read and use

- [Audit and dependency rules](audit.md) traces the three flows, identifies duplicated work and implicit contracts, and maps findings to the four architecture priorities.
- [Operator conformance](operator-conformance.md) defines the proposed registry-driven Node suite and fixtures.
- [Prompt 1. Workspace actions](01-workspace-actions.md) extracts and tests the cell-batch flow and run invalidation. See its [progress and completion ledger](01-progress.md).
- [Prompt 2. Revision history and compilation](02-revision-history-and-compilation.md) gives joins and other edits a shared authoring execution step and separates authored data from the runtime plan.
- [Prompt 3. Worker boundary](03-worker-boundary.md) moves generated-table preview policy and worker request handling behind injectable interfaces.
- [Prompt 4. Operator extension and conformance](04-operator-extension-and-conformance.md) makes the registry suite mandatory and reduces the number of places an operator author must touch.

Use the prompts in order. Prompt 1 starts with direct workspace and cell-edit regression tests. Prompt 2 locks in join behavior and starts enforcing model-to-runtime dependencies. Prompt 3 expands the generated-preview tests across the application and worker boundary. Prompt 4 makes the common suite registry-wide. Add the dependency checks incrementally as each boundary moves.

The audit used the live paths at commit `8affe83` and inspected the existing untracked [cell-batch helper](../../../src/application/cell-batch.ts) and [simulation-run helper](../../../src/application/simulation-run.ts). Neither helper was imported by the live app at review time. Recheck their status before implementation and reuse compatible work in progress. The audit ran TypeScript checking and 94 Node tests successfully. It did not run Playwright or change application or test code.
