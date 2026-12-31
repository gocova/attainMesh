# Prompt 02 · Support generated formula inputs and typed arithmetic

Allow Calculated column formulas to consume generated values from the selected input revision. A formula using a generated value evaluates against the matching row and world. Share operand compatibility across structured pickers, pasted formulas, preparation, and execution.

Start with [formula preparation and evaluation](../../../src/core/formula.ts), [`arithmeticUnit`](../../../src/core/units.ts), the [calculate-column operator](../../../src/core/operators/table-commands.ts), and [table preview execution](../../../src/services/table-preview-execution.ts). Preserve the saved expression tree, stable reference IDs, and legacy payload compatibility.

## World-varying inputs

- Replace the blanket rejection of world-varying operands with validation against an execution context that supplies their values. Make compatible generated columns available everywhere a column reference is allowed, including nested operands and paste binding. Apply the same rules to calculated columns that themselves vary by world. Keep existing visibility, type, self-reference, and dependency checks.
- Propagate world variance through formula dependencies. A formula that depends on a world-varying column produces a world-varying, read-only result. Formulas whose inputs are invariant keep their current behavior and reuse. Project values remain resolved in the settings or snapshot supplying the formula. Use the active authoring draw for the regular table and formula preview, and the requested worlds for real simulations and captured replay.
- Evaluate through the existing formula engine and world-aware table execution paths. Align columns by stable row and world identities, carry nulls and validity, and preserve formula short-circuiting and diagnostics. Make optimized preview and simulation paths honor those semantics or use their existing checked fallback. Unsupported downstream contexts should report the applicable restriction instead of treating a sampled value as invariant.

## Numeric compatibility

Use the existing dimensional rules for `ratio` (scalar) and `money`. Offer compatible combinations in either operand order where the operation permits them. A fixed value, project value, ordinary column, or generated column of the same type follows the same rule.

| Operation | Accepted numeric combinations and result |
| --- | --- |
| Add or subtract | Scalar with scalar yields scalar. Money with matching currency yields money. Use a fixed money amount with an explicit currency to add or subtract a literal amount. |
| Multiply | Scalar with scalar yields scalar. Scalar times money, in either order, yields money in the operand's currency. |
| Divide | Scalar divided by scalar yields scalar. Money divided by scalar preserves the currency. Money divided by money in the same currency yields scalar. |
| Compare | Numeric operands use matching units or currencies. Preserve existing equality rules for text and Boolean operands. |

Reject cross-currency money operands without implicit conversion. Keep each operator's current representation limits, including scalar-only `POW` and `ROOT`. Expose the inferred result type and currency and show an actionable error at the conflicting operand. Picker guidance and typed validation must agree, including when changing an existing operation or one of its operands.

## Acceptance

- Use `[draw] * [quota_usd]` and `[quota_usd] * [draw]`. Verify both yield USD in every requested world. Verify chained formulas, an unrelated invariant formula, nulls, and lazy conditional or range output. Compare the authoring result with the matching draw and compare multi-world execution with captured replay across batch sizes.
- Verify money divided by scalar, same-currency money division, and same-currency addition. Cover incompatible currency, mixed addition without an explicit money amount, and unsupported operand orders. Include a nested formula and each reference source relevant to the picker.
- Run the formula, integration, simulation, and preview tests. Check legacy read and replay behavior, preservation of stable column IDs, and the existing preview guarantees for invariant formulas.
