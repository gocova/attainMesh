# Prompt 01 · Broadcast fixed draws

Implement a compact representation for fixed generated columns. Start from the [shared plan and fixtures](README.md). Keep the existing generation operators, authored recipes, scope validation, and snapshot protocol.

## Implementation

- Audit generation, column access, projection, summaries, table preview, joins, concat, lookup, and replay for assumptions that every logical cell has dense backing. Use the existing column contract where it can express broadcast reads. Materialize at a consumer boundary that requires dense writable storage. Keep generic execution available for unsupported shapes.
- A source-independent fixed draw can carry one value and validity state with its logical row and world axes. A fixed draw whose bindings depend on ordinary row values can carry one value and validity state per row. Validate the recipe, referenced settings, required binding values, and axis before using the compact path. Keep world-varying bindings eligible for generic execution.
- Teach the initial eligible projection, arithmetic, summary, and preview consumers to read the compact representation. Avoid creating dense buffers solely to export a bounded page or summary. Respect current source ownership, row mappings, and view aliasing.
- Keep stochastic generation and seeding on the existing path for this stage. Measure it as a regression control.

## 100× benchmark gates

| Scope | Reference | Pass condition |
| --- | --- | --- |
| Fixed-draw kernel elapsed time | Fixture F static fixed draw through generation and the same eligible projection or streamed summary, with validated input axes in both variants | Median candidate time at most 1% of stage baseline. Materialize the same requested output on both sides of the timing boundary. Report row-bound fixed time separately. |
| Fixed-draw live backing memory | Peak allocated backing bytes attributable to draw values and validity, including storage used by the declared consumer | Candidate at most 1% of stage baseline. Include any dense fallback needed to satisfy the measured consumer. |
| Worker and browser path | Shared fixtures F and S | Record elapsed time and peak memory ratios independently. A 100× result requires the shared threshold for that full interval. |

Use a dense consumer case to quantify the materialization cost separately. Where the original dense path benefits from tiling, keep tiling active in the baseline.

## Exact replay checks

- Compare dense and broadcast results for every cell on a small fixture. Include constant zero, signed zero where representable, missing and invalid bindings, empty rows, row-bound values, and transforms that derive row mappings. Assert values, validity, warnings, and diagnostics independently of storage shape.
- Compare normal, batched, and tiled outputs and captured worker replay at the shared boundary worlds. Include an eligibility fallback with a world-varying input. Replay cloned or serialized snapshots after a global edit and formula revision.
- Exercise both eligible consumers and dense fallback consumers. Verify identical rendered preview cells and summaries, including generated buffers carried through unrelated formulas.
