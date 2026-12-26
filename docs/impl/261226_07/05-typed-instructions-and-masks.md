# Stage 2 / Increment 05 — Implement deterministic typed VM primitive execution

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** accepted previous increment in this folder.

**Specification anchors:** §§4.5–4.6, 3.3, 14.3.

## Task
Implement a small interpreter over typed instruction objects, not graph traversal or arbitrary code. Prefer a world-by-world initial loop. Implement LOAD_CONST, MOVE, typed ADD/SUB/MUL/DIV, comparisons and boolean mask operations, MASKED_WRITE, SUM/MIN/MAX/MEAN, COUNT, ANY/ALL, CLAMP, HALT, with explicit operand contracts and conversions. CURVE may be added with policy work; no placeholder claiming support. Reject illegal register types/shapes and writes to protected source/constant/R1 as specified.

- Use population sources (including SRC), N-element Int64 mask registers, one scalar destination; separate contributor and write masks. Preserve unselected rows including validity. Static/dynamic masks obey nonzero selection and 0/1 boolean results.
- Check in stable entity order. SUM/COUNT empty = zero, MIN/MAX/MEAN undefined with explicit handling; ANY empty false and ALL empty true for intentional empty scope. Selected invalid fails/propagates explicitly; masked-out invalid operands are not read. Division zero policy must be explicit; integer overflow checked without silently wrapping or losing precision and Float64 overflow structured.
- Enforce node-local scratch reset, R0 scoped writes and preserved R1. Do not recalculate unrelated entities or read/reduce across worlds.

## Acceptance
Unit-test each supported primitive across compatible shapes and broadcast cases, reject invalid types/units/shapes/positions, test legal zero vs invalid reads and illegal scratch reuse. Independently assert exact sums/counts, separate contributor/destination scopes and preserve untouched values. Test empty selected scopes, all/any, negative nonzero masks, selected invalid versus unselected invalid, divide-by-zero policies and signed 64-bit boundary overflow. Two worlds do not share state; no higher-level policy/graph execution yet.


Signed Int64 add/sub/mul/div/reductions use checked operations in every build/target (including MIN / -1 and division-zero). Preserve f64 order and explicit finite checks, no fast-math. Run same independent tests on chosen VM target; if WASM, actual debug and optimized binary host/worker execution and independent oracle checks (native unit tests additionally only for a later Rust target).

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
