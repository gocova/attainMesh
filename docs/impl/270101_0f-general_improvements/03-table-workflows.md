# Prompt 03 — New table, CSV replacement, and world preview removal

Follow the [stage plan](README.md). Trace table creation and import in `src/ui/main.tsx`, `src/ui/csv-import.tsx`, and `src/application/workspace.ts`. Inspect the table graph refresh and compiler paths before designing replacement.

## Create a table at its final starting size

- Route **Get started** and the Table editor's **New table** through the same Inspector. An existing project's **Open workspace** still opens its workspace. For an empty workspace it opens the same New table draft without creating a placeholder table.
- Include name, row count and column count, with a size summary. Reuse Resize table's count constraints and the model's table size checks. Validate before allocating the table. Apply creates one initial source at the requested size, selects it, and opens the grid. Cancel restores focus and leaves the current project and data untouched. Keep the existing protection for unapplied cell edits.

## Replace table from CSV

- Place **Replace table from CSV…** beside **New table** when a replacement target can be resolved. Name the source being replaced in the import flow. If a derived revision is on screen, identify its source explicitly and require a clear choice when there is more than one candidate. Reuse the existing local CSV parsing, mapping, and validation flow.
- Require an unambiguous mapping for every authored source column. Allow extra columns and different row counts. Validate required types and currencies where applicable, plus key constraints and rows addressed by downstream steps. Preserve stable IDs for mapped columns. Preserve row identity by matching existing keys where available. Use the existing row-key rules for unkeyed tables and surface incompatible row-addressed edits during preflight.
- Define live scope before proposing the transaction. Include all live authoring descendants and dependent program bindings to the replaced source, across both table inputs and across tables. Historical revisions, explicit historical pins, and captured runs retain the old values. Existing concrete revision IDs may be structural references in the DAG. Interpret those using their authoring role and the existing versioning semantics.
- Preflight every affected live branch against the candidate data with the existing validation and authoring planner, including joins, calculated columns, and generated-column bindings. If any branch fails, reject the entire replacement, keep the existing source and all branch outputs, and list the failing steps by badge with actionable messages. If all pass, publish one new source revision under the same table identity and refresh all affected live branches in the same commit. Preserve live logical node identities and badges. Retain the prior revision payloads with unambiguous historical lineage. Reuse structural sharing and prevent stale preflight results if the project changes before Apply.
- Reuse the validated candidate for commit where safe. Keep parsing and recomputation bounded, especially for wide inputs and fan-out. Cancel or failed preflight should release temporary data. Retain no world-expanded output for authoring preflight. Keep the existing **Import CSV** workflow for attaching a new table.

## Remove the dedicated Preview world mode

- Remove the table mode, toolbar button, and feature-only selection, paging, UI component, styles, services, and worker requests. Trace their callers before removal. Distinguish dedicated table-preview paging from ordinary grid active draw, formula row previews, simulation, and result replay. Keep shared planning, execution and snapshot code used by those surviving paths.
- Replace feature-only browser coverage with assertions on absence of the mode and surviving behavior. Move any simulation or replay checks that currently enter through the removed UI to surviving entry points or lower-layer tests. Retire benchmark entry points that depend exclusively on the removed contract where applicable, keeping historical evidence reproducible from the recorded revisions.

## Verify

Cover creation from both entry points, zero-row and limit behavior supported by the existing model, Cancel, replacement with reordered and extra columns, missing or duplicate mappings, type and key failures, and a split DAG with one failing branch that rejects the complete operation. Check that successful replacement refreshes all live descendants, while historical browsing and captured replay return the prior results. Exercise ordinary active draw and redraw, formula previews, fresh simulation, cancellation, and result replay in Chromium. Compare performance against the stage baseline using the surviving paths and a large fan-out replacement fixture.
