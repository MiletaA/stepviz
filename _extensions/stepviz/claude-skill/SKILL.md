---
name: stepviz
description: Create or change a click-through algorithm animation (graphs, routing, shortest paths, DP tables, matrices, sorting, FPGA routing and timing) with the stepviz Quarto extension. Use when the user asks to visualize, animate or illustrate an algorithm, data structure, matrix or FPGA result on a page or slide.
---

# Making a stepviz animation

1. Read `_extensions/stepviz/AUTHORING.md` for the file format, generators, layouts, states and colours.
2. Decide between a generator and hand-written steps. Use a generator when one covers the algorithm,
   so the numbers come from running it. Otherwise work the algorithm out yourself first, then write
   one step per idea with the real intermediate values in the panel.
3. Write the JSON next to the page that shows it (e.g. `figures/<name>.json`).
4. Run `node _extensions/stepviz/check.mjs figures/<name>.json` and fix every error. Treat
   "no such edge" warnings as mistakes unless the route is meant to jump.
5. Add `{{< stepviz src="figures/<name>.json" >}}` to the page, with one or two sentences saying what
   to watch for. Use `layout`, `text`, `code`/`aside` and `code-position` to arrange it.
6. Render the page (`quarto render <page>.qmd`) and look at it: step through every step and check
   the drawing matches the panel text.

For VPR results, use `node _extensions/stepviz/vpr-import.mjs <run-dir> --out figures/run.json`
instead of writing the data by hand, then show it with `view="timing"` / `analysis="hold"` as needed.

If the same algorithm will be animated more than twice, suggest adding a generator in
`_extensions/stepviz/generators/` instead of more hand-written files.

To use this skill in a project: copy this folder to `.claude/skills/stepviz/`.
