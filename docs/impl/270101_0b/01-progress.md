# Prompt 01 progress · Shared formula pickers

[Prompt](01-shared-formula-pickers.md) · [Prompt set](README.md)

## Plan (saved before implementation)

- Inspect the indexed formula editor and existing tests; preserve persisted formulas, typing, preview row, replay, keyboard behavior and unrelated work.
- Share input selection and value editing between empty slots and existing values, retain values on cancellation, and reuse applicable source choices for range cutoffs.
- Make Use formula… the construction entry, retaining the selected subtree as the first input; reuse the operation chooser for changing operators with explicit retention when inputs would be lost.
- Align selection, guidance and right-edge results while preserving grouping, independent branch expansion and incomplete-result states. Reuse existing indexes and cached row lookup where applicable; avoid unnecessary allocations or scans.
- Add focused unit and browser coverage for both construction paths, source selection, previews and captured replay. Run Yarn typecheck and build before affected Chromium tests; skip bundle sizing as requested.
- Record exact results, performance evidence, limitations and generator parameter placement here and in the stage ledger and tracker. Do not start later prompts or commit.

Generator parameter editing is proposed to remain in the Inspector, using the existing Generator settings workflow.

## Initial checkpoint

At the start of implementation, CodeGraph status reported an up-to-date index (184 files, 3,851 nodes, 19,994 edges). No implementation changes had been made when this plan was saved.

## Initial preview change and verification

- Removed the redundant selected-row `Preview:` sentence from routine guidance. The existing right-edge result and its accessible type detail remain. Updated the browser assertion to check both the absence of the duplicate and the right-edge value.
- `yarn typecheck` and `yarn build` passed. Bundle sizing was not run.
- `node --experimental-strip-types --test tests/unit/formula-{canvas,guidance,values,preview}.test.mjs`: 23 passed. The preview tests include selected-row scoping and indexed row position, but no new performance measurement was made; no speed or memory gain is claimed.
- Chromium: `CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' yarn test:browser --config /private/tmp/attainmesh-270101-0b-playwright.config.mjs --workers=1 tests/browser/formula-guidance-07.spec.ts tests/browser/formula-preview-16.spec.ts`: 8 passed. This includes narrow Inspector coverage and captured global-edit and CONVERT-rate replay. The temporary configuration uses port 4187 because an existing process occupied 4180. The sandboxed attempt could not bind 4180; an initial elevated attempt found that port in use. The first run on 4187 had one expected failure from the old duplicate-preview assertion; the updated assertion passed on rerun.

## Implementation

- Empty inputs and leaf source tags use the same input picker. The active editor uses the same column, global and fixed controls for existing values and replacements. Unavailable choices have an info button. Existing incompatible references remain visible, and canceling a pending source change keeps the value and restores focus.
- Range cutoffs reuse the global editor and unavailable-source explanation. They keep the fixed/global source control and interval checks. Choosing Global keeps the original cutoff until the user selects a compatible value.
- **Use formula…** opens the operation chooser from empty and filled selections. Wrapping keeps the selected subtree as the first input, remaps open branches, focuses the unfinished input and creates one undo entry. The same chooser changes an existing operator and shows before/after formulas, examples and compatibility reasons. A change to a one-input operation requires an explicit choice if both inputs are filled.
- Selected rows use a quiet background. The right-edge tags carry the selected row's result and detail. Unfinished results remain distinct from skipped, loading and null values. Routine guidance no longer repeats the result.

## Performance evidence

The Inspector shares the source compatibility lists between the picker and active editor. Column and global IDs resolve through editor-context maps for display and cutoff lookup. The preview retains its memoized row position and subtree evaluation cache. The focused unit tests verify the selected position avoids unrelated row reads and evaluation stays scoped to one row as the table grows.

`PREVIEW_BENCH_CASE=P-primary yarn exec -- node --experimental-strip-types scripts/benchmark-formula-preview-stage3.mjs` ran with Node v26.7.0 on 10,000 rows and 1,000 worlds. The eight warm page requests had a 0.7244 ms median. The fixture used 900 bytes of page draw backing and 90,000 bytes for the full draw. This smoke run used no frozen oracle or baseline. It measures the preview path and cannot quantify a picker speed or memory gain.

## Remaining limitations

Touch and narrow width were tested in Chromium emulation. Physical devices, Safari and screen readers were outside the verification environment. Generator parameters remain in the Inspector. Bundle sizing was skipped as requested.

## Final verification

```sh
yarn typecheck
yarn build
yarn exec -- node --experimental-strip-types --test tests/unit/formula-{canvas,guidance,values,preview}.test.mjs
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  yarn test:browser --config /private/tmp/attainmesh-270101-0b-final.config.mjs \
  --output /private/tmp/attain-0b-check-03 --workers=2 \
  'formula-editor|formula-keyboard|formula-guidance|formula-canvas|calculated-column|expression-preview|world-formula|formula-preview|active-draw|add-columns'
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  yarn test:browser --config /private/tmp/attainmesh-270101-0b-final.config.mjs \
  --output /private/tmp/attain-0b-narrow-02 --workers=1 \
  tests/browser/formula-guidance-07.spec.ts --grep 'narrow Inspector width'
git diff --check
```

- Typecheck and production build passed. All 23 focused unit tests and 50 affected Chromium tests passed. The strengthened narrow Inspector check passed separately and verified that the picker and row result fit together.
- The temporary Playwright config uses the repository's browser tests and local Chrome with base URL `http://127.0.0.1:4188`. It starts `yarn preview --port 4188 --strictPort --bypass-lock` in the repository root so the preexisting server can stay active on its own port.
- Both construction paths saved `([Revenue] - [Cost]) / [Units]` and produced `20`, `20` and `null`. Browser checks covered fixed types and currency, source cancellation, incompatible references, info button activation with keyboard, pointer and emulated touch, operator changes and retained input, grouping, folding, focus, undo and redo. A reopened range draft also preserved its current cutoff while a global choice was pending and recovered focus on Escape.
- The active draw and expression preview cases verified row selection, skipped branches and conditional and range behavior. The replay cases in `formula-preview-16.spec.ts` verified captured results after a global edit and retention of the captured CONVERT rate. `world-formula-03.spec.ts` verified generated draws, chained money formulas and currency conversion across replayed worlds.
- Earlier iterations caught a missing slot editor container, duplicate operation panels and assertions that assumed the old layout. The final affected run covered the corrections. The added narrow assertion initially referenced a missing helper and passed after correcting the locator.

## Completion checklist

- [x] Save the plan before implementation and use CodeGraph for discovery.
- [x] Share the input picker, value editors and source explanations.
- [x] Use one construction entry and share the operation chooser with operator changes.
- [x] Verify selection, row results, both construction paths, captured replay and the affected regression cases.
- [x] Record performance evidence and limits in the stage ledger.

Prompt 01 is complete in the working tree. Prompt 02 is pending.

## Independent review

Prompt 01 replaces the separate construction controls with **Use formula…** in the shared source picker and on selected composite formulas. The same chooser changes an existing operation. It adds before/after previews and an explicit retained-input choice when changing two filled inputs to one. These changes follow the [interaction specification](formula-interaction.md). The right-edge value still provides the selected row's result and type. Removing the duplicate preview sentence reduces visual noise while keeping type and currency guidance, function examples, and the explanation of how conversion rates work.

The review fixed three interaction gaps.

- Reopening a source tag from the operation chooser closes that chooser and moves focus into the source picker. The unavailable-source info button participates in the menu's accessible keyboard navigation.
- Switching a global range cutoff to Fixed now leaves the original cutoff in the formula until a number is entered. Escape restores the original source and focus. Both directions preserve the range interval and existing validation.
- Changing an operation to currency conversion now rejects a known ratio amount or a known money rate even if the other input is unfinished. The chooser keeps the example and shows the reason before the change.

Reviewed the production diff for test hooks, fixture-specific branches and test dependencies. The additions implement live editor behavior. The browser tests check grouping, focus, retained input, cancellation and persisted output. Both construction paths assert all three saved grid cells in addition to checking preview results. The unwrap journey asserts that the already open branch stays open. Test-only configuration, emulated touch and test fixtures remain outside production.

### Performance verification

The independent review compared the existing P-primary preview workload against frozen cumulative baseline `aef1523`. The script used Node v26.7.0, 10,000 rows, 1,000 worlds, 100 rows per page and eight warm requests per process. Five fresh processes per build ran in alternating baseline/current pairs. Every current process matched the baseline's serialized cold and warm page replies.

| Metric | Frozen baseline | Reviewed working tree | Result |
| --- | ---: | ---: | --- |
| Warm request median across process medians | 8.1576 ms (8.0209–30.2413) | 0.3124 ms (0.3032–0.3157) | 26.1× faster |
| Draw backing for serving a page | 90,000 B full draw | 900 B page draw | 100× smaller |

The baseline uses full draw backing because its prepared page path is unavailable in this fixture. The 100× ratio applies to draw backing only. The comparison revalidates the previously documented preview behavior. Prompt 01 changes the Inspector and styles, so worker gains cannot be attributed to this prompt. No comparative picker timing, whole-browser memory, or end-to-end 100× speed result was measured. See the [historical performance review](../261230_16-memory_perf/current-performance-review.md).

```sh
baseline=$(mktemp -d)
git archive aef1523 src | tar -x -C "$baseline"
for sample in 1 2 3 4 5; do
  PREVIEW_BENCH_ROOT="$baseline" PREVIEW_BENCH_ORACLE_OUT="$baseline/p.json" \
    node --experimental-strip-types scripts/benchmark-formula-preview-stage3.mjs
  PREVIEW_BENCH_ORACLE_IN="$baseline/p.json" \
    node --experimental-strip-types scripts/benchmark-formula-preview-stage3.mjs
done
```

### Review checks

```sh
yarn typecheck
yarn build
yarn exec -- node --experimental-strip-types --test tests/unit/formula-{canvas,guidance,values,preview}.test.mjs
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  yarn test:browser --config /private/tmp/attainmesh-270101-0b-final.config.mjs \
  --output /private/tmp/attain-0b-independent-review --workers=2 \
  'formula-editor|formula-keyboard|formula-guidance|formula-canvas|calculated-column|expression-preview|world-formula|formula-preview|active-draw|add-columns'
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  yarn test:browser --config /private/tmp/attainmesh-270101-0b-final.config.mjs \
  --output /private/tmp/attain-0b-independent-touch --workers=1 \
  tests/browser/formula-editor-unified-07.spec.ts --grep 'touch taps select'
git diff --check
```

Typecheck, build and all 23 focused unit tests passed. The Chromium suite run passed 49 cases, including the narrow Inspector and captured replay checks. Its touch case initially used a stale button locator after the info control became a menu item. The targeted rerun with the corrected accessible role passed. All 50 cases passed across the two runs. The shell sandbox blocked the loopback server, so Chromium ran with automatic approval for local preview. Touch coverage used Chromium emulation.
