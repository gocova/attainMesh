# Stage 4 / Increment 01 — Seal commercial published worlds and validate policy imports

Apply `docs/impl/COMMON-PROMPT-261226.md` and this prompt. Work from repository root. Read `docs/initial_specs/attainmesh-spec-v0.4.md` and this stage README.

**Prerequisite:** Set 0A accepted.

**Specification anchors:** §§2.1–2.2, 4.7–4.9, 6.2, 10, 14.3.

## Task
Present Stage 4 preflight; propose immutable snapshot and policy evaluation boundary with ownership and error behavior. Extend existing external storage to seal only completed exposed commercial slots and required R0 state. Record versioned interface with logical port/slot, shape/type/unit, entity-space identity, validity/scopes and global world IDs. Use copies or internal read-only access that cannot leak mutable typed-array aliases through input, getter, operators or public API.
- Bind policy imports by stable published port IDs to read-only numeric slot indexes, validating availability, type/shape/unit, entity-space and world alignment. Do not allow access to unpublished commercial scratch or policy→commercial edges.
- Each policy program/run has independent registers and writable local slots; no provider call or hidden commercial rerun. Reject incompatible new component rows without a compatible rebuilt snapshot. Reuse full retained worlds; Stage 6 adds full batching/cache orchestration.

## Acceptance
Mutate caller buffers and loaded policy scratch and prove original commercial snapshots/validity unchanged. Test attempted STORE to import, unpublished/missing/wrong unit/shape/entity/world port, read-before-store, global indexing across multiple batches, two private namespaces, failed/incomplete publication. Compare retained world with fixed single-world replay. No payout curve implementation yet.


Preserve stable publish/import contracts for any user-defined BD/PAM-like source and aggregate port, not fixed role logic. Preview is separate from immutable policy snapshot.

## Verification and handoff
Run applicable real build/typecheck/test commands recorded in the approved tooling baseline (browser interaction tests for visual work, selected target tests for numerical work); record exact commands, outcomes, changed files, oracle results, and unresolved blockers. Do not fabricate evidence or modify future increments. Follow status and approval rules in common prompt.

Stop after this increment. Follow the revised common prompt’s verification and handoff requirements.
