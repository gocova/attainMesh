# Formula contract

## Authored data and editor modes

Keep the legacy payload with `left`, `right`, and `operation` readable. New or changed calculations use a versioned formula payload alongside the existing output ID and label. Decode a legacy calculation into the equivalent binary tree using its column IDs. Keep semantic equality across formats so opening an old calculation and applying an equivalent draft leaves the revision alone. Reject mixed and unknown payload versions at the typed boundary.

Store one discriminated expression tree per formula. Derive the Inspector mode from the root. A conditional root opens If / else, a range root opens Range switch, and other roots open Expression. The currently selected tab and incomplete inputs belong to the draft. Persist the formula tree with stable column and project variable IDs.

The authored command stores the version and tree under `formula`. Realized calculated columns include the resolved `formulaVariables` they need for edits that start from a stored snapshot. A select or resize operation that retains a calculated output and drops a required input keeps the current values and removes the recipe. Reordering a full layout leaves values and dependencies intact. Recalculation follows dependency order independently of the displayed column order.

| Node | Contents |
| --- | --- |
| Fixed | Typed finite number, money amount and currency, Boolean, or text |
| Column | Column ID from the input table revision |
| Global | Project variable ID |
| Unary | Operation and one child |
| Binary | Operation and two children |
| Conditional | Condition, then expression, and else expression |
| Convert | Money amount expression, ratio rate expression, and fixed three-letter target currency code |
| Range | Selector expression, ordered cutoff/result pairs, and required Otherwise expression |

Represent a cutoff as a fixed or global leaf in its own narrower type. Conditions in the Inspector offer Boolean column and Boolean expression. A direct global or Boolean literal can still participate in a larger Boolean expression, for example `NOT {disabled}`. Typed formulas may also express a Boolean global or literal as the condition. The guide opens such a condition as an Expression.

Expose a common way to enumerate column and global IDs, compare canonical trees, and validate the serialized shape. Gather dependencies from every branch, including branches that are skipped on a given row. Compile against the input schema and the settings for the current operation before entering the row loop. Keep source spans and raw text in the editor for diagnostics.

A reference can read a generated column or a calculated column that varies by world. Any dependency on a world-varying column makes the result world-varying and read-only. Current world-column storage supports nullable ratio and money results. Boolean and text can still appear inside these formulas, for example as conditions of a numeric result. Invariant calculated outputs can use all existing types and keep the row-local path.

Resolve world inputs against the selected input revision. The Inspector and regular table read the active authoring draw, while simulation and captured replay read the requested world. Read by the logical row order of the input table, including after a sort or filter. Deduplicate calculation warnings by input row and warning code within each world execution. World previews use checked full replay for lineages with world-varying calculations. [Prompt 02 evidence](../261231_03-draw_and_formula_improvements/02-progress.md)

## Operation and type rules

Use the existing table types `ratio`, `money`, `boolean`, and `text`. Map Number and Percentage globals to ratio, using stored fractional percentages. Boolean and Text globals keep their types. Infer the output type and money currency and show them in the Inspector. Branch results must share a type and, for money, a currency. Give an incompatibility diagnostic on the operand or result that needs correction.

| Operations | Type rule |
| --- | --- |
| Unary minus | Ratio or money. Preserve the input type and currency. |
| `ABS`, `SQUARE`, `SQRT` | ABS preserves ratio or money. SQUARE and SQRT accept ratio and return ratio. |
| `NOT` | Boolean input and output. |
| `+`, `-`, `*`, `/` | Two ratios yield a ratio. Addition, subtraction, and multiplication yield money if either operand is money. Division yields money for money ÷ ratio and yields a ratio for all other compatible pairs. Two money operands must have the same currency. Calculated columns and editor guidance use [`calculationUnit`](../../../src/core/units.ts). General columnar operators retain `arithmeticUnit`. |
| `MIN(left, right)`, `MAX(left, right)` | Both operands must be numeric with matching types and currencies (`ratio`/`ratio` or same-currency money/money). Return that common type. Either required null returns null. |
| `CONVERT(amount, rate, "EUR")` | `amount` must be money, `rate` must be ratio, and the target must be a fixed three-uppercase-letter currency code. Multiply the amount by the rate in target currency per source unit. Percentage globals supply their stored fraction. Return money in the target currency. Either required null returns null. With both present, zero or negative rates return null with a `numeric-domain` warning. Non-finite column values and products follow the existing `non-finite` warning path. |
| `POW(base, exponent)`, `ROOT(value, degree)` | Both operands and the result are ratio. ROOT requires a positive integer degree. Preparation rejects invalid degrees it can resolve without row data. An invalid degree supplied by a row produces a numeric domain warning. Negative radicands are valid for odd degrees. |
| `>`, `<`, `>=`, `<=` | Numeric values with the same unit or currency. Return Boolean. |
| `==`, `<>`, `!=` | Compare matching types and currencies with exact equality. Normalize both inequality spellings to the same operation and format it as `<>`. Return Boolean. |
| `AND`, `OR` | Boolean operands and result. Evaluate left to right. Skip the right side when false already decides AND or true already decides OR. |

IF requires a Boolean condition and evaluates only the chosen result. A null condition yields null. Numeric, Boolean, and text operations propagate missing values when they need that operand. A missing left operand of AND or OR yields null. A missing required right operand yields null.

Range requires a numeric selector and at least one cutoff/result pair. Cutoffs must be finite, have the selector's unit, and be strictly increasing in authored order. Resolve them once per settings context before processing rows. Validate missing values, types, currencies, duplicates, and ordering even when the input table is empty. For a non-null selector, use the first cutoff equal to or above the selector. Evaluate only that result, or Otherwise if the selector exceeds every cutoff. A null selector yields null. An invalid cutoff is a formula/configuration error.

Report numeric domain errors, division by zero, and non-finite computed results as null with a warning for that output. A missing operand alone produces null without a warning. Attribute warnings to the output column and count affected rows once per warning code. Preserve the existing division-by-zero behavior and diagnostic code for legacy commands. The evaluator must not warn about a skipped branch.

Use one warning collector per output column. A single pass over distinct rows can omit row IDs and accumulate counts in constant space. Supply stable row IDs when the same collector can receive repeated evaluations of a row.

## Typed formula syntax

- Column names use `[name]`. Global names use `{name}`. Match exact display names against the selected input revision and current settings. Support escaped delimiters and backslashes. If a name is ambiguous, require selection through autocomplete. The formatter and autocomplete can use `COLUMN_ID("…")` or `GLOBAL_ID("…")` to round-trip a specific reference in that case. These forms resolve against the same context and are subject to the same validation.
- Literals include finite decimal or scientific notation, optional percentage suffix, `TRUE`, `FALSE`, double-quoted strings with JSON escapes, and money literals such as `MONEY(0, "USD")`. MONEY takes a signed numeric literal and an explicit valid currency. A raw number has ratio type. Use `RATIO(-1)` to spell a fixed negative ratio leaf. The prefix expression `-1` keeps its unary operation, and signed range cutoffs normalize to fixed leaves. Treat function and Boolean keyword casing as interchangeable. Display names retain their original case.
- `CONVERT(amount, rate, "EUR")` takes a money expression, a ratio expression, and a quoted three-uppercase-letter target currency code. The canonical formatter preserves the target code and both operand expressions.
- Precedence from tightest to loosest is grouped expressions and calls, prefix minus and NOT, multiplication and division, addition and subtraction, relational comparisons, equality comparisons, AND, OR, and conditional. Arithmetic and binary Boolean operations associate left. A relational/equality expression that chains comparisons requires explicit grouping. Conditional associates right.
- Support `condition ? then : else` and `IF(condition, then, else)`, with the same tree for both. The canonical formatter uses `? :`. Use named calls for SQUARE, SQRT, ABS, POW, ROOT, MIN, and MAX. A negative prefix is distinct from subtraction.
- Range text uses `RANGE(selector, cutoff1, result1, …, otherwise)`. Require at least four arguments and complete cutoff/result pairs. Resolve each cutoff only as a fixed value or global reference.
- Report errors with source spans for malformed syntax, unknown names or functions, wrong arity, invalid cutoff forms, and type errors. The authoring limits are 4,096 UTF-16 code units, tree depth 32, 256 expression nodes, and 32 range pairs per range. Deserialization enforces the same tree limits and rejects a tree that exceeds the text budget even with shortest-possible references. Preparation checks the text budget with the actual schema and globals. Evaluate only supported nodes with ordinary code. Use no dynamic JavaScript evaluation.

Canonical text must parse to the same bound tree in the same context, including nesting, unary minus, and renamed references. If the spaced form exceeds the text budget, the formatter uses compact syntax and may use a shorter ID reference. Keep the user's current text and cursor during editing. Canonical formatting is for display after a guided edit, reopening, or an explicit formatting action.
