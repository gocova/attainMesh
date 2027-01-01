# Prompt 04 progress · Resize the Inspector

[Prompt 04 source](04-inspector-resize.md) · [Prompt set](README.md)

Implemented and independently reviewed in the working tree based on `c6fd58f`.

## Implementation

- Move the Inspector’s left-edge separator with a captured pointer or the keyboard. Left widens the Inspector and Right narrows it. Home and End jump to the current bounds. The separator exposes its name, orientation, controlled panel and width in pixels, with a visible keyboard focus outline.
- Allocate Inspector width in the workspace grid and use one width rule for all Inspector content. The default is 360 px and the range starts at 280 px, with a desktop ceiling of 720 px. The chosen width survives content switches, collapse and reopen, and temporary layout constraints for the current session. At 960 px and below, the Inspector stacks at full width and the separator leaves the tab order.
- Preserve formula state, active workspace selection and pointer focus during resize. The node/table height divider controls its own split.

## Independent review

The original cap subtracted 520 px from the viewport without accounting for the rails, operator palette, divider, and open project tree. At 1280 px with the tree open, the old cap allowed a 720 px Inspector and left about 150 px for the editors. The corrected cap measures the space from the main area to the right rail after side tracks take their space. It reserves 520 px for the editors where the 280 px Inspector minimum allows it. A layout observer tracks the workspace and side panels without observing the two areas that resize during a drag. In the same 1280 px layout the maximum is now 350 px, leaving the editors 520 px. Closing the tree raises the maximum to 585 px and returning to 1440 px restores the chosen 688 px.

The browser journey measures width transfer in both directions, uses Tab to reach the separator and verify its focus outline, tests the constrained maximum with the tree open, and uses Tab again to verify the separator is skipped in the stacked layout. It also checks the current workspace step and focused input during resize, preserves the Structured and Text drafts, verifies Apply through the resulting grid value, and exercises the separate height divider. The production diff contains no test fixtures, test hooks or test-only branches.

## Verification

Node v26.7.0, Yarn 1.22.22 and local Chrome. The review focused on browser behavior in the changed UI. The incoming implementation reported 276 Node tests and 65 Chromium tests. The Node suite was outside the scope of this review.

```sh
yarn typecheck
yarn build
CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  yarn test:browser --workers=1 --output /private/tmp/attainmesh-p04-affected \
  tests/browser/{workspace-shell-06,workspace,shell,formula-editor-07,formula-guidance-07,formula-keyboard-07,formula-canvas-03,calculated-column-12,expression-preview-03,formula-preview-16,world-formula-03,generators-07,group-by-06,operator-inspector-0a,table-transforms}.spec.ts
git diff --check
```

Typecheck, the production build, all 56 affected Chromium tests, and `git diff --check` passed. The browser run took 1.1 minutes and included the focused resize journey and captured formula replay.

## Performance evidence

Prompt 04 changes app-shell layout and presentation state. The simulation, formula evaluation, and replay implementations have no Prompt 04 changes. The 100× claim lacks comparative elapsed-time and whole-browser memory measurements. The prior Fixture A result of 147.0× lower tracked peak backing refers to a specific simulation buffer metric. The full-path speed and whole-browser memory targets remain open. [Existing simulation performance review](../261230_16-memory_perf/current-performance-review.md)
