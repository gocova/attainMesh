# Stage 4 / Increment 01 — Implement provider registry and stable addressed random streams

Apply `docs/impl/COMMON-PROMPT.md` and this prompt. Work from the repository root.

**Specification anchors:** §§7.1–7.2, 7.4, 11.3, 14.3.

## Task
Present Stage 4 preflight: approve RandomAccess algorithm/identity/version, seed representation, stream key encoding, simulation ID limits, endpoint handling and reproducibility strategy. Implement registry and provider contract with validation, fill width/domain/finite checks; integrate fixed provider with deterministic input path. Provider knows source ID/config/world IDs/random access only, no DAG/rollup/compensation.
- Random access keyed by master seed, stable source ID/binding, global safe nonnegative simulation ID, stream name, draw index, version. Use stable unambiguous encoding and tested deterministic generator; no Math.random, time seed, loop-order consumption or mutable shared state. Explicit CRN mode excludes scenario/policy ID; intentional isolated streams include documented scenario identity.
- Establish uniform [0,1) contract and deterministic (0,1) conversion for quantile use. Record stream version. Draw locations independent of unrelated source or order.

## Acceptance
Fixed provider reproduces exact Stage 1–3 golden worlds without drawing randomness, including allowed fixed 0. Known deterministic stream test vectors/version, uniform range, stream/draw/source/world separation, same address reproducible, altered seed and unrelated ID ordering, CRN vs isolated mode. Test length/config/output errors and invalid simulation identifiers. No lognormal or other distributions until next prompt.

Stop after this increment. Follow the common prompt’s verification and handoff requirements.
