# Set 01 · Prompt 02 · Execute a minimal typed DAG

## Objective

Execute a minimal typed DAG.

## Prerequisites and reuse

Accepted migration baseline. Reuse existing project IDs, diagnostics, run boundary, and fixture regression suite.

## Scope

Implement the [operator lifecycle](../OPERATOR-LIFECYCLE-261227.md), typed column descriptors and minimal buffer access and ownership. Add a source operator, arithmetic including broadcast multiply, and dependency execution for a small DAG.

## Out of scope

No custom VM, allocator, WASM bridge, full relational library, worker, or editor integration.

## Technical contracts

Support scalar/entity/world/world-by-entity shape metadata, stable axis identities, explicit validity, and world-major Float64 views. Distinguish inherited and produced buffers. Propagate partial schemas and errors through typed diagnostics.

## Acceptance

Prove schema propagation without materialization, structured rejection of invalid graphs and mismatched row identity, independent arithmetic expectations over two worlds, output-schema agreement, identical preview and batch results, and quota sharing.

## Completion report

Record the change, commands and results, limitations, and remaining gate items in the stage STATUS.md.
