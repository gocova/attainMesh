# Prompt 1. Implement the typed formula engine

Use the [formula contract](formula-contract.md) as the acceptance criteria. Implement the domain layer without wiring it into the Inspector or changing the persisted table command in this prompt.

1. Define the versioned formula types, parser, binder, and canonical formatter. Keep a raw-name/spanned parse representation separate from the stable-ID tree where that distinction is needed for error reporting. Expose the same operation definitions and input restrictions to the syntax layer and eventually the Inspector. Reuse the existing currency and numeric types and unit rules.
2. Implement tree validation and dependency collection, including nested conditionals and ranges. Validate unknown serialized input without trusting an asserted type. Infer output type, check references and types, and prepare resolved globals and cutoffs once per compilation. Reject malformed, over-limit, or unsupported payloads before evaluation.
3. Implement row evaluation with an ID-based column reader and a way to accumulate recoverable warnings. Preserve lazy conditionals and range results. Keep evaluation independent of the browser, project store, and graph. Row loops must not tokenize text, resolve names, or rediscover types.
4. Add focused Node tests for shapes, source spans, name and escape handling, precedence and alias normalization, exact type and currency rules, missing values, non-finite results, and short-circuit behavior. Include parse/format round trips, fixed and global inclusive cutoffs, invalid thresholds, and dependencies from skipped branches.

Use the following independent examples in the tests.

- With global ratio `0.6` and quota `50`, `({global_ratio} / 3) * [quota]` gives `10`.
- With `approved` true, `[approved] AND ([score] >= {target} OR [override]) ? [bonus] : MONEY(0, "USD")` can return the USD bonus. Use cases where only the right side of OR makes the condition true and where the condition is missing.
- Check all seven requested comparison spellings independently. Include both inequality spellings, equality of money in the same currency, and a mismatch diagnostic.
- For `RANGE([score], 0.2, [under_perf], {core_limit}, [core], [over_perf])` at `{core_limit} = 0.85`, selectors `0.2`, `0.85`, and `0.86` choose the first, second, and Otherwise results. A zero denominator in a result that is skipped adds no warning.

Run `npm run typecheck` and the new engine tests before proceeding.
