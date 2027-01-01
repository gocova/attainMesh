# Prompt 3. Build the Calculated column Inspector

Start from the completed [operator integration](02-operator-and-replay.md). Use the [formula contract](formula-contract.md) for typing, validation, and preview. Keep editing in the existing Inspector panel. Use the app's existing controls, styles, focus management, and graph revision actions.

## Entry points

Expose one **Calculated column** item in the operator catalog. Route **Add column → Calculated column**, selecting a calculation node, and **Edit selected calculation** to the same Inspector editor. The grid can expose **Edit calculation** from the computed column's actions when the defining step is available in the selected lineage. Resolve that step by column identity and lineage, and edit against its parent. If a column has been materialized into ordinary values and has no defining step in the selected lineage, omit the action.

Connect the Editor to existing Inspector settings and workspace commands in `src/ui/inspector.tsx`, `src/ui/main.tsx`, and `src/application/workspace.ts`. Remove the old inline calculated-column form when its entry points are routed. Keep the inline blank-column flow. Use the observed input revision and current variable settings for Apply. Save once through the workspace command, preserve the output column ID on edit, and follow the existing calculation revision/branch rules. Keep the draft visible and show the error if an apply attempt fails.

## Panel layout

> The layouts below record this original prompt. For current placement and controls, use the [shared Inspector header](../261227_0A/OPERATOR-EDITOR-ADDENDUM.md#inspector-authoring-requirement) and [formula interaction specification](../270101_0b/formula-interaction.md). They supersede the bottom action row and earlier source and operation controls below.

Put the output name, mode selector, and formula bar above the guided controls. Put the inferred output type and first five preview rows below them, followed by Cancel and Apply. Allow the formula to wrap within the Inspector. Use one input picker with the source options allowed at that position. Filled inputs can expose **Add operation** to wrap the existing operand instead of losing it.

### Expression

```text
Column name   [ Adjusted quota                     ]
Mode          [ Expression ▾                       ]
Formula       ({global_ratio} / 3) * [quota]

Left          [ Expression ▾ ]  ▾ {global_ratio} / 3
                Left       [ Global ▾ ] [ global_ratio ▾ ]
                Operation  [ Divide ▾ ]
                Right      [ Fixed  ▾ ] [ 3              ]
Operation     [ Multiply ▾ ]
Right         [ Column ▾ ]      [ quota ▾ ]

Preview       Ratio · first five rows
                                      [Cancel] [Apply]
```

Render unary and binary operations with one or two slots as appropriate. Offer all requested comparison spellings through typing and the binary selector, grouping the two not-equal spellings as one choice. Allow nested unary, binary, conditional, and range expressions in expanded slots where the formula permits them. Collapse slots to a readable expression summary. Preserve selections when wrapping an operand.

### If / else

```text
Column name   [ Payout                             ]
Mode          [ If / else ▾                        ]
Formula       [approved] AND ([score] >= {target}
              OR [override]) ? [bonus] : MONEY(0, "USD")

Condition     [ Expression ▾ ]  ▸ [approved] AND (…)
Then          [ Column ▾ ]      [ bonus ▾ ]
Else          [ Fixed  ▾ ]      [ 0 USD   ]

Preview       USD · first five rows
                                      [Cancel] [Apply]
```

The Condition selector offers **Column** and **Expression**. Column shows Boolean columns. Expression opens the regular nested editor and validates its result as Boolean. It must handle a Boolean expression with multiple comparisons, Boolean columns, NOT, AND/OR, grouped subexpressions, and nested conditionals. Then and Else use the normal input picker. The output type comes from the formula. Make the currency explicit in a fixed money result.

### Range switch

```text
Column name   [ Performance payout                 ]
Mode          [ Range switch ▾                     ]
Formula       RANGE([score], 0.2, [under_perf],
                    {core_limit}, [core], [over_perf])

Compare       [ Column ▾ ] [ score ▾ ]

Up to, inclusive                 Return
[ Fixed  ▾ ] [ 0.20       ]      [ Column ▾ ] [ under_perf ▾ ]
  ≤ 0.20
[ Global ▾ ] [ core_limit ]      [ Column ▾ ] [ core ▾       ]
  Current 0.85 · > 0.20 and ≤ 0.85

[+ Add cutoff]
Otherwise                        [ Column ▾ ] [ over_perf ▾ ]
  > 0.85

Preview       First five rows
                                      [Cancel] [Apply]
```

Use **Fixed** and compatible **Global** choices for cutoffs. Compare, Return, and Otherwise use the regular input picker. Add and remove cutoff rows. Keep authored order and show an inline error on the first cutoff that is incompatible or fails to exceed the previous value. Show resolved global values and effective intervals when valid. Require at least one cutoff row and Otherwise before Apply. Display percentages using the project's conventions while retaining fractional values in the formula.

## Draft and typing behavior

- Maintain one valid bound tree plus incomplete draft state. Guided edits render canonical text. Valid text updates the tree and guide, including the top-level mode if the root changes. An invalid or incomplete text edit stays visible with a located error. Keep the last valid guide visible as needed, with Apply disabled and no preview presented as current for the invalid text.
- Offer whole-formula typing and a text action for a single expression slot. In either place, `[` opens column suggestions and `{` opens globals from the relevant context. Support keyboard selection, escaping, nested syntax, and compatible type filtering where known. Bind selections to stable IDs. Preserve the text and caret while the user types.
- Allow switching mode with a sensible starting draft. When moving to a new mode, keep the existing valid expression in the new mode's first compatible slot where possible. Preserve each mode's unsaved draft for the lifetime of the Inspector so switching back restores work. Derive the saved mode from the resulting root. Cancel leaves saved history untouched.
- Preview through the shared formula preparation and evaluation path, using the first five rows and resolved globals for the currently observed input. Include inferred type, representative results, and preview warnings. Show valid type information for empty inputs. Avoid running the full table transform on every keystroke. Validate again at commit.
- Support keyboard navigation, nested-slot expand/collapse, focus on the first invalid field or text span when required, and accessible labels for duplicate row controls. Ensure deeply nested expressions remain usable at the existing Inspector width.

## Browser acceptance

Update the existing calculated-column browser journeys for Inspector editing. Add journeys that create the nested quota example with the guide, edit one operand in text, reopen it, and see the same expression and values. Create IF with a Boolean column and then with a compound Boolean formula. Create Range switch with a fixed and global cutoff and verify inclusive boundaries and Otherwise. Verify incomplete typing, invalid cutoff order, read-only computed cells, previews, cancel, revision reopen, and both creation and edit handoffs. Verify global change and old captured run behavior at the relevant integration boundary.

Run type checking, the full Node suite, the affected browser specs, and a production build. Report any unverified paths in the implementation handoff.
