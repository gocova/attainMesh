# Stage 2 / Increment 01 — Finalize kernel contracts and prove TypeScript-like WASM bridge

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** Set 04 accepted.

**Specification anchors:** §§2–4, 5.1, 7.1, 10, 11.1, 14.1–14.3.

## Task
Inspect the repository and propose the minimal portable numerical kernel / TypeScript host contract and development baseline. Before changing any file, produce the Set 07 preflight and obtain approval of remaining implementation choices. Existing visual/authoring code and approved D1–D10 remain intact. After approval record the contract/decision ledger in the stage handoff (or a concise linked design note). Do not implement a VM, compiler, provider, UI or reporting yet.

- Define entities vs sources vs incentive components, typed units (currency/period), stable IDs, graph nodes/ports/edges, canonical schema/versioning and errors; distinguish runtime schema validation from TypeScript types.
- Agree the abstract compiled program, VM register roles, source/constant segment, node effect scopes/state versions, validity representation, external slot/snapshot ownership, provider/random access, global world IDs, result and binding manifest boundaries. Choose a simple typed instruction representation, not binary opcodes.
- Confirm approved §4/§14.1 ABI defaults and relevant §14.2 implementation choices: endianness, signed Int64, alignment/padding, canonical entity order, scratch clobber rules, mask truth, validity, overflow, external descriptors and ownership, primary R0 ratio, source/component rows, opcode naming. Resolve apparent conflicts with §4 or ask; tag accepted versus deferred choices. Record a plan for checked sizes and safe Int64 conversion.
- Propose package/tooling (Node target, module strategy, TypeScript strict settings, test runner, lint only if warranted), directory structure, scripts and portable kernel boundaries. Respect existing package.json metadata.

## Acceptance
The ledger maps each normative invariant and draft default to an agreed contract or open question. The §4.8/§11.2 golden fixture and §14.3 negative gates are identified in the verification plan. No unapproved draft defaults silently become permanent contracts. No commercial VM behavior is implemented in this increment; deliver the target/bridge proof and approved decision record.


## TypeScript-like WASM-first target gate (user D10)
Prefer a single interpreter compiled from a TypeScript-like language to WASM; AssemblyScript is first candidate, not general TypeScript compiled by tsc. Check compatible Node/compiler/runtime, pin exact approved version/tooling before altering configs. Keep WASM sources separate from strict TypeScript host. Demonstrate minimal actual compiler build and Node/browser-worker instantiate/round-trip f64 and i64 including ± large values >2^53, signed limits, exact little-endian offsets, alignment, u32 structural directory, explicit add/sub/mul/div/size/offset overflow and division-zero checks in debug and optimized WASM (no reliance on wrapping), checked memory view refresh/ownership and cleanup. Use explicit byte codecs, BigInt/decimal strings on host boundaries and i64/f64 inside WASM; distinguish structural u32/usize; no persistent raw pointers or implicit object/struct layout. Validate chosen runtime/allocator and structured ABI error codes rather than requiring JS exceptions or unsafe bounds elimination. Unexpected WASM traps become structured host failure, never completed results. Verify compiled program marshalling once per program/batch rather than per instruction; report actual wasm byte size, imports and dependencies. No numerical/business VM yet. If the preferred target cannot meet requirements, document actual blocker/measurements and seek explicit approval for Rust→WASM or ABI-compatible plain TypeScript contingency; Rust is not required first, never both production engines. Record chosen target, actual compiler/host/browser commands, reproducibility and limitations. Preserve language-neutral ABI for a future measured replacement. Do not wait for real BD/PAM business-rule definitions.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
