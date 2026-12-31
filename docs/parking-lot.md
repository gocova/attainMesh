# Parking lot

Ideas for future design review.

## Generate all draws

Tentatively put a **Generate all draws** action in the table editor. The idea is to redraw the generators that contribute to the displayed table in one action, including generators whose values reach it through a calculated column. The generator Inspector is the per-generator entry point.

Review which upstream generators the action should affect, how to communicate effects on shared downstream tables, and whether the button should stay visible with an explanation when disabled.

## Scenarios

Explore how one graph could publish several named scenarios in the same run. The Publish Inspector is one possible place to choose what to publish. The meaning of a scenario, what it can vary, where it is defined, and how it relates to simulation worlds are open design questions.
