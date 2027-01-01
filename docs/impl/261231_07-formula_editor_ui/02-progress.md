# Prompt 02 progress · Add keyboard-first editing and lazy text mode

[Prompt 02 source](02-keyboard-editing-and-text-mode.md) · [Formula editor UI](README.md)

## Status

Implemented and independently reviewed against `d53cb81`
(`feat(table): compact the calculated column formula canvas`). The changes are
uncommitted. Prompt 03 is still proposed.

## Plan (saved before changes)

### Scope and constraints

- Keep the Prompt 01 compact token canvas, explicit grouping, one-level expansion,
  value tags, preview row picker, and final **Cancel** / **Apply** behavior.
- Do not change `src/core/formula.ts` or `src/model/formula-types.ts` parsing,
  binding, typing, formatting, evaluation, preview semantics, or persistence.
- Do not change generated-column operators, generator parameters, simulation, or
  captured replay paths. Generator parameter editing stays in the Inspector through
  `GeneratorEditor` and `GenerateColumnInspector`.
- Add only modular CodeMirror dependencies, pinned to exact versions:
  `@codemirror/state`, `@codemirror/view`, `@codemirror/commands`,
  `@codemirror/autocomplete`, `@codemirror/lint` (and `@codemirror/language` only if
  actually needed). Do not import the `codemirror` meta package or `basicSetup`.
  Update `yarn.lock`.
- Keep the cold JS entry free of CodeMirror. Load the text editor only on first
  activation of Text mode.
- Do not add test-only hooks, fixtures, or mode switches to production code.
- Do not commit. Record evidence in this ledger and update active docs.

### Planned implementation steps

1. **Keyboard navigation and direct token editing in structured mode**
   - Track the focused token through the existing structural path model.
   - Add arrow-key movement between visible token/operator buttons, Enter to edit the
     selected token, and Escape to close the focused editor or return focus to the
     formula line.
   - Support `[` / `{` inline completion (compatible columns/globals, filter input,
     ArrowUp/ArrowDown, Enter, Escape), numeric replacement for focused numeric
     literals, and operator symbol/keyword wrapping of the selected operand.
   - Support removing an operator (unwrap to a compatible sibling) and clearing a
     binary child (preserve the sibling), plus existing replacement/wrap controls.
   - Keep invalid focused fields visible and blocking rather than discarding them.
   - Keep Tab/Shift+Tab native focus order predictable.

2. **Draft-level undo and redo**
   - Record immutable draft snapshots for guided token edits, text edits, wrap/unwrap,
     clipboard replacements, and mode draft changes.
   - Support `Mod+Z`, `Mod+Shift+Z` / `Mod+Y`, plus accessible Undo/Redo controls in
     the Formula actions menu.
   - Preserve drafts and history across Structured ↔ Text mode changes.
   - Avoid recording no-op changes or changes during undo/redo restoration.

3. **Compact keyboard hint line**
   - Add one visible compact status line near the formula.
   - Show context for the active token/operator/cutoff or Text mode, including the
     current modifier-key shortcut label.

4. **Lazy CodeMirror Text mode**
   - Add a canvas-level `Structured` / `Text` mode control and `Mod+E` toggle.
   - Dynamically import a new `src/ui/formula-text-mode.tsx` module only on first Text
     activation.
   - Use CodeMirror `@codemirror/state`, `@codemirror/view`,
     `@codemirror/commands`, `@codemirror/autocomplete`, and `@codemirror/lint`.
   - Highlight formula tokens with existing `tokenizeFormula` kinds (columns, globals,
     literals, operations, groups).
   - Complete `[` column references and `{` globals with existing reference formatting.
   - Produce diagnostics from the existing parse → bind → prepare pipeline with source
     spans; mark spans in CodeMirror and show located plain-text errors in a compact
     status area.
   - Valid text updates the same Inspector draft and tree as Structured mode. Invalid
     text stays in the editor with diagnostics, preserves the last valid tree/draft, and
     is retained when switching back to Structured mode.
   - If the dynamic import fails, stay in Structured mode, show the failure near the
     mode control, and keep the draft editable.
   - Keep preview row picker, root value tag, overflow clipboard menu, and final
     Cancel/Apply available.

5. **Tests and verification**
   - Add a browser journey for keyboard-only navigation, `[`/`{` completion, literal
     replacement, operator wrapping/unwrapping, undo/redo, clipboard copy/paste into
     selected token, and final Apply.
   - Add Text mode journeys for lazy loading, valid edits round-tripping to the
     structured tree, explicit grouping, value tags, completion, paste, invalid text
     preservation, Cancel, and failed dynamic import fallback.
   - Keep existing affected browser and unit suites passing; update them only where the
     new keyboard/Text UI changes expected interactions.
   - Run `yarn typecheck`, `yarn build`, `yarn test`, `yarn measure:bundle`, and the
     affected Chromium suites. Record exact commands and outputs.
   - Capture the pre-change `yarn measure:bundle` baseline before editing so cold JS
     gzip and lazy chunk size can be compared.

6. **Documentation**
   - Update this ledger with actual changes, verification, bundle evidence,
     performance notes, and remaining limitations.
   - Update `docs/impl/261231_07-formula_editor_ui/README.md` stage status and
     `docs/implementation-tracker.md`.

## Implementation and review

- Structured is the default. The canvas supports keyboard token navigation, Enter/Escape
  focus movement, compatible column and global completion, numeric replacement,
  operator wrapping and unwrapping, clipboard actions, and a compact keyboard hint.
- Text mode replaces the structured controls and shows the CodeMirror editor and
  root value. It loads on first activation of Text or Mod+E. An import error keeps the
  Structured canvas usable. The modular CodeMirror dependencies are pinned in
  `package.json` and `yarn.lock`.
- One bounded Inspector history covers guided edits, Text edits, and clipboard
  replacements. Adjacent Text changes within the 120 ms preview debounce are
  grouped. The review removed CodeMirror's separate history, which could replay stale
  edits after switching modes or leave invalid text outside the Inspector history.
- Valid Text passes the existing parse, bind, and prepare pipeline before it updates
  the shared tree. Syntax, binding, and type errors now stay in Text with source
  diagnostics. Switching to Structured preserves both the last valid tree and the
  invalid Text draft. Apply validates the active mode. Applying valid Text before the
  debounce fires saves the current expression, and Cancel discards the session.
- Text completion shares the existing reference scanner and formatter. It replaces
  the whole reference when completing inside an existing pair of brackets or braces.
  Clipboard menu actions read and replace the visible Text draft, and real text inputs
  retain native clipboard handling.
- The review corrected keyboard focus on editor entry and exit, reused the guided
  operator change path, and replaced synthetic input dispatch for numeric entry
  with a normal draft edit. Production changes contain no test flags, fixtures, or
  hooks. Failed imports are simulated through browser request interception.
- The prompt source clarifies the single-surface requirement. Browser migrations use
  the visible editor and retain assertions for compact grouping, per-operand
  diagnostics, row tags, saved values, and captured replay. New assertions cover
  keyboard focus, lazy loading, shared undo/redo, type-invalid draft isolation,
  in-place completion, and immediate Apply. The currency diagnostic test still
  checks the affected structured operand by editing it through the guided field.

## Verification

Node `v26.7.0`, Yarn `1.22.22`, and local Chrome.

```sh
yarn typecheck
yarn build
node --experimental-strip-types --test tests/unit/formula{,-canvas,-values,-preview,-integration}.test.mjs tests/unit/world-formula.test.mjs
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  yarn test:browser --workers=1 \
  --grep-invert 'typed blank columns|group preview, export|group toolbar selects|filter toolbar applies' \
  tests/browser/{add-columns-06,calculated-column-12,expression-preview-03,formula-canvas-03,formula-editor-07,formula-keyboard-07,formula-preview-16,group-by-06,operator-inspector-0a,world-formula-03}.spec.ts
git diff --check HEAD
```

Typecheck, production build, 42 affected Node tests, 28 affected Chromium tests
(37.8 s), and the diff check passed. The browser selection covers authoring,
the generated-draw formula preview, formula-aware paging, and replay after a global edit.

## Bundle

Run `yarn build && yarn measure:bundle` in an archive of `d53cb81` with a local
copy of the installed dependencies, and again in the reviewed tree. Use the same
Node, Yarn, and Vite versions.

| Build | Exact total from `yarn measure:bundle` |
| --- | --- |
| Baseline `d53cb81` | `Cold JS gzip: 129201 bytes. All distinct JS gzip: 292732 bytes.` |
| Incoming Prompt 02 | `Cold JS gzip: 129223 bytes. All distinct JS gzip: 401505 bytes.` |
| Reviewed Prompt 02 | `Cold JS gzip: 129200 bytes. All distinct JS gzip: 401096 bytes.` |

The review changed the lazy import continuation to a direct `await`, which removed
the extra wrapper from Vite's shared preload helper. The cold total is one byte
below baseline because the updated entry compresses differently with new chunk
references. The no-increase requirement passes. The reviewed Text chunk
`assets/formula-text-mode-Dhxte6MW.js` is **327,063 B raw** and **104,170 B gzip**,
with `cold: false`. Chromium observed the chunk request only after first Text activation.

## Performance

The constant-time preview lookup from Prompt 01 still uses the picker position
with a stable-key fallback and keeps one selected key and position. The five-round
lookup benchmark used 100,000 rows and 5,000 selections with matching row objects
and positions. Median time was 1,522.140 ms for the pre-Prompt 01 linear path
(range 698.665–1,604.043 ms) and 0.285 ms for the reviewed position path
(range 0.153–0.474 ms), about **5,335×** for the lookup. [Lookup benchmark and reproduction](01-progress.md#preview-row-lookup)

Fixture A used 64 rows, 1,537 worlds, batch size 768, one cold handler request, and
five warm requests per build. The candidate matched the cumulative summary oracle
and captured replay. The production worker asset also matched `d53cb81` byte for byte.

| Build | Cold wall time | Warm wall time, median (range) | Peak charged backing |
| --- | ---: | ---: | ---: |
| Cumulative `aef1523` | 27.2586 ms | 13.8371 ms (13.2707–19.3737) | 1,329,408 B |
| Stage base `d53cb81` | 30.9804 ms | 14.9422 ms (14.7086–17.8629) | 9,042 B |
| Reviewed Prompt 02 | 20.9156 ms | 13.9041 ms (13.2315–17.3937) | 9,042 B |

The candidate retains the **147.0×** cumulative peak charged-backing reduction
with identical backing to the stage base. Warm handler speed is **1.00×** versus
the cumulative base and **1.07×** versus the stage base, with overlapping ranges.
Cold timings are single samples. The 100× elapsed gate remains open. Browser
journey elapsed time and process peak footprint were unmeasured.

```sh
review_dir=$(mktemp -d)
mkdir "$review_dir/cumulative" "$review_dir/base"
git archive aef1523 | tar -x -C "$review_dir/cumulative"
git archive d53cb81 | tar -x -C "$review_dir/base"
ARENA_BENCH_ROOT="$review_dir/cumulative" ARENA_BENCH_RUNS=5 \
  ARENA_BENCH_ORACLE_OUT="$review_dir/A-primary.json" \
  node --experimental-strip-types scripts/benchmark-planned-arena-stage4.mjs
ARENA_BENCH_ROOT="$review_dir/base" ARENA_BENCH_RUNS=5 \
  ARENA_BENCH_ORACLE_IN="$review_dir/A-primary.json" \
  node --experimental-strip-types scripts/benchmark-planned-arena-stage4.mjs
ARENA_BENCH_RUNS=5 ARENA_BENCH_ORACLE_IN="$review_dir/A-primary.json" \
  node --experimental-strip-types scripts/benchmark-planned-arena-stage4.mjs
```
