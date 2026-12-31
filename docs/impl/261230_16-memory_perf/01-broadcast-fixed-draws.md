# Prompt 01 · Broadcast fixed draws

Remove per-world sampling work for fixed generated columns. Start from the [shared plan and fixtures](README.md). Keep the existing generation operators, authored recipes, scope validation, and snapshot protocol.

## Implementation

- Start with a dense fast path in the existing generation operators. Resolve and validate fixed recipes and bindings, then bulk-fill the values and validity for a source-independent fixed draw. For row-bound fixed values, resolve each row once and reuse that row vector across worlds. Keep existing row and world validation, including diagnostics for invalid bindings and the empty-world shape pass. Measure this checkpoint before introducing compact storage.
- Audit `ColumnView`, `columnOffset`, and direct buffer readers across generation, projection, arithmetic, summaries, table preview, joins, concat, lookup, and replay. Share a storage-aware read contract. Preserve logical row and world axes, row mappings, and world-varying schema metadata across compact views and materialization. Keep unsupported consumers on checked dense inputs.
- For compact storage, a source-independent fixed draw carries one value and validity state. A fixed draw bound to ordinary inputs carries a value and validity state per physical row. Materialize logical order and validity at the boundary of a consumer that requires dense storage. Keep world-varying bindings and other unsupported recipes on generic execution.
- Teach the initial eligible projection, arithmetic, summary, and preview consumers to read the compact representation. Avoid creating dense buffers solely to export a bounded page or summary. Respect current source ownership, row mappings, and view aliasing.
- Keep seeded stochastic output as a regression control. If profiling after the fixed fast path still shows recurring world-key preparation in the stochastic loop, benchmark reuse of validated, encoded world keys once per batch in a separate checkpoint. Keep the exact seed and stream encoding, reuse across eligible samplers, and cover the short final batch. Report this separately from the fixed-draw gains.

## 100× benchmark gates

| Scope | Reference | Pass condition |
| --- | --- | --- |
| Dense fixed producer checkpoint | Fixture F with the same dense values and validity on both sides | Report elapsed time and peak backing bytes from validated inputs to complete dense output. |
| Fixed-draw kernel elapsed time | Fixture F static fixed draw through generation and the same eligible projection or streamed summary, with validated input axes in both variants | Median candidate time at most 1% of stage baseline. Materialize the same requested output on both sides of the timing boundary. Report row-bound fixed time separately. |
| Fixed-draw live backing memory | Peak allocated backing bytes attributable to draw values and validity, including storage used by the declared consumer | Candidate at most 1% of stage baseline. Include any dense fallback needed to satisfy the measured consumer. |
| Worker and browser path | Shared fixtures F and S | Record elapsed time and peak memory ratios independently. A 100× result requires the shared threshold for that full interval. |

Use a dense consumer case to quantify the materialization cost separately. Where the original dense path benefits from tiling, keep tiling active in the baseline.

## Exact replay checks

- Compare dense and broadcast results for every cell on a small fixture. Include zero, signed zero where representable, missing and invalid bindings, empty rows and worlds, varying row-bound values, inherited validity, and transforms that duplicate, remove, or reorder rows. Assert values, validity, warnings, and diagnostics independently of storage shape.
- Compare normal, batched, and tiled outputs and captured worker replay at the shared boundary worlds. Include an eligibility fallback with a world-varying input. Replay cloned or serialized snapshots after a global edit and formula revision.
- Exercise both eligible consumers and dense fallback consumers with shared outputs. Verify identical rendered preview cells and summaries, including generated buffers carried through unrelated formulas. A formula reference to a world-varying column remains invalid when the draw has compact storage.
