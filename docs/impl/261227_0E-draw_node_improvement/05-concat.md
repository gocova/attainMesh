# Set 0E · Prompt 05 · Concatenate tables by rows or columns

## Objective

Combine two table revisions with explicit vertical and horizontal concat semantics.

## Prerequisites and reuse

[Prompt 04](04-sort-rows.md) supplies committed row ordering. Reuse the existing two-input revision picker, graph edges and validation, typed table schemas, [Inspector authoring rules](../261227_0A/OPERATOR-EDITOR-ADDENDUM.md), and [world preview](03-world-preview.md).

## Scope

Add one **Concat** palette operator with an Inspector that selects Input A, Input B, and one mode. Preview the output shape and a bounded sample before Apply. Apply creates one selectable node with two input links and one derived revision.

| Mode | Inspector and output |
|---|---|
| **Append rows** | Show an explicit column mapping and check compatible types and units. Stack A's rows followed by B's and preserve duplicate data rows. By default, require all visible columns to be mapped. The **Include unmatched columns** option adds unmatched columns and fills absent cells with null. |
| **Add columns side by side** | Pair the rows by committed input position and require equal row counts. Keep A's row identities and order. Let users rename or omit conflicting B columns in the Inspector. Show a sample of the row pairing. Use **Join Tables** for matching a business key. |

## Technical contracts

Persist input revision IDs and column mappings by stable IDs. In Append rows, preserve distinct internal row identities for every output row, including duplicate business keys or the same source row appearing in both inputs. Keep business key metadata only where its uniqueness contract still holds. Validate mappings and output size before committing.

In side-by-side mode, row counts are the only row-pairing requirement. Row identities and displayed grid sort state play no role in matching. Validate realized row counts, including after an upstream filter. A mismatch reports the two counts and blocks the operation atomically. Carry output row IDs and order from Input A and persist column conflict resolutions with the operation.

For both modes, preserve validity and pair world-varying data on shared world identities in the same run. Broadcast invariant values across those worlds. Apply the same mappings during single-world replay and batch execution.

## Acceptance

1. Append two inputs with columns in different orders, duplicate data rows, and an unmatched column. Verify the explicit mapping, A-then-B order, distinct internal IDs, and exact row tally. Verify the unmatched column is accepted only with the opt-in and that its missing cells are null. Reject incompatible types or currencies.
2. Concatenate equal-length inputs with different row IDs and verify position-by-position pairing and preservation of A's identities. Resolve a column name conflict in the Inspector. Reject unequal row counts, including a mismatch caused by an upstream filter. Check the empty-input cases in both modes.
3. Sort both inputs by a unique employee key and verify the intended pairing. Change display-only sorting and verify it leaves the result unchanged. Confirm **Join Tables** still performs key-based matching.
4. Concatenate invariant and generated data. Compare exact output values and validity in a batch and in selected-world replay for both modes. Verify that both input links, the output revision, and the Inspector configuration reopen correctly.

## Completion report

Record the concat evidence and the [stage acceptance](README.md#stage-acceptance) results in [STATUS.md](STATUS.md).

## Implementation handoff

Concat stores both input revisions, the mode, stable column mappings, and output names. Append uses A’s visible-column order followed by opted-in unmatched B columns. Duplicate data stays intact. B rows get distinct deterministic identities, and append retains A’s business key when the complete output has visible, nonempty, unique key values. Side-by-side pairs realized positions and retains A’s order and identities.

The Inspector suggests mappings for compatible columns with matching names and reserves unique default names for B columns. Each mode keeps its settings while the inputs stay the same. Saved settings reopen in the Inspector and a changed configuration creates a branch.

The bounded Inspector sample and authoring CSV contain shared cells. Columns that vary by world are available in world preview after Apply. Side-by-side shares backing buffers and append allocates budgeted buffers to combine or broadcast values. See the [independent review](STATUS.md#prompt-05-independent-review).
