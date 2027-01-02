# Prompt 04 — Operator improvements

Follow the [stage plan](README.md). Use the shared Inspector header and route updates through the existing command, validation, planner, and authoring paths. Cover creation and editing from each applicable toolbar, grid, and selected node entry point.

## Generate column

- Add **Display decimal places** with a bounded integer setting, a default, and a clear validation message. Use it for Generate column's numeric presentation in the Inspector and the displayed generated column in the grid. Persist the preference with the relevant column or node identity as presentation metadata. Older projects use the default. Reopening the Inspector restores a saved choice and Cancel discards a draft preference.
- Normalize a displayed negative zero to zero and keep small numbers within the layout. Preserve full numeric values in the generated buffers, calculations, simulation, replay, and existing export semantics. A change to display precision does not regenerate or invalidate a draw.

## Calculated column

- Add the binary text concatenation operator `&` to formula Text and Structured modes, including the operation picker, guided editing, validation, formatting, and undo. In the formula grammar put it below arithmetic and above comparisons, with left-associative chaining. Support two sources per operator, including literals, columns and variables. Use text output, convert null to empty text and convert numeric and boolean operands deterministically through the shared evaluator. Keep the existing restrictions on world-varying text results and provide a clear diagnostic for unsupported formulas.
- Bound numeric preview tags to a few decimals and to the available width. Default to at most three fractional digits with the unrounded value accessible on hover and keyboard focus. Use compact handling for very small or large values, and preserve text tag truncation and existing pending or warning states. Presentation formatting must never feed the evaluator.

## Filter

- Add **Contains** to the text-column filter choices. Match literal substrings case-insensitively by default. Treat punctuation as literal and null cells as no match. Require a nonempty search term. Use the same typed filter command and predicate for Inspector match counts, table authoring, execution, and captured replay. Prepare the normalized search value once per evaluation and avoid allocating a normalized copy of the column.

## Select columns

- Route the operator rail action and saved Select columns nodes to a dedicated Inspector. Remove its JSON rail marking. Show the chosen input table and an ordered list of visible source columns. Initialize from the saved selection when editing and keep excluded columns available in the list. Use stable column IDs across sorting and inclusion changes.
- Give each row a drag handle, a selection checkbox for bulk movement, and an accessible eye toggle for output inclusion. Include **Include all**, **Exclude all**, **Move up**, and **Move down** controls. Moving selected rows preserves their relative order. Provide a keyboard alternative to drag. Keep selection and inclusion independent.
- Show the included count. Disable Apply while every column is excluded, using the current projection contract. Call out existing consequences of excluding keys or formula dependencies where applicable. Apply the ordered included IDs through the existing Select command. Keep a semantic no-op unchanged and Cancel local.

## Verify

Exercise preview precision at zero and around a rounding boundary, including negative zero, and compare exact downstream values before and after a display-only edit. Check formula parse and format round trips, mixed arithmetic precedence, saved formulas, nulls and structured editing, compatible and unsupported types, and replay. Test Contains with casing, punctuation, nulls, an empty search, and large input. Test Select columns with drag and keyboard reorder, bulk actions, exclusions, re-inclusion, formula dependencies, input switching, and reopening a saved node. Use equivalent output checks when timing filter and formula changes and confirm the existing numeric fast paths keep their speed and memory behavior.
