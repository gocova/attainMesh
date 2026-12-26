# Stage 0 / Increment 01 — Review and agree architectural contracts

Apply `docs/impl/COMMON-PROMPT.md` and this prompt. Work from the repository root.

**Specification anchors:** §§2–4, 5.1, 7.1, 10, 11.1, 14.1–14.3.

## Task
Inspect the repository and propose the minimal TypeScript kernel contract and development baseline. Before changing any file, produce the Stage 0 preflight and obtain approval. After approval record the contract/decision ledger in the stage handoff (or a concise linked design note). Do not implement a VM, compiler, provider, UI or reporting yet.

- Define entities vs sources vs incentive components, typed units (currency/period), stable IDs, graph nodes/ports/edges, canonical schema/versioning and errors; distinguish runtime schema validation from TypeScript types.
- Agree the abstract compiled program, VM register roles, source/constant segment, node effect scopes/state versions, validity representation, external slot/snapshot ownership, provider/random access, global world IDs, result and binding manifest boundaries. Choose a simple typed instruction representation, not binary opcodes.
- Explicitly review every §14.2 draft default: endianness, signed Int64, alignment/padding, canonical entity order, scratch clobber rules, mask truth, validity, overflow, external descriptors and ownership, primary R0 ratio, source/component rows, opcode naming. Resolve apparent conflicts with §4 or ask; tag accepted versus deferred choices. Record a plan for checked sizes and safe Int64 conversion.
- Propose package/tooling (Node target, module strategy, TypeScript strict settings, test runner, lint only if warranted), directory structure, scripts and portable kernel boundaries. Respect existing package.json metadata.

## Acceptance
The ledger maps each normative invariant and draft default to an agreed contract or open question. The §4.8/§11.2 golden fixture and §14.3 negative gates are identified in the verification plan. No unapproved draft defaults silently become permanent contracts. No application code is written in this increment; the output is the approved implementation plan/decision record.

Stop after this increment. Follow the common prompt’s verification and handoff requirements.
