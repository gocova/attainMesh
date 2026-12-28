# Set 0D · Prompt 04 · Verify the portable local browser release

## Objective

Verify the portable local browser release.

## Prerequisites and reuse

Policy and commercial workflow gates pass. Reuse draft structures, versioned run metadata, and the existing build and browser harness.

## Scope

Implement validated versioned project export/import with stable IDs and logical graph, and exercise the release build with beginner and advanced workflows, paired results, and round-trip replay.

## Out of scope

No public publishing, remote service, cloud sync, XLSX, or external telemetry.

## Technical contracts

Document file version and compatibility behavior. Explicitly reject unsupported imports without losing the open project. Keep authoring and simulation requests local and bundle runtime dependencies.

## Acceptance

From a fresh browser session load the static build, configure the synthetic model and two policies, export and reopen it, reproduce the chosen world, and inspect outbound requests using synthetic data. Record bundle, responsiveness, and representative worker time/memory measurements against the spec.

Verify the node authoring steps use the Inspector, including entry from a spreadsheet column and the graph toolbar. After import, open saved nodes in the Inspector and check their typed parameters and bindings against the round-tripped outputs. Follow the [shared Inspector contract](../COMMON-PROMPT-261227.md#architecture-and-product-gates).

## Completion report

Record the change, commands and results, limitations, and remaining gate items in the stage STATUS.md.
