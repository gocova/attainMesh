# General improvements for Graph, Table, and Inspector

**Status** — Prompt 01 is implemented and verified in the working tree (uncommitted); Prompts 02–04 are pending. See the [stage ledger](STATUS.md) and [Prompt 01 evidence](01-progress.md). The 100× speed and whole-browser memory gates remain open.

Use the [v0.5 common prompt](../COMMON-PROMPT-261227.md), the [operator lifecycle](../OPERATOR-LIFECYCLE-261227.md), and the [current performance review](../261230_16-memory_perf/current-performance-review.md). Execute one prompt at a time and record the actual results and remaining gates in this stage's `STATUS.md` as implementation progresses.

| Order | Prompt | Exit condition |
| --- | --- | --- |
| 01 | [Node badges, Inspector header, and graph input picking](01-node-identity-and-inspector.md) | Both node kinds share stable numbers. All editable Inspectors use the same sticky header. Compatible inputs can be picked from the canvas or the existing picker. |
| 02 | [Node removal and consumer repair](02-node-removal-and-repair.md) | Ship unused-node deletion first. In the follow-up, connected-node deletion removes exactly one node and leaves consumers visible and repairable. |
| 03 | [New table, CSV replacement, and world preview removal](03-table-workflows.md) | Table creation uses one Inspector. CSV replacement updates every affected live branch atomically. The dedicated preview mode is removed and the ordinary draw and simulation paths pass regression checks. |
| 04 | [Operator improvements](04-operators.md) | Generate column display precision, formula concatenation, text contains, and Select columns work through their existing authoring and execution entry points. |

Land Prompt 02 in two independently verified increments. The connected-node increment may follow the first-round changes in Prompts 03 and 04. It uses Prompt 01's graph picker and shares graph dependency handling with Prompt 03 where the operations have the same needs.

## Decisions that govern all prompts

- The node icon and number are peers at the top-left of a node. Use a non-teal accent for their normal interaction states and a distinct warning treatment for broken inputs. Keep a wider palette change outside this work.
- Confirm removal in the selected node's Inspector. First support unused nodes. Then allow users to remove a connected node before repairing its consumers. Only the selected node is removed in either increment.
- A CSV replacement must supply all authored source columns and pass validation for **every affected live branch** before publishing. Compatible live nodes follow the replacement automatically. Historical revisions, explicitly pinned historical inputs, and completed run snapshots continue to resolve their original data.
- Treat both CSV replacement and a successful reconnection as single commits. Keep selection, diagnostics, current table heads, and active-draw invalidation consistent with each commit.

## Speed and memory gates

The existing 100× speed and whole-browser memory objectives remain open. This stage must preserve the gains already demonstrated on specific fixtures and prevent measurable regressions against the implementation-stage baseline. Keep those comparisons separate in the evidence.

1. Before the first code change, record the actual stage-start commit and capture comparable baselines. Use the frozen `aef1523` comparison where the historical performance review defines it. Record the environment, exact commands, fixture sizes, output checks, warmup, trial counts, median and spread, and what each memory measurement includes.
2. Check the unaffected simulation and replay controls with the existing [Fixture A runner](../../../scripts/benchmark-planned-arena-stage4.mjs) and [Fixture S runner](../../../scripts/benchmark-capacity-stage2.mjs). Check the ordinary grid with the [active-draw runner](../../../scripts/benchmark-active-draw-stage1.mjs) and the [workspace runner](../../../scripts/benchmark-workspace-stage2b.mjs). Include a high-row-count case and verify outputs and replay before interpreting timings. Compare cold and warm behavior and tracked backing separately. Use the historical review's thresholds and accounting definitions for any cumulative 100× claim.
3. Collect browser timing and process footprint on comparable surviving workflows, including table rendering, active draw, and captured result replay. The [browser measurement script](../../../scripts/measure-browser-journey-stage4.mjs) may need its journey updated for the removed mode. Apply equivalent assertions to both builds. Keep P-primary evidence for the retired page-preview path in the historical record. Measure the surviving paths directly.
4. Exercise each new or changed hot path with representative large inputs. Include graph selection and repair on a deep, branching DAG, CSV preflight and refresh on large tables with fan-out, and Filter and Calculated column evaluation on large inputs. Measure cold bundle size, peak backing, and retained memory or process footprint as appropriate, including after repeated cancel and reopen cycles. Report each metric under its actual scope.
5. Reproduce apparent regressions with alternating fresh runs and equivalent workloads. Resolve reproducible time or memory regressions on surviving controls before handoff. Investigate new-path costs against equivalent existing operations where available and document the initial measurements where a comparable baseline does not exist. Keep unmeasured gates open.

Use indexed references for graph operations and determine the affected closure once per transaction. Reuse unchanged revisions, row sets, column buffers, and compiled paths where correct. Keep badge, display precision, and selection changes out of execution parameters and run cache keys. Preserve bounded worker execution and deterministic replay. Run `yarn typecheck`, `yarn build`, affected unit tests and Chromium coverage per prompt, then the combined regression checks needed for release.
