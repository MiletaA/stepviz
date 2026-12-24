# Changelog

## Unreleased

- New generators: `alignment` (Needleman–Wunsch global and Smith–Waterman local sequence
  alignment, cell or row steps, configurable scores) and `fattree` (k-ary fat tree, ECMP vs.
  load-aware routing over equal-cost paths, full-duplex link load).
- Graphs can set their canvas size (`width`, `height`) and `nodeRadius` for many nodes.
- Network generators: `distancevector` (RIP, count-to-infinity, poison reverse), `linkstate`
  (OSPF flooding + SPF), `stp` (Spanning Tree Protocol), `maxflow` (Edmonds–Karp and min cut),
  `noc` (mesh XY routing, wormhole deadlock and the turn model), `topology` (hypercube e-cube /
  adaptive / Valiant, butterfly, Beneš rearrangeable routing, dragonfly minimal vs. Valiant);
  `fattree` gains Valiant routing.
- Graph steps can change edge labels and states (`step.edges`); route style `halo`.

## 0.1.0 (2026-12-24)

First release.

- Shortcode `{{< stepviz src="..." >}}` with layouts (`side`, `stacked`, `drawing`), text and side
  panel toggles and positions; revealjs support (one click per step).
- Views: graphs, matrices and arrays (with bars), graph + matrix side by side with hover paths,
  FPGA channel grid, real VPR runs (routing per iteration, setup/hold timing paths, block types).
- Generators: `pathfinder`, `fpgaroute`, `dijkstra`, `bfs`, `dfs`, `astar`, `bellmanford`,
  `floydwarshall`, `editdistance`, `matmul`, `sort`, `binarysearch`, `vpr`.
- Editing in the page (✎ Edit): click any text, notes, overrides, side panel (code or text),
  custom pseudocode with `lineMap`, layout, input JSON; Export → JSON keeps the changes.
- Export: PNG/SVG of a step or of every step (.zip), GIF, PDF; Beamer overlays and LaTeX PDF
  output via `export.mjs` and headless Chrome.
- Themes, named colours, dark mode, reduced motion, keyboard control, screen-reader step text.
- `check.mjs` checker, `vpr-import.mjs` importer, Claude Code skill.
- KaTeX 0.16.11, html-to-image 1.11.11 and gifenc 1.0.3 bundled (no CDN).
