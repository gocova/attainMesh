# Prompt 03 · Build the collapsible formula canvas

The reviewed working tree is based on Prompt 02 commit `1b394d3`. [Prompt 03 source](03-formula-canvas.md)

## Implementation and review

- The Calculated column Inspector groups compact formula notation, direct text entry, clipboard actions and guided editing in one canvas. The guide shares the existing formula tree, operation metadata, binding and validation. Open binary expressions use separate operand and operator rows. Nested groups display aligned delimiters and expand one level at a time. The direct text field remains available for existing formula authoring workflows.
- Local **Apply** folds a valid operand and returns focus to its slot. Review corrected a case in which folding could unmount an invalid guided field and silently restore its previous value. The review snapshots the selected expression before its controls unmount and defers validity cleanup until after rendering. Choosing a suggestion can now change the root expression while updating the preview and final **Apply**.
- In a focused slot, `[` and `{` open the compatible reference picker without changing the draft. Enter selects a suggestion or applies the slot. Escape dismisses suggestions or exits the local text edit. Tab follows focus order. Boolean conditions can use compatible fixed, column and global inputs.
- The clipboard toolbar and platform shortcuts copy canonical text, preserving grouping, escaping, currency and stable reference IDs. Review fixed nested focus resolving to an ancestor and native paste always replacing the entire formula. A slot paste checks the replacement and the resulting formula before updating it. Invalid paste preserves the draft. Native clipboard behavior is available inside text fields and pickers. Clipboard buttons depend on browser clipboard permissions.
- The production diff is confined to the Inspector and its presentation helpers. It contains no test-only imports, hooks, fixtures or mode switches. Generator parameters continue to be edited through `GeneratorEditor` and `GenerateColumnInspector`.

## Coverage

- Token and immutable tree helper checks cover canonical text preservation, token classes, nested replacement, untouched sibling identity and missing targets.
- The canvas journeys cover exact table values from a generated column and a global, operator edits preserving operands, compatibility-filtered keyboard suggestions, local Apply, independent folding, exact canonical clipboard text, nested native shortcuts, failed paste, invalid field recovery, Cancel, nested conditionals, Range cutoffs and escaped column labels.
- The generated-column test computes its expected result in the same grouping as the authored formula. This keeps the exact assertion valid for draws whose floating-point products differ when regrouped. The existing affected browser suites exercise authoring entry points, revision selection, preview, active draws and captured replay. The Node suites exercise versioned and legacy calculation payloads, including legacy generated inputs. Browser journeys reopen versioned calculations. The current browser authoring flow has no legacy-payload creation or import entry point.

## Verification

Run from the repository root with Node v26.7.0 and Yarn 1.22.22.

```sh
yarn typecheck
yarn build
node --experimental-strip-types --test tests/unit/{formula-canvas,formula,formula-integration,calculated-column,formula-preview,active-draw,world-formula}.test.mjs
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  yarn test:browser --workers=1 tests/browser/{formula-canvas-03,calculated-column-12,add-columns-06,formula-preview-16,world-formula-03,active-draw-03,operator-inspector-0a,group-by-06,world-preview-0e}.spec.ts
git diff --check HEAD
```

Typecheck, production build and the diff check passed. All 46 affected Node tests and 31 distinct affected Chromium tests passed across the targeted run and focused reruns. The generated-column journey passed three consecutive reruns after its exact-value assertion was corrected. Bundle sizing was skipped. Prompt 04 is pending.

## Performance

The production diff adds formula authoring work in the Inspector. Table evaluation and worker execution use the existing paths. The incoming benchmark report gave absolute timings and backing bytes on two workloads without a baseline comparison.

The review reran Fixture A against the frozen cumulative baseline `aef1523` and the Prompt 03 baseline `1b394d3`. Each build ran in five fresh processes per fixture, alternating build order, with one cold and five warm requests per process. The warm range spans the five per-process medians. Every measured process matched the frozen summary and replay oracle. [Fixture A reproduction protocol](../261230_16-memory_perf/04-progress.md#reproduce)

| Fixture | Build | Cold median | Warm median (range) | Peak charged backing |
| --- | --- | ---: | ---: | ---: |
| A-primary | Cumulative `aef1523` | 30.54 ms | 13.51 ms (13.32–13.79) | 1,329,408 B |
| A-primary | Prompt 03 baseline `1b394d3` | 26.52 ms | 14.61 ms (14.54–14.90) | 9,042 B |
| A-primary | Reviewed working tree | 19.90 ms | 14.50 ms (14.15–15.39) | 9,042 B |
| A-dynamic | Cumulative `aef1523` | 34.16 ms | 14.27 ms (14.21–14.44) | 1,757,601 B |
| A-dynamic | Prompt 03 baseline `1b394d3` | 32.04 ms | 12.64 ms (12.51–12.70) | 1,315,809 B |
| A-dynamic | Reviewed working tree | 24.42 ms | 11.71 ms (11.61–12.09) | 1,315,809 B |

A-primary retained the **147.0× peak charged-backing reduction** and met the 17 ms warm-handler budget. The **100× elapsed target remains open**. At the measured cumulative baseline, that target would require about 0.135 ms. Whole-browser elapsed time and process footprint for Fixture A remain unmeasured.

The review also ran `scripts/benchmark-active-draw-stage1.mjs` and `scripts/benchmark-world-formula-stage2.mjs` on both the stage baseline and working tree with `node --experimental-strip-types`. Active draw medians were 13.05 → 13.48 ms initially and 7.81 → 7.87 ms for scoped redraw at 10,000 rows. World-formula medians were 19.99 → 19.97 ms at 10,000 rows × 8 worlds, with 2,160,000 B of peak column backing on both builds and exact checks for all 80,000 row-world pairs. These timings are within the sampled trial ranges.
