# Set 07 · Prompt 02 · Run a bounded simulation and replay a selected world

## Objective

Run a bounded simulation and replay a selected world.

## Prerequisites and reuse

Provider tests pass. Reuse the run service, stale result guards, typed DAG, and inspector.

## Scope

Run a real browser worker over world batches with progress and cancellation. Bind run and replay metadata to the source and graph revisions, generator config, algorithm and execution semantics version, and world identities. Extend the inspector to evaluate a selected world through the required upstream nodes and keep the selection during navigation.

## Out of scope

No distributed execution, custom allocator, or retention of every intermediate table.

## Technical contracts

Bound batch and preview cache memory. Document ownership and transfer rules so worker execution cannot detach live authoring or published buffers. Stale, cancelled, and failed jobs cannot publish complete results.

## Acceptance

Run 40 entities over 10,000 worlds in the browser, capture time, memory and responsiveness, and compare a selected world across nodes and batch partitions. Exercise cancellation, stale replies, and invalidation after a semantic revision.

## Completion report

Record the change, commands and results, limitations, and remaining gate items in the [stage ledger](STATUS.md#prompt-02-independent-review).
