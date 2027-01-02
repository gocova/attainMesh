# Implementation tracker

This tracks prepared and executed prompts for the AttainMesh [v0.5 roadmap](impl/README-261227.md) and [v0.4 implementation plan](impl/README-261226.md). Use the linked stage ledgers for decisions, reproducible commands and gate evidence.

## v0.5 · Set 270101_0f · General improvements

**Status** — Prompt 01 is implemented and independently reviewed in the working tree. Prompts 02–04 are pending.

| Prompt | Planned change |
| --- | --- |
| [01. Node badges, Inspector header, and graph input picking](impl/270101_0f-general_improvements/01-node-identity-and-inspector.md) | Implemented. Shared project-wide numbers, non-teal badges, folded sticky Inspector headers, and **Pick from graph** for revision and program inputs. |
| [02. Node removal and consumer repair](impl/270101_0f-general_improvements/02-node-removal-and-repair.md) | Start with confirmed deletion of unused nodes. Follow with single-node removal that highlights disconnected consumers until repair. |
| [03. New table, CSV replacement, and world preview removal](impl/270101_0f-general_improvements/03-table-workflows.md) | Create sized tables in the Inspector, replace sources only when all affected live branches can refresh, and retire the dedicated preview while preserving active draw, simulation, and replay. |
| [04. Operator improvements](impl/270101_0f-general_improvements/04-operators.md) | Add generated-value display precision, formula concatenation, text Contains, and a sortable Select columns Inspector. |

- Prompt 01 stored `nodeNumbering { next, numbers }` as project display metadata with deterministic legacy backfill (table lineage nodes then program nodes) and non-reusing allocation. Badges and accessible names include `#N`; revision and program options show numbered labels; the shared sticky header adds `Inspector:` and `Close` for informational views; **Pick from graph** reveals the canvas and updates local drafts with compatibility, cycle, and multiple-port handling.
- Review fixed graph picking for saved joins. It excludes the join's own output and downstream revisions, preserves the current match rules on reselect, and allows panning the background. The ordinary picker still supports creating a separate branch. The multi-output unit test now calls the same port selector as the Inspector. Operator guidance and action descriptions were preserved. No test-only production paths remained after review.
- Independent verification passed typecheck, build, 40 affected Node tests, 41 affected Chromium tests, and the browser measurement journey through captured replay. The repeated workspace control showed overlapping timing ranges with slightly higher median times. The 100× speed and whole-browser memory objectives remain open, and interactive multi-output selection remains unverified in Chromium. [Stage ledger](impl/270101_0f-general_improvements/STATUS.md) and [Prompt 01 review evidence](impl/270101_0f-general_improvements/01-progress.md#independent-review).
- Follow-up gives every **Pick from graph** dropdown the same selection synchronization. Chromium coverage checks manual switching after graph picks across table operators and program inputs, including both fields in Join and Concat. [Revision picker follow-up](impl/270101_0f-general_improvements/01-progress.md#revision-picker-follow-up).

Compare surviving workflows against the stage-start baseline and preserve demonstrated fixture gains. The 100× speed and whole-browser memory objectives remain open. [Stage plan and performance gates](impl/270101_0f-general_improvements/README.md#speed-and-memory-gates)

## v0.5 · Set 270101_0b · Formula authoring and Inspector consistency

**Status** — Prompt 01 is committed in `f113584`, Prompt 02 in `fc7cfce`, Prompt 03 in `00eeddf`, and Prompt 04 is implemented and independently reviewed in the working tree.

**Sources** — [Prompt 01, reuse formula pickers and clarify guided editing](impl/270101_0b/01-shared-formula-pickers.md) · [Prompt 02, simplify Text and Undo](impl/270101_0b/02-text-and-undo.md) · [Prompt 03, align editable Inspector headers](impl/270101_0b/03-inspector-headers.md) · [Prompt 04, distinguish JSON editors in the toolbar rail](impl/270101_0b/04-json-operator-rail.md).

- Shared input and operation pickers support inside-out and outside-in authoring. Both paths saved `([Revenue] - [Cost]) / [Units]` and produced `20`, `20`, and null. Operation previews show which inputs survive. Right-edge results keep their type and warnings, and routine guidance no longer repeats the result.
- Review fixed source-picker focus, preservation of a cutoff during a source change, and compatibility guidance for unfinished currency conversions. The production diff contains no test-only code. Tests cover persisted values, cancellation, keyboard and emulated touch, narrow layout and captured replay.
- Typecheck, build, 23 focused unit tests and all 50 Chromium cases passed across the suite run and touch rerun. Against `aef1523`, P-primary matched every serialized page reply, with 26.1× faster warm requests and 100× smaller page draw backing. These are existing preview-path gains. Picker speed, total browser memory and the 100× elapsed gate remain unverified by this prompt.

**Prompt 02** — One pencil becomes **Done** while editing formula text. The formula actions menu offers **Discard text changes** when the session differs from its entry state. The visible Undo and overflow Redo follow the active editor. Done adds one draft undo entry for a changed session. Invalid text keeps the editor open, focuses diagnostics, and preserves the current preview.

- Review restored native Undo for the column name, made menu paste undoable within the text session, fixed both Redo shortcuts across platforms, and restored focus to selected cutoffs. Final Apply validates and saves an open text session without first changing draft history.
- Typecheck, build, 23 focused unit tests and 47 Chromium cases passed, including captured replay and a targeted rerun for cutoff focus and keyboard activation. CodeMirror remains lazy. P-primary matched the frozen page replies with 27.9× faster warm requests and 100× smaller page draw backing against `aef1523`. The benchmark does not measure editor speed or total browser memory.

**Prompt 03** — Calculated column and Generate column now share the sticky **Cancel | Title | Apply** header. Generator settings gives the asset, variable bindings and selected source override independent headers, feedback, and save and cancel behavior. Plain local signals preserve pending edits across unrelated commits.

- The review restored the Calculated column icon, located missing-name validation on the Generate column field with keyboard focus, and gave stacked Generator settings the same height limit as other editor panels. Formula Text and Undo, immediate generator assignment, redraw, and existing editor entry points were exercised or checked against the source.
- Typecheck, build, and 31 affected Chromium cases passed. The cases cover sticky headers, keyboard order, validation, independent drafts, saving and reopening, and captured replay. The preview benchmark matched the frozen page replies with 29.3× faster warm requests and 100× smaller page draw backing against `aef1523`. The backing reduction predates this prompt. Header speed and total browser memory were outside the measurement.

**Prompt 04** — A leading-edge bar marks the 25 of 42 operators that open the Program Inspector. A darker background marks the 17 operators that open an editable JSON field. Eleven show both cues. The tooltip and accessible description identify the applicable cues, and the creation route determines which cues each button shows.

- The review restored default JSON visibility in the program Inspector for legacy table nodes, while keeping the rail classification based on new drafts. The keyboard outline has greater contrast against both rail backgrounds. Tests check the editor each operator opens, actual icon and focus contrast, saved JSON values, Apply and Cancel, and typed and JSON input-selection handoffs.
- Typecheck, build, three focused unit tests and 12 affected Chromium cases passed after adding the Program Inspector cue. P-primary matched the frozen page replies with 27.0× faster warm requests and 100× smaller page draw backing against `aef1523`. That backing reduction predates this prompt. Toolbar speed and total browser memory were outside the measurement.

**Evidence** — [Stage ledger](impl/270101_0b/STATUS.md), [Prompt 01 independent review](impl/270101_0b/01-progress.md#independent-review), [Prompt 02 independent review](impl/270101_0b/02-progress.md#independent-review), [Prompt 03 independent review](impl/270101_0b/03-progress.md#independent-review), and [Prompt 04 review and Program Inspector follow-up](impl/270101_0b/04-progress.md#program-inspector-marker).

| Prompt | Planned change |
| --- | --- |
| [01. Reuse formula pickers and clarify guided editing](impl/270101_0b/01-shared-formula-pickers.md) | Share input and operation pickers. Keep a selected value or formula as the first input. Clarify selection and row previews. |
| [02. Simplify Text and Undo](impl/270101_0b/02-text-and-undo.md) | Implemented. Use one text entry control and one contextual Undo while preserving session and draft history. |
| [03. Align editable Inspector headers](impl/270101_0b/03-inspector-headers.md) | Implemented. Use the shared sticky header for editable drafts and preserve current Inspector entry points. |
| [04. Distinguish JSON editors in the toolbar rail](impl/270101_0b/04-json-operator-rail.md) | Implemented. Use a darker rail button for the current JSON authoring flows and keep their existing destinations. |

## v0.5 · Set 270101_07 · Prompt 01

**Status** — Prompt 01 implemented, independently reviewed, and committed in `398c1ee`.

**Source** — [Implement a unified formula editing flow](impl/270101_07-formula_editor_improvements/01-unified-formula-editor.md).

- Unified formula selection across the full canvas and structured controls. Added exact grouping highlights, independent hover, keyboard and touch navigation, and preserved open branches.
- Added explicit value-source changes, unfinished inputs, operation previews, retained-child removal and visible undo. Unfinished inputs block saving, and a Text-mode attempt offers a shortcut to the first unfinished input.
- Made Text editing a local session. Each session starts with fresh undo history, Apply text commits one shared history step, and invalid text stays editable. Column-name validation sits at the field. Generator parameters remain in the Inspector.
- Typecheck, production build, 23 affected unit tests and 54 affected Chromium tests passed. The 100× figure applies to page draw backing on one preview fixture. A 100× speed or total-memory gain remains unverified. [Review ledger and performance evidence](impl/270101_07-formula_editor_improvements/01-progress.md)

## v0.5 · Set 270101_03 · Prompt 04

**Status** — Implemented and independently reviewed in the working tree.

**Source** — [Resize the Inspector](impl/270101_03-relaxed_arithmetic/04-inspector-resize.md).

- Added a desktop separator with captured pointer drag, keyboard resizing, visible focus and accessible width values. The workspace remembers the chosen width across Inspector content changes and collapse and reopen. The stacked layout removes the handle from the tab order, and the node/table height divider retains its own split.
- Review corrected the width cap to account for space occupied by the project tree and operator palette. At 1280 px with the tree open, the Inspector caps at 350 px and leaves 520 px for the editors. The browser journey checks that constraint, keyboard navigation, draft and selection preservation, and the committed formula result. The production diff contains no test-only code. [Prompt 04 review](impl/270101_03-relaxed_arithmetic/04-progress.md)
- Typecheck, production build, 56 affected Chromium tests and `git diff --check` passed. [Verification commands](impl/270101_03-relaxed_arithmetic/04-progress.md#verification)
- The Inspector’s 360 px default comes from TypeScript through `--inspector-width`. CSS retains the 8 px divider and 960 px stacking breakpoint. The production build and focused Inspector browser test passed after removing the duplicate CSS fallback.
- The 100× full-path speed and whole-browser memory targets remain open. This prompt changes workspace layout, and the review collected no comparative timing or browser memory measurements. [Performance evidence](impl/270101_03-relaxed_arithmetic/04-progress.md#performance-evidence)

## v0.5 · Set 270101_03 · Prompt 03

**Status** — Implemented and independently reviewed, then committed in `c6fd58f`.

**Source** — [Add Group by minimum and maximum](impl/270101_03-relaxed_arithmetic/03-group-by-extrema.md).

- Added Minimum and Maximum to both Group by editors with shared labels and numeric measure eligibility. Both preserve ratio or money type and currency, skip null inputs, and return null for an all-null group. Evaluation uses the existing single pass over `Map` buckets.
- Review aligned signed-zero ties with formula extrema and reused the existing numeric accumulator. The browser test now reopens the saved Inspector node and verifies both complete CSV exports. Group by conformance and lineage replay also cover extrema. The production diff contains no test-only code.
- Typecheck, production build, 10 affected Node tests, five affected Chromium tests, and `git diff --check` passed. [Prompt 03 review and commands](impl/270101_03-relaxed_arithmetic/03-progress.md#independent-review)
- The 100,000-row Group by control measured 28.25 → 28.42 ms with overlapping peak RSS ranges. The nine-aggregate extrema workload measured 33.15 ms. Simulation Fixture A retained its existing 147.0× reduction in peak charged backing against `aef1523`. The 100× full-path speed and whole-browser memory targets remain open. [Performance comparison](impl/270101_03-relaxed_arithmetic/03-progress.md#comparative-performance)

## v0.5 · Set 270101_03 · Prompt 02

**Status** — Implemented and independently reviewed, then committed in `a9952a7`.

**Source** — [Add explicit currency conversion and group formula choices](impl/270101_03-relaxed_arithmetic/02-convert-and-operator-choices.md).

- Added `CONVERT(amount, rate, "EUR")` in Structured and Text. It multiplies a money amount by a ratio rate, returns money in the fixed target currency, propagates nulls, and preserves warnings and dependencies through preview, simulation, and captured replay.
- The searchable chooser, Wrap menu, and formula help share five accessible operation groups. The review fixed keyboard order and focus, preserved nested operands during wrapping, and filtered Text reference completion by conversion argument type. The production diff contains no test-only code.
- Typecheck, production build, diff checks, 82 affected Node tests, and 47 affected Chromium tests passed. Coverage includes fixed, global, and column rates in both editors, saved formulas, incompatible currencies, generated rates across two worlds and batch sizes, and replay after a draft global changes. [Prompt 02 review and commands](impl/270101_03-relaxed_arithmetic/02-progress.md#independent-review)
- The 10,000-row × 8-world control was 21.74 ms median before and after Prompt 02. The equivalent conversion workload was 20.14 ms, with 2,160,000 B tracked peak backing in all three cases. Fixture A retained its 147.0× lower peak charged backing against `aef1523`. The 100× full-path speed and whole-browser memory targets remain open. [Performance comparison](impl/270101_03-relaxed_arithmetic/02-progress.md#comparative-performance)

## v0.5 · Set 270101_03 · Prompt 01

**Status** — Implemented and independently reviewed, then committed in `ebb6afb`.

**Source** — [Relax arithmetic and add formula extrema](impl/270101_03-relaxed_arithmetic/01-arithmetic-and-extrema.md).

- Calculated formulas, legacy validation, and editor guidance share `calculationUnit`. Mixed ratio and money support all four arithmetic operations. Money divided by ratio returns money. Ratio divided by money and same-currency money divided by money return ratios. Cross-currency money remains invalid.
- Added binary `MIN` and `MAX` for matching numeric types and currencies. Structured and Text support nested extrema, compatibility-aware completion, tracing, and canonical copy and paste. General columnar operators retain `arithmeticUnit`.
- The review aligned Text completion and Structured wrapping with formula validation and exercised the Attainment → Amplified chain through the Structured controls. Batched and single-world execution matched values, units, nulls, and warning attribution before worker summarization. The production diff contains no test-only code.
- Typecheck, production build, diff check, 129 affected Node tests, and 51 affected Chromium tests passed.
- The 10,000-row × 8-world benchmark measured 21.51 → 21.31 ms median and 2,160,000 B tracked peak on both builds. Fixture A retained its 147.0× charged-peak backing reduction against `aef1523`. The 100× full-path speed and whole-browser memory targets remain open. [Prompt 01 review and reproduction](impl/270101_03-relaxed_arithmetic/01-progress.md#independent-review)

## Current simulation performance review

**Status** — Benchmarked against frozen cumulative baseline `aef1523`; the 100× full-path speed and whole-browser memory targets remain open.

- Streamed Fixture A retained its 147.0× reduction in tracked peak backing, but its warm handler was 14.505 ms versus 14.109 ms cumulative and 12.319 ms at the stage baseline. A direct scratch-read change improved cold time against the incoming commit; warm timings overlap and the stage-baseline warm regression remains.
- Dense Fixture S retained a 787.5× reduction in cumulative scratch allocation, but only a 1.99× peak reduction and no 100× speed gain. Formula preview P was 28.5× faster warm and used 100× less page-draw backing; total retained heap did not fall comparably.
- On an indicative 230-row browser journey, current elapsed and sampled peak footprint were 12.3% and 3.6% higher than baseline. Formula editor workflows differ, so this does not isolate the cause. Typecheck, build, 47 affected Node tests, 11 browser tests, and fixture replay checks passed. [Methods, ranges, limitations, and reproduction](impl/261230_16-memory_perf/current-performance-review.md).

## v0.5 · Set 261231_07 · Prompt 03

**Status** — Implemented and independently reviewed in the working tree; uncommitted.

**Source** — [Add just-in-time guidance and accessibility](impl/261231_07-formula_editor_ui/03-inline-guidance-and-accessibility.md).

- Focused tokens now show type-aware guidance with allowed input, inferred type/currency, and selected-row preview value; empty inputs and focused controls get matching placeholders.
- The operator chooser is a searchable teaching menu with symbols, plain-language names, examples, and disabled incompatibility reasons. Completion lists filter by focused-slot compatibility and keep existing incompatible references visible.
- Diagnostics now name the offending reference/value, add concrete corrections, and retain character spans; Text mode maps prepare diagnostics to their expression nodes.
- A single `?` help button opens a dismissible panel with the full keyboard map, reference syntax, operator examples, and preview/current-row debugging; Escape/Close restore focus to the formula line.
- Focus restoration, `:focus-visible` styles, status/alert announcements, and narrow-width long-label/deep-nesting layout checks were added.
- The implementation reported 266 Node tests and 49 affected Chromium tests (including captured replay). Review fixed stale Text diagnostic context and misleading unit advice; typecheck, build, 5 affected unit tests and 8 affected Chromium tests passed. Keyboard-only preview-row selection remains unverified. Cold JS gzip remains 129,200 B; the lazy CodeMirror chunk is 104,494 B gzip (`cold: false`). The previous Fixture A review measured 147.0× lower tracked peak backing; the 100× elapsed gate remains open, and Prompt 03 did not remeasure performance. Generator parameter editing remains in the Inspector through `GeneratorEditor` and `GenerateColumnInspector`. [Prompt 03 evidence](impl/261231_07-formula_editor_ui/03-progress.md)

## v0.5 · Set 261231_07 · Prompt 02

**Status** — Implemented and independently reviewed in the working tree. Prompt 03 has since been executed.

**Source** — [Add keyboard-first editing and lazy text mode](impl/261231_07-formula_editor_ui/02-keyboard-editing-and-text-mode.md).

- The Calculated column Inspector supports keyboard token navigation and editing, compatible column and global completion, operator wrapping and unwrapping, clipboard actions, and one draft history across Structured and Text modes.
- Text mode replaces the permanent textarea with a lazy CodeMirror editor and located parse, bind, and prepare diagnostics. The review fixed invalid Text preservation, shared undo/redo, keyboard focus, completion inside existing references, and immediate Apply before the preview refresh.
- Typecheck, build, 42 affected Node tests, and 28 affected Chromium tests passed. Cold JavaScript decreased from 129,201 B to 129,200 B gzip. CodeMirror loads on first Text activation in a 104,170 B gzip chunk. Fixture A retained its 147.0× cumulative reduction in peak charged backing and matched captured replay. The 100× elapsed gate remains open. [Prompt 02 verification and performance evidence](impl/261231_07-formula_editor_ui/02-progress.md)

## v0.5 · Set 261231_07 · Prompt 01

**Status** — Implemented and independently reviewed in the working tree. Prompt 03 has since been executed.

**Source** — [Build the compact token canvas](impl/261231_07-formula_editor_ui/01-compact-token-canvas.md).

- The Calculated column Inspector uses compact symbolic token rows with explicit grouping, one-level expansion, a right-aligned value rail, and the preview row picker at the top. A single focused editor supports typed edits, compatible token replacement, and operation wrapping. Clipboard actions live in the Formula actions menu.
- Review restored standalone token editing, preserved invalid local drafts across mode changes and folding, and cleared stale expansion after removing Range cutoffs. Typecheck, production build, 11 affected Node tests, 25 affected Chromium tests including captured replay, and the diff check passed. The production diff has no test-only hooks.
- For 5,000 picker lookups on 100,000 rows, the validated position reduced median lookup time from 1,412.55 ms to 0.205 ms and eliminated the incoming per-row map. Simulation Fixture A retained its 147.0× peak charged-backing reduction at 9,042 B. Its 14.27 ms warm median leaves the 100× simulation elapsed gate open. [Review, commands, and performance evidence](impl/261231_07-formula_editor_ui/01-progress.md)

## v0.5 · Set 261231_03 · Prompt 04

**Status** — Implemented and independently reviewed. A-primary passed the 100× peak charged-backing gate. The 100× elapsed gate remains open.

**Source** — [Preview the selected expression](impl/261231_03-draw_and_formula_improvements/04-expression-preview.md).

- The Calculated column Inspector previews one row by stable key, starting with the selected grid row when available. Visible expressions show values, lazy skips, loading states and diagnostics. Composite chevrons share the canvas fold state. Focused subtrees can report their own values and warnings independently.
- The review corrected stale draw tags, currency diagnostics, invalid drafts lost on folding, and trace work on the ordinary evaluation path. Typecheck, production build, 80 affected Node tests, 35 affected Chromium tests and the diff check passed. The production review found no test-only code. Bundle sizing was skipped.
- A-primary retained 9,042 B of peak charged backing, a 147.0× reduction against the cumulative baseline, with a 14.41 ms warm-handler median. All Fixture A runs matched the frozen summary and captured replay oracle. [Prompt 04 review, verification and performance evidence](impl/261231_03-draw_and_formula_improvements/04-progress.md)

## v0.5 · Set 261231_03 · Prompt 03

**Status** — Implemented and independently reviewed. The Fixture A peak charged-backing gate remains met. The 100× elapsed gate remains open.

**Source** — [Build the collapsible formula canvas](impl/261231_03-draw_and_formula_improvements/03-formula-canvas.md).

- The Calculated column Inspector combines compact formula notation, direct typing, guided slot editing and full or selected-part clipboard actions. Existing Apply, Cancel, revision selection, preview and world-varying calculation behavior are covered by affected checks.
- Review fixed nested clipboard targeting, non-destructive reference shortcuts, invalid local Apply and stale reactive updates after replacing an expression. The tests exercise real keyboard and clipboard interactions, exact table values and draft recovery. Typecheck, production build, 46 affected Node tests and 31 distinct affected Chromium tests passed. The production review found no test-only code.
- Fixture A used 9,042 B of peak charged backing, a 147.0× reduction against the cumulative baseline. The warm-handler median was 14.50 ms versus 14.61 ms at the Prompt 03 baseline and 13.51 ms at the cumulative baseline. Browser process footprint for Fixture A remains unmeasured. [Prompt 03 review, verification and benchmarks](impl/261231_03-draw_and_formula_improvements/03-progress.md)

## v0.5 · Set 261231_03 · Prompt 02

**Status** — Implemented and independently reviewed. The Fixture A peak backing gate passed. The 100× elapsed gate remains open.

**Source** — [Support generated formula inputs and typed arithmetic](impl/261231_03-draw_and_formula_improvements/02-formula-inputs-and-arithmetic.md)

- Formulas and legacy calculations accept world-varying column references, with shared ratio and currency rules, nullable numeric outputs, and stable IDs. Invariant formulas retain row-local reuse. Simulation and captured replay use the requested worlds.
- Review fixed preview values for alternate input revisions, nullable numeric projections, and recalculation after ordinary edits. Warning counts follow retained rows after filtering. The tests check exact values through authoring, tiled execution, and captured replay.
- Fixture A retained a 147× reduction in peak charged backing against the frozen cumulative baseline and ran at 14.00 ms warm. The new 10,000-row × 8-world formula workload measured 19.92 ms median and 2,160,000 B of peak backing. Typecheck, production build, 228 affected Node tests, 49 affected Chromium tests and the diff check passed. [Review and reproducible measurements](impl/261231_03-draw_and_formula_improvements/02-progress.md)

## v0.5 · Set 261231_03 · Prompt 01

**Status** — Implemented and independently reviewed in `2fed380`. [Show the active draw in the table](impl/261231_03-draw_and_formula_improvements/01-active-draw.md)

- Generator Apply displays one deterministic draw in the regular table. The committed Inspector can redraw one generator, retaining independent draws and refreshing dependent inputs with the original sampler address. The table surfaces sampling failures and supports retry.
- Review fixed join and concat projections, restored committed CSV export, and kept grid identity and editing tied to the authored revision. Tests exercise the real generation path, including sampling failures, history, scrolling, and captured replay.
- Typecheck, build, 133 affected Node tests, 47 affected Chromium tests, and diff checks passed. The 10,000-row authoring benchmark measured 13.09 ms for the initial draw and 8.04 ms for scoped redraw. Simulation Fixture A retained its 147× reduction in peak charged backing against the frozen cumulative baseline. Warm handler time was 14.21 ms and the 100× elapsed gate remains open. [Prompt 01 review, commands, and measurements](impl/261231_03-draw_and_formula_improvements/01-progress.md)

## v0.5 · Set 261230_16 · Prompt 04

**Status** — Implemented and independently reviewed. Fixture A passed the 100× streamed peak-memory gate and stayed within the 17 ms warm handler budget. The 100× elapsed gate missed. The full fixture A browser elapsed and Chrome footprint gates remain unmeasured.

**Source** — [Plan a scratch arena from shapes and lifetimes](impl/261230_16-memory_perf/04-planned-arena.md).

- The worker prepares invariant numeric rows once, reuses aligned fused scratch through each value's last reader, and copies requested summaries into independently owned replies. Dynamic shapes, unsupported graphs and budget rejections use the checked executor. A failed fused batch is re-evaluated in checked operator order to preserve the first diagnostic.
- On fixture A (64 rows, 1,537 worlds, batch 768), charged peak fell to **9,042 B** from 1,329,417 B at `21249a5` and 1,329,408 B at `aef1523` (147.0×). Warm handler medians were 13.9432 ms reviewed, 11.6935 ms at the stage, and 13.1078 ms cumulative. The dynamic filter retained its stage peak of 1,315,809 B and matched the stage replay oracle.
- Allocator variants and dense controls live under `scripts/allocator-experiments`. The dense control verified 1,770,624 B of required output backing cell by cell. The mixed runtime comparison favored the accepted pool (3,968 B) over slabs (185,408 B).
- Typecheck, production build, 67 affected Node tests and 30 affected Chromium tests passed. The production worker build contains the fused path and checked fallback. The allocator experiments and probes are exercised separately.

**Evidence** — [Prompt 04 progress, affected tests, allocator results and open gates](impl/261230_16-memory_perf/04-progress.md).

## v0.5 · Set 261230_16 · Prompt 03

**Status** — Implemented and independently reviewed. The next stage is recorded in the [Prompt 04 ledger](impl/261230_16-memory_perf/04-progress.md).

**Source** — [Make world previews formula-aware](impl/261230_16-memory_perf/03-formula-aware-preview.md).

- Prepared previews retain one final invariant table per active target. Captured formulas, sort and filter order, and full-table warnings are reused across pages and worlds. Generator kernels sample only the selected rows. Checked replay still reports off-page failures.
- The review restored early aggregate byte-limit rejection and kept the exact serialized UTF-8 check. Repeated row-bound values share the finite-draw proof, bringing the formula-before control back to baseline cold timing within observed variation.
- Fixture P primary draw backing fell from 90,000 to 900 B (100×). Warm handler time fell from 8.0344 to 0.3163 ms (25.4×) on the primary fixture and from 17.4153 to 0.2744 ms (63.5×) with a formula-dependent sort/filter. The warm elapsed gate remains open and total retained session memory has no demonstrated reduction.
- The 230-row cumulative browser journey took 1,623 → 1,625 ms and sampled peak Chrome footprint was 499 → 495 MB versus `aef1523`. Both browser gates missed.
- All 20 candidate processes matched the frozen baseline's timed page replies. The review passed 30 affected Node tests, 17 affected Chromium tests, typecheck, production build, and the whitespace check. Tests exercise off-page diagnostics, page-limit recovery, and captured replay after a global edit and a formula revision. Production code has no test-only hooks.

**Evidence** — [Prompt 03 progress and benchmark results](impl/261230_16-memory_perf/03-progress.md).

## v0.5 · Set 261230_16 · Prompt 02

**Status** — Implemented and independently reviewed.

**Source** — [Reuse buffer capacity across tiles](impl/261230_16-memory_perf/02-capacity-reuse.md).

- Reused values, validity, and row-index backing across tiles and batch widths. Tiled runs use size classes. Untiled runs keep exact fresh backing, and both paths can reuse larger idle buffers for the tail. The pool zeroes reused ranges and accounts for live, idle, and borrowed backing.
- The review fixed buffer-budget rejection caused by unused capacity and made failed output retention release only its own leases. Prior invariants survive an execution failure. The original browser peak-memory assertions pass unchanged.
- Generator parameter editing stays in the Inspector. Typecheck, production build, 168 affected Node tests, and 21 affected Chromium tests passed. The review reproduced a stale Calculated column locator on the stage baseline and corrected the form assertion in the operator simulation test. The production diff contains no test-only hooks.
- On tiled fixture S, cumulative scratch backing fell from 230,984,154 B to 293,328 B (787.5×) against both frozen baselines, passing the 100× allocation gate. Peak charged backing fell from 583,623 B to 293,319 B. Handler time stayed within 1.4% of both baselines on that case, and all 24 candidate processes matched the frozen replay oracle. The 100× elapsed and peak-memory gates remain open. Whole-browser elapsed and Chrome footprint for fixture S remain unmeasured.

**Evidence** — [Prompt 02 progress, browser/replay evidence, and allocation attribution](impl/261230_16-memory_perf/02-progress.md).

## v0.5 · Set 261230_16 · Prompt 01

**Status** — Implemented and independently reviewed.

**Source** — [Broadcast fixed draws](impl/261230_16-memory_perf/01-broadcast-fixed-draws.md).

- Fixed `generator.draw` and `table.generate-column` use compact constant or per-row backing. Projection, summaries and previews read compact buffers directly. Arithmetic and relational operators that require dense output allocate their own result. World-varying bindings and stochastic draws use the generic path. Generator parameter editing stays in the Inspector.
- The review fixed validation of empty filtered views and accounting for source and extension buffers. Shared backing stores count once. Test-only production helpers were removed, and the tests now compare seeded values, exact diagnostics, duplicate row mappings and captured replay after edits.
- Typecheck, production build, 132 affected Node tests and 16 affected Chromium tests passed. All 30 benchmark comparisons matched the frozen `aef1523` replay oracle.
- Static projection backing fell to 9 B at both fixture sizes, and row-bound backing fell 1,537×. Static projection exceeded 100× on repeat at both sizes. The first isolated call reached 107× at 2,000 rows and 94× at 10,000 rows. First-call F handler speedup was 3.9–4.8×, with about 2× lower peak column buffers. Whole-browser elapsed time and Chrome footprint remain unmeasured. The dense producer checkpoint was recorded post hoc by the incoming implementation.

**Evidence** — [Prompt 01 progress, browser/replay evidence, and benchmarks](impl/261230_16-memory_perf/01-progress.md).

## v0.5 · Set 261230_12 · Prompt 03

**Status** — Implemented and independently verified. The isolated preview exceeded 100× on the benchmark fixture. The end-to-end speed and peak-memory targets remain open.

**Source** — [Build the Calculated column Inspector](impl/261230_12/03-inspector.md).

- Unified catalog, grid, and revision handoffs in one Inspector with guided Expression, If / else, and Range switch layouts, formula and slot text, stable-ID binding, and a five-row preview. Apply uses the observed revision and existing workspace branching behavior.
- Review added guided nested conditionals and ranges, preserved invalid slot drafts across mode changes, blocked Apply for invalid guided fields, and kept authored literal types intact. The production review found no test-only code.
- Typecheck, the production build, 79 affected Node tests and 37 affected Chrome tests passed. Coverage checks saved values beyond the preview, rejected Apply recovery, historical grid edit handoff, current global refresh, and captured replay.
- On 100,000 rows, isolated preview latency fell from 13.82 ms to 0.058 ms (238×) and peak Node RSS from 228.22 MiB to 118.86 MiB (1.92×). Both paths returned the same five values.

**Evidence** — [Prompt 03 review and performance measurements](impl/261230_12/03-progress.md).

## v0.5 · Set 261230_12 · Prompt 02

**Status** — Implemented and independently verified. The 100× end-to-end speed and peak-memory targets remain open. Prompt 03 is implemented in [Prompt 03 progress](impl/261230_12/03-progress.md).

**Source** — [Integrate Calculated column with revisions and replay](impl/261230_12/02-operator-and-replay.md).

- Integrated typed formulas and legacy calculations with `table.calculate-column`, table revision edits, transactional global refresh, and captured replay. The single registry fixture exercises all three formula roots and checks fixed row identities and generated-buffer preservation.
- Review fixed calculation order after column reorders, existing values overwritten during append, keyless selection, formulas on new resize rows, and capture of globals from secondary sources. Rename-only refresh reuses rows and column values. Join warning counts include duplicated rows.
- Typecheck, production build, 163 affected Node tests, and 18 affected Chrome tests passed. The production review found no test-only code.
- On 10,000 rows, appending to a calculated lineage improved from 9.03 to 5.69 ms and a referenced global rename from 0.658 to 0.054 ms, versus the incoming implementation. Sparse edit and global value refresh timings overlapped. Fresh-process peak RSS showed no consistent reduction across the four workloads.

**Evidence** — [Prompt 02 independent review and benchmark](impl/261230_12/02-progress.md#independent-review).

## v0.5 · Set 261230_12 · Prompt 01

**Status** — Implemented and independently verified. The 100× speed and peak-memory targets remain open.

**Source** — [Implement the typed formula engine](impl/261230_12/01-typed-formula-engine.md).

- Added a standalone versioned formula tree, source-spanned parsing and stable-ID binding, type and unit checks, canonical formatting, dependency collection, and lazy row evaluation with output-column warnings.
- Review fixed negative fixed-ratio and near-limit text round trips, invalid constant `ROOT` degrees, and malformed version diagnostics. Single-pass warning counts now use constant storage, and explicit row IDs still deduplicate repeated evaluations. The production review found no test-only code.
- Typecheck and 14 affected Node tests passed. Decoded legacy calculations matched the existing calculation fixtures for values, types, currencies, and division warnings.
- Compared with the incoming engine, the standalone million-row warning workload fell from 153.24 to 76.11 ms and from 217,200 to 101,200 KiB peak Node RSS with exact value and warning parity.

**Evidence** — [Prompt 01 independent review and measurements](impl/261230_12/01-progress.md#independent-review).

## v0.5 · Set 261230_0E · Prompt 04

**Status** — Implemented and independently verified. The changes are uncommitted. The 100× speed and peak-memory targets remain open.

**Source** — [Make the operator registry a conformance gate](impl/261230_0e/04-operator-extension-and-conformance.md).

- All 42 built-in IDs, including aliases, have keyed runtime parameter contracts and registry definitions. Operator capabilities own world-table acceptance, borrowed world buffers, row-limit prediction, and table warnings. The stage ledger documents how to extend a routine operator through the definition, registry, compiler, tests, and UI.
- The review fixed malformed persisted inputs that reached execution or escaped diagnostics, and preserved legacy bound table-source behavior. The conformance gate checks diagnostic codes and targets, immutable inputs, borrowed storage, and pooled replay parity across a short final batch. The production review found no test-only hooks or imports.
- Typecheck, production build, 144 affected Node tests, and 44 affected Chromium tests passed. The normal Node command includes all 42 registry fixtures and the D4 dependency checks.
- The review removed a repeatable isolated execution slowdown by comparing fixed-shape table rows directly. Final medians were 1.807 → 1.828 ms against stage start, with overlapping ranges and exact value and validity parity. The reviewed browser journey against `d4a6c1c` measured 1809 → 1802 ms and 374,352 → 375,296 KiB sampled peak Chromium RSS, with overlapping ranges. Retained renderer heap was 164 KiB higher cumulatively and 29 KiB higher against stage start, where ranges overlapped.

**Evidence** — [Prompt 04 independent review and measurements](impl/261230_0e/04-progress.md#independent-review).

## v0.5 · Set 261230_0E · Prompt 03

**Status** — Implemented in `1a28be2` and independently verified. The whole-path measurements were completed before Prompt 04.

**Source** — [Extract the preview session and worker boundary](impl/261230_0e/03-worker-boundary.md).

- Split the simulation protocol, manifest construction, transport-neutral handler, and browser client. The application preview service owns draft, completed, and captured selection and accepts only matching current replies. Solid owns the picker, page controls, rendering, and focus.
- Review removed duplicate preview selection and the test-only manifest override. The fallback tests independently exercise an unsupported route, an invalid off-page binding, and a distribution without a finite-draw proof. Page-local and full replay match across worlds, sort and filter, and tiled and normal simulation preserve replay parity.
- Typecheck, build, 99 affected Node checks, and 24 affected Chromium checks passed. The browser benchmark passed 15 checks on each build. The production review found no test-only code remaining.
- Compared with stage-start `371d55c`, sampled whole-Chromium peak physical footprint including the worker was within 0.6% across all tested paths. The 2,000-row, 1,537-world tiled browser run measured 160.20 → 160.31 MiB. The separate Node fixture retained its 433,769-byte tracked peak with tiling, compared with 6,938,009 bytes in its untiled control. The 100× whole-path speed and memory targets remain open.
- Event-to-DOM timing ranges overlapped across builds. Candidate cold preview spent 49–60 ms between worker reply and grid readiness. Large simulation took 495–532 ms inside the worker, with column arithmetic and generated draws dominating the Node CPU profile. The follow-up passed 20 footprint and 20 speed checks per build.

**Evidence** — [Prompt 03 independent review](impl/261230_0e/03-progress.md#independent-review) and [whole-path footprint and speed follow-up](impl/261230_0e/03-progress.md#whole-path-footprint-and-speed-follow-up).

## v0.5 · Set 261230_0E · Prompt 02b

**Status** — Implemented and independently verified. The changes are uncommitted.

**Source** — [Extend workspace actions beyond cell batches](impl/261230_0e/02b-workspace-actions.md).

- The workspace application boundary owns draft publication, graph heads, and logical selection. It coordinates table creation and CSV attachment, table and revision actions, renames, project replacement, variables, generators, program saves, and sparse cell batches. Commits invalidate active work once. Variable edits retain completed captures for replay.
- Review fixes preserve new sibling transforms with identical settings, keep edit setup from moving history heads, and reject stale grid replacements and program saves. Empty-table creation uses the workspace action from the live UI. Join saves use the observed node and input revisions, allowing unrelated draft changes while rejecting replaced inputs.
- TypeScript, the production build, 125 Node tests, and 58 distinct targeted Chromium checks passed across the review runs. Coverage includes stale saves, rendered sibling transforms, captured replay, late run replies, and the D1 dependency checks. The production review found no test-only code.
- On 100,000 rows, the 1,000-edit workspace commit was 0.477 ms median versus 0.480 ms for stage-start apply plus less than 0.001 ms of graph seeding. Median process peak RSS was 169.5 MiB versus 171.2 MiB. These differences fall within trial variation. The 100× speed and whole-path peak-memory targets remain open.

**Evidence** — [Prompt 02b stage ledger and independent review](impl/261230_0e/02b-progress.md#independent-review).

## v0.5 · Set 261230_0E · Prompt 02

**Status** — Implemented and independently verified.

**Source** — [Separate revision history, authoring transactions, and compilation](impl/261230_0e/02-revision-history-and-compilation.md).

- Revision storage and queries split from compilation into `model/table-history.ts` and `compiler/table-compiler.ts`. Joins gained a typed runtime command validated before dispatch, and new commands and in-place updates share one authoring execution so dependent revisions refresh atomically.
- Join Inspector previews and saves route through application actions: a bounded structural preflight reuses match topology for payload toggles, unchanged and stale saves skip publication, and dependent refresh failures leave heads and diagnostics untouched.
- Typecheck, the production build, 107 Node tests, and targeted Chromium checks passed. At 5,000 rows the warm payload-only preflight is ~437× faster than the stage start (0.0042 vs 1.84 ms) and standalone preflight ~4.4×; compile times overlap and dependent refresh remains the largest operation. Sampled browser process memory was unchanged. The 100× speed and whole-path peak-memory targets remain open.

**Evidence** — [Prompt 02 stage ledger](impl/261230_0e/02-progress.md).

## v0.5 · Set 261230_0E · Prompt 01

**Status** — Implemented and independently verified.

**Source** — [Extract and verify workspace actions](impl/261230_0e/01-workspace-actions.md).

- The grid and Inspector share a Node-callable cell-batch action with explicit commit, no-op, and rejection outcomes. The action preserves historical branches, rejects same-ID input refreshes, and invalidates live work once after a successful commit.
- The review preserved invalid addressed edits for correction and fixed a calculation error that could mask cell diagnostics. Planning, staging, and execution now index only addressed rows. Both new regression checks reproduced their failures on the incoming implementation.
- TypeScript, the production build, 54 affected Node tests, and nine targeted Chromium tests passed. On the 100,000-row fixture, committing 1,000 ordinary edits fell from 32.2 to 16.5 ms and from 178.7 to 163.6 MiB peak RSS relative to the pre-Prompt code. Preview retained its 100× reduction in generated-column buffers, and simulation retained its 106× reduction in tracked backing buffers against the legacy baseline. Replay and preview values matched.

**Evidence** — [Prompt 01 verification and benchmarks](impl/261230_0e/01-progress.md).

## v0.5 · Set 261227_0E · Prompt 05

**Status** — Implemented and independently verified. This completes the five prompts in Set 0E.

**Source** — [Concatenate tables by rows or columns](impl/261227_0E-draw_node_improvement/05-concat.md).

- Concat pins both inputs. Append maps typed columns, preserves duplicate data with distinct row identities, and fills opted-in unmatched columns with nulls. Side-by-side pairs committed row positions and reuses generated buffers.
- Review restored valid business-key metadata, kept world-varying values in runtime buffers, and fixed Join refresh when downstream Concat uses a generated input. The Inspector reserves unique default names and retains edits when switching modes.
- Typecheck, production build, 75 affected unit tests, and 31 affected Chrome tests passed. The 40-row, 10,000-world side-by-side benchmark took 74.3 ms in the worker and used 92,160 bytes of peak column buffers. Picker input to verified rendering took 115 ms, including Playwright overhead.
- The Inspector sample and authoring CSV show shared cells. Generated values are available in world preview, with completed snapshots held for the current session.

**Evidence** — [Stage ledger and independent review](impl/261227_0E-draw_node_improvement/STATUS.md#prompt-05-independent-review).

## v0.5 · Set 261227_0E · Prompt 04

**Status** — Implemented and independently verified.

**Source** — [Commit Sort rows as a graph operation](impl/261227_0E-draw_node_improvement/04-sort-rows.md).

- The Inspector commits an ordered list of typed sort keys and directions to table lineage. Nulls sort last, ties preserve input order, and generated values stay attached to row identities in replay and downstream projection. CSV export follows committed shared-row order. Grid header sorting affects only the display.
- Sort and filter share row-index maps across compatible generated columns. The spreadsheet reuses one evaluated result for paging within the selected world. Review fixed delayed replies blocking newer pages and unified the grid and graph comparison rules.
- Typecheck, production build, 74 affected unit tests, and 33 affected Chrome tests passed. The local before-and-after benchmark reproduced exact replay and reduced peak backing storage from 184,320 to 92,320 bytes for a 40-row, 10,000-world sort. Median subsequent page replies fell from 72.43 to 0.61 ms for 5,000 input rows.
- [Prompt 05](impl/261227_0E-draw_node_improvement/05-concat.md) remains pending.

**Evidence** — [Stage ledger and independent review](impl/261227_0E-draw_node_improvement/STATUS.md#prompt-04-independent-review).

## v0.5 · Set 261227_0E · Prompt 03

**Status** — Implemented and independently verified.

**Source** — [Inspect table output for a selected world](impl/261227_0E-draw_node_improvement/03-world-preview.md).

- **Preview world** shows read-only spreadsheet pages from the selected table revision. It uses the same worker kernels for draft and captured replay, preserves row identity and null values, and discards obsolete replies.
- Review fixed out-of-range world input, graph edit shortcuts, and captured state after sample replacement. Captured fallback identifies the original run revision. Adjacent pages remain reachable after a payload-limit error.
- Typecheck, the production build, 54 affected unit tests, and 30 affected Chrome tests passed. Chrome matched all 40 rows of world 37 across batch sizes 256 and 97. The 10,000-world benchmark took 75.3 ms in the worker with 92,160 bytes of peak column buffers. Picker input to rendered verification took 116 ms, including Playwright overhead.
- Preview snapshots are session-local. [Prompt 04](impl/261227_0E-draw_node_improvement/04-sort-rows.md) remains pending.

**Evidence** — [Stage ledger and independent review](impl/261227_0E-draw_node_improvement/STATUS.md#prompt-03-independent-review).

## v0.5 · Set 261227_0E · Prompt 02

**Status** — Implemented and independently verified.

**Source** — [Author a Generate column node](impl/261227_0E-draw_node_improvement/02-generate-column.md).

- The shared Inspector opens from the spreadsheet, graph toolbar, or a saved Generate column node. It binds fixed values, typed input columns, and project variables to a recipe stored in table lineage. Numeric projection keeps the generated column's row and world axes for downstream arithmetic.
- Review fixed validation on empty inputs and budgeted filter copies from retained rows. Invariant cells remain editable and a saved node identifies broken variable bindings. The worker replayed the captured values after a referenced variable was removed and blocked a fresh run.
- Typecheck, production build, 66 affected unit tests, and 30 affected Chrome tests passed, including one browser setup retry. Chrome reproduced all 40 final-world values in a 10,000-world run across batch sizes 256 and 97 and explicit single-world replay. At batch size 256 the worker took 76.6 ms and peak column buffers used 92,160 bytes.
- [Prompt 03](impl/261227_0E-draw_node_improvement/03-world-preview.md) owns the spreadsheet world picker, paged table output, and picker responsiveness.

**Evidence** — [Stage ledger and independent review](impl/261227_0E-draw_node_improvement/STATUS.md#prompt-02-independent-review).

## v0.5 · Set 261227_0E · Prompt 01

**Status** — Implemented and independently verified.

**Source** — [Create the Project variables sheet](impl/261227_0E-draw_node_improvement/01-project-variables.md).

- The shared spreadsheet edits Number, Percentage, Boolean, and Text settings with stable IDs, atomic validation, and a settings revision. The draw Inspector binds individual parameters by ID and expected type. Referenced deletions and type changes show their impact before applying, and broken bindings block fresh runs.
- Review fixed workspace navigation, add-row keyboard focus, and nested binding path validation. The Inspector labels retained runs as previous runs. Chrome replayed captured values `[1, 1]` after an edit, then produced `[2, 2]` in a fresh run.
- Typecheck, production build, 50 affected unit tests, and 22 affected headless Chrome tests passed. The 40-row, 10,000-world standalone draw benchmark reported 79.9 ms worker time and 92,520 bytes of peak column buffers.
- [Prompt 02](impl/261227_0E-draw_node_improvement/02-generate-column.md) owns Generate column integration and its benchmark. [Prompt 03](impl/261227_0E-draw_node_improvement/03-world-preview.md) owns replay in the table world preview. Completed snapshots are currently held in memory.

**Evidence** — [Stage ledger and independent review](impl/261227_0E-draw_node_improvement/STATUS.md#prompt-01-independent-review).

## v0.5 · Set 261227_0A · Prompt 01

**Status** — Implemented and independently verified. [Prompt 01](impl/261227_0A/01-commercial-operators.md) and its [operator editor addendum](impl/261227_0A/OPERATOR-EDITOR-ADDENDUM.md).

- Added typed keyed lookups, weighted allocation, grouped totals, arithmetic and scoped publications to the shared execution registry. The independent policy programs reproduced 35.15 and 29.55 over the same commercial publications, a −5.60 difference. Browser batching and single-world replay agreed.
- The 36-entry toolbar opens selected Inspector drafts. The review routed table commands through the persisted revision graph, tightened lookup and port validation, and verified that the selected world is retained when moving between an operator draft and an executable node.
- [Prompt 02](impl/261227_0A/02-transformation-workflow.md) remains pending for the full imported-roster workflow and equivalent graph authoring. Policy-only snapshot reuse remains a later-stage gate.

**Evidence** — [Implementation ledger](impl/261227_0A/STATUS.md#operator-toolbar-and-integrated-golden-completion) and [independent review](impl/261227_0A/STATUS.md#prompt-01-independent-review).

## v0.5 · Set 261227_07 · Prompt 02

**Status** — Implemented and independently verified. This completes the prompts in Set 07.

**Source** — [Bounded worker simulation and selected-world replay](impl/261227_07/02-worker-and-replay.md).

- A browser worker runs world batches with progress and cancellation. The Inspector preserves the selected world during navigation and replays the selected node and its upstream dependencies from a versioned execution snapshot.
- The review reduced the snapshot to the selected lineage and execution inputs, bounded the final-world previews, enforced the column budget after runtime schema resolution, and verified that a late completion cannot restore an invalidated result.
- Typecheck, production build, 37 affected unit cases and nine headless Chrome cases passed. The reviewed 40-source, 10,000-world run took 209 ms wall time with 92,520 bytes of peak column output buffers. World 9,999 replayed exactly across batch sizes 256 and 71. Total heap and broader responsiveness remain unmeasured.

**Evidence** — [Completion ledger](impl/261227_07/STATUS.md#prompt-02-completion-ledger) and [independent review](impl/261227_07/STATUS.md#prompt-02-independent-review).

## v0.5 · Set 261227_07 · Prompt 01

**Status** — Implemented and independently verified.

**Source** — [Reproducible draws and distribution configuration](impl/261227_07/01-stochastic-providers.md).

- The Inspector edits the Quick Gaussian starter, reusable generator assets, exact route shares, and source-level overrides. Fixed, Gaussian, scaled Beta, shifted Lognormal, Uniform, and hierarchical routing share a versioned sampler with the columnar draw operator.
- The review made source editing specific to the selected binding, preserved exact keyboard endpoints and signed numeric entry, and added Gaussian theoretical spread, quantiles and support to the preview. It also enforced unique source identities and valid override paths and made the boundary tests call the production router.
- Typecheck, production build, 41 affected unit and service cases, and 14 affected headless Chrome cases passed. Prompt 02 records the subsequent worker and replay checks. Historical acceptance remains open. JavaScript bundle measurement was outside this review.

**Evidence** — [Completion ledger](impl/261227_07/STATUS.md#prompt-01-completion-ledger) and [independent review](impl/261227_07/STATUS.md#prompt-01-independent-review).

## v0.5 · Set 261227_06 · Prompt 05

**Status** — Implemented and independently verified.

**Source** — [Grouped views and integrated verification](impl/261227_06/05-group-by.md).

- The table toolbar previews and publishes replayable grouped views with stable typed-tuple identities and named count, sum and average outputs. Revising a grouping branches from its original input. Grouped views support sorting, export and further transforms while retaining their direct-write protections.
- The review fixed finite aggregates that failed on intermediate overflow, row-set sharing across grains on empty input, and numeric input resets when switching between Sum and Average. It strengthened the browser checks for unchanged lineage, source exports and display order.
- Typecheck, production build, 31 affected unit and service tests, and 23 affected headless Chrome cases passed. Cold JavaScript measured 32,315 gzip bytes and all distinct JavaScript measured 151,078 gzip bytes, within both budgets. Large-table latency and memory, screen-reader, touch, other browsers, host clipboard and historical acceptance remain open.

**Evidence** — [Completion ledger](impl/261227_06/STATUS.md#prompt-05-completion-ledger) and [independent review](impl/261227_06/STATUS.md#prompt-05-independent-review).

## v0.5 · Set 261227_06 · Prompt 04

**Status** — Executed and independently verified.

**Source** — [Typed blank and calculated columns](impl/261227_06/04-add-columns.md).

- The grid header offers typed blank columns and replayable calculations with unit inference, preview, and immutable sibling revisions. Historical blank commands retain their sparse replay semantics.
- The review enforced read-only calculations for initial row values, preserved division warnings across unrelated table edits, limited operand recalculation to affected rows, and verified keyboard focus and exact calculated CSV output.
- Typecheck, production build, 35 affected unit tests and 22 affected headless Chrome cases passed. Cold JavaScript measured 31,249 gzip bytes and all distinct JavaScript 148,616 bytes. Large-table performance, screen-reader, touch, other-browser and host clipboard behavior, and historical acceptance remain open.

**Evidence** — [Prompt 04 independent review](impl/261227_06/STATUS.md#prompt-04-independent-review).

## v0.5 · Set 261227_06 · Prompts 02–03

**Status** — Executed and independently verified.

**Sources** — [Grid sorting and source rows](impl/261227_06/02-grid-sorting-and-rows.md) and [SELECT and FILTER](impl/261227_06/03-select-and-filter.md).

- Prompt 02 added typed, view-only header sorting and atomic source-row drafts. The review verified removal by stable row identity under sorting and kept sorting active across column edits when the sorted column survives.
- Prompt 03 added replayable SELECT ordering and typed FILTER revisions. The review added original-input match previews, fixed sibling creation when a revised predicate matches an upstream condition, and verified keyboard focus, canceled drags, stale filter drafts, and CSV output.
- Typecheck, production build, 24 affected unit tests and 19 affected headless Chrome cases passed. The final bundle measured 30,025 gzip bytes cold JS and 146,145 bytes across distinct JS. Screen-reader, touch and other-browser behavior, host clipboard, large-table performance and historical acceptance remain open.

**Evidence** — [Independent review](impl/261227_06/STATUS.md#prompts-02-and-03-independent-review).

## v0.5 · Set 261227_06 · Prompt 01

**Status** — Executed and independently verified in headless Chrome.

**Source** — [Prompt 01, simplify workspace navigation, import, and results](impl/261227_06/01-workspace-shell.md).

- Replaced the mode bar with Home, Quick shortcuts, and a project tree. The rail toggles preserve grid selection and pane layout. The review fixed program entry from a table-only layout, added an active item indicator in the tree, and verified keyboard access to both rails on a narrow viewport.
- The shared local CSV dialog commits only on **Import table**, and the header exports the selected revision. The review kept the table selector available during lazy grid loading and verified modal focus, stale reads, typed CSV round trips, and fixture invalidation after a committed edit. Results and diagnostics expand below the editors.
- All 16 affected browser cases passed, along with typecheck and build. Cold JavaScript measured 28,974 gzip bytes and all distinct JavaScript measured 142,742 gzip bytes. Quick and the empty workspace still skip RevoGrid. Screen-reader, touch, other browsers, host clipboard, and large-table performance remain open, along with historical acceptance gates.

**Evidence** — [Independent review](impl/261227_06/STATUS.md#prompt-01-independent-review).

## v0.5 · Set 261227_05 · Prompt 02

**Status** — Executed and independently verified.

**Source** — [Prompt 02, edit table views with spreadsheet interactions](impl/261227_05/02-spreadsheet-table-editor.md).

- Integrated lazy-loaded RevoGrid 4.28.3 in the shared lower pane. Cell edits and clipboard ranges use the typed table command and preserve the workspace's revision semantics. CSV, row and column management, and fixture behavior carry forward.
- The review fixed multiline editing, trailing null clipboard cells, no-op blank edits, and editor focus after commits. Tests verify the same row stays active after a sorted key edit and that switching revisions discards uncommitted text.
- Typecheck, build, and 13 affected browser cases passed. Cold Quick JS was 26,791 gzip bytes and all distinct JS was 139,884 gzip bytes. The browser gate used headless Chrome with clipboard permissions. Host clipboard interoperability and large-table performance remain open.

**Evidence** — [Independent review](impl/261227_05/STATUS.md#prompt-02-independent-review).

## v0.5 · Set 261227_05 · Prompt 01

**Status** — Executed and independently verified. The stacked workspace carries forward into Prompt 02.

**Source** — [Prompt 01, edit and navigate table views in one workspace](impl/261227_05/01-table-node-workspace.md).

- Table and Graph share one workspace with a breadcrumb, connected lineage canvas, and taller materialized table pane. Revision selection preserves ancestor paths and sibling branches. Commits select their new output, and presentation actions leave execution identity intact.
- The review preserved CSV mapping through pane controls and kept import available when a program node has no table output. Table switching restores the selected revision, and sorted edits resolve the underlying row by identity.
- Nine affected browser cases passed. Typecheck and build passed. Cold Quick JS measured 25,183 gzip bytes and all distinct JS measured 31,001. The shell test verified that entering Table loads the lazy workspace chunk.

**Evidence** — [Independent review](impl/261227_05/STATUS.md#prompt-01-independent-review).

## v0.5 · Set 261227_04 · Prompt 02

**Status** — Executed and independently verified. The shared revisions carry forward into Set 05.

**Source** — [Prompt 02, represent table edits in the shared DAG](impl/261227_04/02-logical-graph.md) and the [operator lifecycle](impl/OPERATOR-LIFECYCLE-261227.md#set-04-table-operators).

- Table and Graph share immutable revisions. Each data-changing command adds one linked node and output, shares untouched column versions on the same row set, and preserves descendants when branching. Graph can open a node's input revision.
- The headless registry plans table commands, projection, and arithmetic together. Project edges and ports supply dependencies, and an explicit table port binds to the selected revision. Edits now use the selected materialized output while retaining replayable lineage.
- The affected unit and browser checks passed 28/28 and 7/7. Typecheck and build passed. Cold Quick JS measured 24,650 gzip bytes and all distinct JS measured 29,774. Browser execution still uses the fixture service. Multi-table execution, persistence, and performance at scale remain open.

**Evidence** — [Independent review](impl/261227_04/STATUS.md#prompt-02-independent-review).

## v0.5 · Set 261227_04 · Prompt 01

**Status** — Executed and independently verified. Formal Set 01 and historical shell acceptance remain open.

**Source** — [Prompt 01, import, edit, and export a table](impl/261227_04/01-table-editing.md).

- Added local CSV preview, typed key and currency mapping, clipboard and cell edits, row and column commands, and CSV export. Quick displays the mapping from the shared draft. The review fixed focus loss on edit, preserved quoted clipboard fields, and guarded imported edits against accidental sample replacement.
- Five targeted model tests and six affected browser cases passed, along with typecheck and build. Cold Quick JavaScript measured 18,722 gzip bytes, and all distinct JS measured 24,450 gzip bytes. The browser check confirmed that the Table chunk loads on demand.
- CSV reimport requires reapplying the mapping. OS clipboard permissions, large-table performance, and the logical revision and graph workflows remain open.

**Evidence** — [Completion ledger](impl/261227_04/STATUS.md#prompt-01-evidence-and-completion-ledger) and [independent review](impl/261227_04/STATUS.md#prompt-01-independent-review).

## v0.5 · Set 261227_01 · Prompt 02

**Status** — Executed and independently verified. Formal Set 01 acceptance remains open.

**Source** — [Prompt 02, execute a minimal typed DAG](impl/261227_01/02-columnar-core.md) and the [operator lifecycle](impl/OPERATOR-LIFECYCLE-261227.md).

- Added source, addition, and multiplication to the headless DAG. The planner propagates partial schemas, validates ordered axis identities and units, and runs source preflight before kernels. World-major Float64 views use explicit validity, and invariant inputs share their buffers.
- The review verified hand-calculated revenue and dependent totals across two worlds. Individual previews reuse the batch plan and match its slices. All seven focused core tests passed, along with typecheck and build. The browser entry still uses the fixture service, and its cold and distinct JS sizes remain 16,388 and 17,366 gzip bytes.
- Project and run-service integration, worker execution, and buffer lifetime management remain downstream work. The review recorded the current numeric, preview, and ownership contracts in the [operator lifecycle notes](impl/OPERATOR-LIFECYCLE-261227.md#set-01-implementation).

**Evidence** — [Completion ledger](impl/261227_01/STATUS.md#increment-02-evidence-and-completion-ledger) and [independent review](impl/261227_01/STATUS.md#prompt-02-independent-review).

## v0.5 · Set 261227_01 · Prompt 01

**Status** — Executed and verified. The historical v0.4 shell acceptance is still open.

**Source** — [Prompt 01, verify the retained workbench](impl/261227_01/01-migration-baseline.md) and the [v0.5 common prompt](impl/COMMON-PROMPT-261227.md).

- Reconciled root tooling on Yarn Classic. Removed the redundant npm lockfile, switched Playwright's preview command to Yarn, and directed current checkouts to the Yarn commands from the historical scaffold guide. The isolated prototype lockfiles were preserved.
- The review reproduced a clean frozen install from cache, matched 94 package/version pairs across the lockfiles, and verified typecheck, the build, and all three browser cases using the changed preview. Bundle sizes matched the prior baseline at 16,388 gzip bytes for cold Quick JavaScript and 17,366 for all distinct JavaScript. A clean install from the registry remains unverified.
- The retained workbench provides a read-only sample table, a selectable graph projection, and a labeled fixed result through the fixture service. The [migration matrix](impl/migrations/261227-world-aware-columnar/MIGRATION-MATRIX.md) records the acceptance gates that carry forward.

**Evidence** — [Completion ledger](impl/261227_01/STATUS.md#increment-01-evidence-and-completion-ledger) and [independent review](impl/261227_01/STATUS.md#independent-review).

## Stage 0 · Set 261226_01 · Increment 01

**Status** — Implemented and passed focused validation. Increment 01 was accepted by the user. Stage 0 remains open.

**Source** — [Prompt 01, visual contracts and tooling](impl/261226_01/01-visual-contracts-tooling.md) and the [v0.4 common prompt](impl/COMMON-PROMPT-261226.md).

- Established a local Solid 2, Vite and strict TypeScript scaffold with exact dependency pins, a lockfile, Node and Chromium checks, a bundled license report, and raw/gzip bundle reporting. Approved Solid Flow 1.0.4 is pinned after a same-fixture comparison. It has two direct runtime dependencies, so no count exception was needed. Drawflow stays in the isolated prototype.
- Added framework-independent project, graph, draft and run contracts and a browser preview that loads a synthetic sample and displays a labeled fixed result. Validation corrected display-label and object-order sensitivity and prevents a late completion from becoming current on an invalid draft.
- Verified 7 targeted Node tests, 1 Chromium fixture test, the typecheck and production build, and the revised interaction sequence for both graph candidates. The scaffold shipped 13,481 bytes of gzip JS on the observed cold path. The tests cover negative fixture scopes, cancellation, stale response matching, keyboard operation and local requests.
- The graph comparison measured bundle, frame and retained-heap differences on the same workloads. The Quick and MVP budgets and integrated graph/router timing remain open, along with broader accessibility and the Stage 0 visual gate.

**Evidence** — [Stage ledger](impl/261226_01/STATUS.md#focused-validation), [scaffold contracts and commands](impl/261226_01/scaffold-contracts.md), and [graph comparison reproduction](impl/261226_01/prototype-solid2/README.md).

**Next** — Increment 02 is implemented and awaits acceptance.


## Stage 0 · Set 261226_01 · Increment 02

**Status** — Implemented and verified, awaiting acceptance.

The shell now provides Quick, Table and Graph navigation, a shared sample draft and node selection, collapsible project tree, inspector and results, and responsive layouts. The Graph and inspector modules load on demand. The fixture result remains labeled and local.

Verification passed strict typecheck, production build, seven Node tests and three Chromium browser tests. Cold Quick JS measured 16,388 gzip bytes and all distinct current JS chunks 17,366 bytes. The graph is a selectable fixture projection; the actual editor and richer workbench surfaces remain later increments. See the [stage ledger](impl/261226_01/STATUS.md#increment-02-evidence).
