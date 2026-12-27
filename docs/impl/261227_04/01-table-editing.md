# Set 04 · Prompt 01 · Import, edit, and export a table

## Objective

Import, edit, and export a table.

## Prerequisites and reuse

Set 01 accepted. Reuse InputTable, stable IDs, Draft, diagnostics, and the Table surface.

## Scope

Implement CSV import/preview and typed mapping, clipboard paste, edits to cells and ranges, add/remove rows, add/rename/remove columns, type selection, validation, and CSV export. Use shared transactional commands and stable row and column IDs. Carry imported roster mappings into Quick.

## Out of scope

No full relational transformation UI, stochastic execution, or complete project serialization.

## Technical contracts

Distinguish missing/null from zero, preserve text IDs such as 001, and reject invalid typed edits without partially committing a range. Keep presentation-only sort and filter out of model edits.

## Acceptance

Browser-test CSV import, clipboard and range edits, columns and rows, invalid duplicate keys or conversions, and CSV export/reimport with the same logical values and types after mapping.

## Completion report

Record the change, commands and results, limitations, and remaining gate items in the stage STATUS.md.
