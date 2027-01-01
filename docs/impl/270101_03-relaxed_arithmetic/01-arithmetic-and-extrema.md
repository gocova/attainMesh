# Prompt 01 · Relax arithmetic and add formula extrema

Extend Calculated column arithmetic in the Structured and Text editors. Start from the [unit rules](../../../src/core/units.ts), [formula engine](../../../src/core/formula.ts), [table calculation model](../../../src/model/table.ts), and [Calculated column Inspector](../../../src/ui/calculated-column-inspector.tsx).

## Numeric contract

`R` means ratio and `M(X)` means money in currency `X`. Each row lists the operands in authored order. Use the ordinary numeric operation on the stored values and infer the output from this table.

| Left and right inputs | `+` | `-` | `*` | `/` | `MIN` and `MAX` |
| --- | --- | --- | --- | --- | --- |
| `R`, `R` | `R` | `R` | `R` | `R` | `R` |
| `M(X)`, `R` | `M(X)` | `M(X)` | `M(X)` | `M(X)` | Reject |
| `R`, `M(X)` | `M(X)` | `M(X)` | `M(X)` | `R` | Reject |
| `M(X)`, `M(X)` | `M(X)` | `M(X)` | `M(X)` | `R` | `M(X)` |
| `M(X)`, `M(Y)` where `X` differs from `Y` | Reject | Reject | Reject | Reject | Reject |

- Same-currency multiplication labels the numeric product with that currency. Ratio divided by money yields a bare numeric quotient tagged as ratio. With a quota of USD 100 and an attainment of USD 80, `[Quota] * [Attainment]` yields USD 8,000 and `[Quota] / [Attainment]` yields ratio `1.25`. `[Quota] + 10%` yields USD 100.10 because percentages are stored as fractions. `[Quota] * (1 + 10%)` yields USD 110.
- Add binary `MIN(left, right)` and `MAX(left, right)` as numeric selection functions. Require matching types and currencies because the functions order their operands. If either required operand is null, return null. Keep the existing restrictions for ordering and equality comparisons, range selectors and cutoffs, and `IF` and `RANGE` result branches. Keep existing rules for unary operations, powers, roots, and Boolean logic.
- Use one arithmetic compatibility and result rule for formula preparation, legacy Calculated column validation, and editor guidance. Scope the relaxed matrix to Calculated column. The general columnar operators support arbitrary unit strings, and `max` currently delegates to the addition rule. Keep their existing unit behavior. Preserve saved formula and legacy command readability, stable references, and existing valid output metadata.

## Editing and execution

- Offer ratios and matching-currency money alongside a money sibling. Offer ratios and money in any currency alongside a ratio sibling for the four arithmetic operators. Filter `MIN` and `MAX` to matching units. Derive picker, autocomplete, literal choices, paste and slot validation, operator availability, and diagnostics from the same compatibility rules. Plain numeric literals remain ratios. Show the inferred output type and currency before Apply.
- Support nested extrema in Structured and Text. Include operation help, canonical syntax, selection and value tracing, copy and paste, and reopening saved formulas. Preserve the established null, divide-by-zero, non-finite result, and lazy-branch semantics. Resolve types before the row loop.

## Acceptance

- Cover the full matrix with type and value assertions, including ordered subtraction and division, incompatible currencies, mixed extrema, and divide by zero. Confirm that comparisons, cutoffs, and branch results still reject mismatched types or currencies. Exercise fixed values, globals, invariant columns, and generated column dependencies.
- Create a calculated column named `Attainment` with the formula `[Draw] * [Quota]`, then create `[Quota] * [Attainment]` in Structured and reopen it in Text. Check exact values and USD output. Exercise the equivalent legacy arithmetic path and a pre-existing saved formula.
- Verify that a known active draw yields the same preview and recalculated result, and that matching captured worlds produce the same row values, types, nulls, and warnings in simulation and replay. Use stable row and world identities and include at least two distinct worlds. Extend existing [formula tests](../../../tests/unit/formula.test.mjs), [legacy tests](../../../tests/unit/calculated-column.test.mjs), [world formula tests](../../../tests/unit/world-formula.test.mjs), and the relevant editor suites.
