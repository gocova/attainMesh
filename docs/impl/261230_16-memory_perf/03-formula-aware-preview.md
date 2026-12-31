# Prompt 03 · Make world previews formula-aware

Start after [Prompt 02](02-capacity-reuse.md). Use [fixture P](README.md#baselines-and-fixtures). Restore page-local world preview for eligible lineages with formulas after generation. Preserve the authored operator order, visible column order, and revision identities. Use the existing preview planner, worker session, and table-page payload.

## Implementation

- Start at `prepareTablePreview` in `src/services/table-preview-execution.ts` and the session in `src/services/simulation-handler.ts`. Classify a stage by the values it reads, the row layout it needs, and whether off-page work can report diagnostics. Reuse the formula dependency and preparation logic for both legacy and versioned calculations. Ordinary formula inputs remain world-invariant even when their table carries generated columns.
- Prepare formulas against captured columns and settings. Compute world-invariant row values required by a sort, filter, later generator binding, or whole-table diagnostic once per snapshot and target. Keep row keys and final order independent of the requested world. Evaluate remaining eligible row-local work on the requested rows, keeping output columns in authored order. Retain checked full execution for plans whose layout or diagnostics require it.
- Keep the existing finite-draw proof for skipped rows. Preserve missing settings, invalid bindings, and failures on rows outside the requested page, including legacy overflow. Preserve formula laziness and warning counts at the scopes where the executor reports them. Test a formula whose result drives a later transform and a formula whose inputs are invalid only in a later page.
- Reuse prepared work across page and world changes within the same manifest and target. Invalidate derived state on target or manifest replacement, retain the original settings for captured replay, and bound retained tables and buffers. Preserve cancellation, stale-reply handling, preview payload limits, and release on close.
- Measure cold reply-to-grid latency separately in the browser. If the profile shows repeated grid initialization, measure reuse of the mounted grid as a separate change. Preserve focus, read-only behavior, headers, row counts, and the displayed world and page during updates.

## 100× benchmark gates

| Scope | Reference | Pass condition |
| --- | --- | --- |
| Warm worker elapsed time and peak backing | Fixture P, formula remains after generation, with the same world changes and page replies | Report both ratios independently. A 100× gate passes at 1% of the corresponding stage baseline. Record page-sized versus full-table draw work and peak retained session capacity. |
| Cold worker and rendered preview | First completed preview, draft preview after a global edit, and captured replay in the same lineage | Include manifest setup, planning, invariant row preparation, sampling, page construction, and rendering in the corresponding intervals. Report request-to-reply, reply-to-render, and event-to-verified DOM. |
| Full browser journey | Shared [browser journey](README.md#baselines-and-fixtures) | Report cumulative elapsed time and footprint. Keep the formula-before-generation control and any renderer optimization separate from the primary comparison. |

## Exact replay checks

- Compare the eligible page path with full execution at the same world and page. Check first, middle, and short final pages, zero rows, stable values and validity, generated values, row identities, column order, and total row count. Include a world change, page change within the same world, and captured replay after a global edit and formula revision.
- Cover a formula-dependent sort or filter across page boundaries, a later generator bound to a formula result, and a legitimate fallback. Compare warnings and errors for skipped rows with unified execution at the relevant diagnostic scope.
- Exercise superseded requests, reopen after close, manifest replacement, and a target change. Verify that earlier captured pages remain reproducible and the rendered grid updates to the correct world and page.
