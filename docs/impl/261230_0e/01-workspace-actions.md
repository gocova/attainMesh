# Prompt 1. Extract and verify workspace actions

Completed in the cell-batch refactor and its regression and performance follow-ups. See the [implementation ledger](01-progress.md). Use those changes as the starting point for [Prompt 2b](02b-workspace-actions.md) and as regression coverage under the [performance requirements](performance.md).

## Original implementation prompt

Implement the workspace boundary for **Apply cell batch**. Read C1–C3 and D1 in [the audit](audit.md), and O1 in [operator conformance](operator-conformance.md). Check the working tree first. Two untracked application helpers existed at audit time. Review and reuse compatible code and wire the live flow through it. Preserve work in progress.

1. Move open, stage, change detection, branch indication, and apply policy behind a plain TypeScript workspace API. Pass stable edit addresses and an explicit apply intent. Share the reopened-command equality rule with its authoritative graph check. Return or expose row/column diagnostics from the edit validation boundary so the grid can highlight errors from the same rules.
2. Record the materialization the editor observed and check freshness at commit. Cover both a valid historical branch and a same-ID input refreshed after opening. Return an explicit outcome for commit, unchanged draft, and rejection. Keep focus, dialog state, navigation presentation, and RevoGrid event handling in Solid.
3. Connect a committed edit to the existing draft/run invalidation behavior through a small injected run interface. Test it with deterministic IDs and deferred completions. Preserve current captured-run behavior and cancellation semantics. Limit this increment to the cell batch and the run hooks it needs.
4. Add the D1 check for the extracted entry point and its dependency closure. The live grid and inspector must call the extracted action.

Acceptance requires direct Node tests for staged no-op equivalence, invalid mixed edits with a usable staged batch, key swaps, a reopened batch cleared to zero edits, branching from history, stale-basis rejection, and a late completion after a committed edit. Only a committed draft invalidates live work in this flow. Run TypeScript checking and the Node suite. Verify the existing cell-batch and stale-run browser flows when the browser is available. Report any unverified behavior.
