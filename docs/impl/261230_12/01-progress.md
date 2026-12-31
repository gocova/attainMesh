# Prompt 01 progress · Typed formula engine

The standalone domain engine passed independent review. Prompt 02 covers the existing table command, revisions, and replay. Prompt 03 covers the Inspector. [Prompt 01](01-typed-formula-engine.md) · [Formula contract](formula-contract.md)

## Implementation plan (saved before implementation)

1. **Versioned formula model** (`src/core/formula.ts`): define `FormulaPayload` (`version: 1`, discriminated `FormulaExpression`), fixed/column/global/unary/binary/conditional/range nodes, narrower fixed/global range cutoff leaves, `FormulaType` using existing value types/currency conventions, operations metadata shared with future editors, limits, diagnostics with source spans, and dependency/canonical-tree helpers. Keep the raw-name/spanned parse tree type separate from the stable-ID bound tree.
2. **Parser** (`parseFormula`): lexer and recursive-descent parser for `[columns]`, `{globals}`, escapes, decimal/scientific/percentage literals, JSON double-quoted strings, Boolean keywords, `MONEY`, `TRUE`/`FALSE`, function/keyword case normalization, `COLUMN_ID`/`GLOBAL_ID`, unary minus/NOT, left-associative arithmetic and Boolean operators, non-chainable comparisons with both `<>`/`!=` normalized, right-associative conditional/`IF`, and `RANGE` with fixed/global cutoff normalization. Report source spans for syntax, unknown function/name, arity, and invalid cutoff form; enforce text/depth/node/range limits.
3. **Structural validation** (`validateFormulaPayload`): validate unknown serialized input without trusting asserted types, reject mixed/unknown versions, malformed nodes, bad operations, non-finite numbers/currency, cycles/over-limit trees, and malformed range cutoffs/branches.
4. **Binder, type checker, and preparation** (`bindFormula`, `prepareFormula`, `compileFormula`): resolve names/IDs against the input column schema and current project-variable settings, detect missing/ambiguous names, gather dependencies across every branch including skipped ones, infer output type/currency and reject world-varying column inputs, validate arithmetic units via `arithmeticUnit`, comparisons, equality/currency, Boolean operators, conditionals, range cutoffs (finite, unit-compatible, strictly increasing), and `ROOT` degrees. Resolve globals/cutoffs once per compilation. Accept optional raw-node spans for authoring diagnostics.
5. **Canonical formatter** (`formatFormula`): format stable-ID trees into canonical text using display names or `COLUMN_ID`/`GLOBAL_ID` when ambiguous/missing, exact escaping, normalized `<>`/functions/ternaries/`RANGE`, and precedence/associativity parentheses so formatting and reparsing preserve the bound tree.
6. **Row evaluator** (`evaluateFormula`): evaluate prepared trees through an ID-based column reader without tokenizing, name resolution, or type discovery per row. Preserve lazy conditionals/AND/OR/range results, missing-value propagation, numeric domain/division-zero/non-finite null results, warning accumulation by warning code with affected-row deduplication and output-column attribution, and skipped-branch warning suppression.
7. **Legacy domain helper**: provide a pure helper decoding legacy `left`/`right`/`operation` calculations into the equivalent binary tree for future semantic equality, without editing persisted table commands in this prompt.
8. **Tests** (`tests/unit/formula.test.mjs`): focused Node tests for shapes/spans, escapes and name handling, precedence/associativity/alias normalization, all comparison spellings and currency rules, missing/non-finite/domain/division behavior, lazy conditionals/AND/OR/range and skipped warnings, fixed/global inclusive cutoffs and invalid thresholds/order/duplicates, dependencies from skipped branches, canonical parse/format round trips, limits, serialized payload rejection, dependencies/canonical equality, and the prompt’s independent numeric examples. Run `yarn typecheck`, focused formula tests, then the full Node suite and build; no browser needed for this domain-only prompt.

## Independent review

- The version 1 payload stores stable column and project-variable IDs. The raw parse tree retains spans for authoring diagnostics. Preparation reuses the existing unit rules and resolves globals, range cutoffs, and types before row evaluation. The evaluator reads by ID and short-circuits conditions, Boolean operators, and range results. Dependency collection covers every branch and cutoff.
- Fixed a saved-tree round-trip gap by adding the `RATIO(-1)` spelling for a negative fixed ratio. Prefix `-1` still represents unary minus. The formatter now falls back to compact text and shorter ID forms when spaced output would exceed the same parser limit. Serialized validation enforces the intrinsic text budget and returns a diagnostic for unsupported versions without trying to serialize them.
- Preparation now checks any `ROOT` degree it can resolve without row data, including nested calls and lazy branches. Dynamic invalid degrees still produce a row warning. The parser, formatter, and payload validator use the shared operation definitions.
- A single pass can tally warnings with constant storage, while callers that revisit rows can supply stable IDs for deduplication. The evaluator no longer creates a warning callback for every row.
- The production diff contains no test imports, fixtures, environment branches, or test hooks. The formula module depends on the table model types and shared unit resolver.

### Affected verification

```sh
npm run typecheck
node --experimental-strip-types --test tests/unit/formula.test.mjs tests/unit/calculated-column.test.mjs
```

Both commands passed. The 14 Node cases cover the four prompt examples, all seven comparisons with less/equal/greater operands, stable-ID reopening after renames, exact size boundaries, skipped reads and warnings, invalid constant and dynamic degrees, and malformed versioned inputs. Decoded legacy arithmetic matched the existing calculated-column fixtures for values, type, currency, and division warnings. Current verification covers the focused domain and legacy paths. The incoming implementation also reported 188 Node tests and a production build before review.

### Performance measurements

The incoming benchmark measured prepared row throughput only. It supplied neither an equivalent baseline nor memory data. Repository stage start `b6af94c` predates the formula engine. The comparison below uses the incoming uncommitted engine as the baseline and the revised engine as the candidate. The incoming `src/core/formula.ts` SHA-256 was `58b1351be084ce057149c254d738956ed96a1e8ee2b56e9e00a737365bc35fd6`.

Run the same benchmark script in both source trees. On Node v26.7.0, the review alternated baseline and candidate across three fresh processes per workload, with five measured trials after warm-up per process. The table gives medians of the three process medians for time and medians of the three process peaks for RSS. Parentheses show the ranges across processes.

```sh
node --expose-gc --experimental-strip-types scripts/benchmark-formula-stage1.mjs
FORMULA_BENCH_ROWS=1000000 FORMULA_BENCH_WORKLOAD=warning-heavy \
  node --expose-gc --experimental-strip-types scripts/benchmark-formula-stage1.mjs
```

| Workload | Prepared batch time, incoming → reviewed | Peak process RSS, incoming → reviewed |
| --- | --- | --- |
| Mixed, 200,000 rows | 16.24 → 15.20 ms (16.07–16.80 → 15.06–15.48), 1.07× | 111,552 → 103,936 KiB (104,848–112,080 → 103,744–105,744), 1.07× |
| Warning-heavy, 1,000,000 rows | 153.24 → 76.11 ms (150.39–156.15 → 75.88–77.98), 2.01× | 217,200 → 101,200 KiB (215,536–219,808 → 97,920–105,632), 2.15× |

Both engines matched an independent expected value on every row. The mixed case retained the total 321,723 and 5,741 division-by-zero rows. The warning-heavy case counted 1,000,000 division-by-zero rows. Mixed compile time was 0.177 → 0.185 ms median with overlapping trial ranges. The warning-heavy post-GC retained heap delta fell from about 42.9 MiB to near measurement noise after removing per-row warning entries. That delta is retained heap after a batch. Peak RSS includes Node, warm-up, and all trials. The 100× speed and peak-memory targets remain unverified, and the browser and worker formula paths enter scope with integration.
