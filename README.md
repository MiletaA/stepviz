# stepviz – Step-by-Step Algorithm Visualizations for Quarto

Click-through, animated algorithm figures for [Quarto](https://quarto.org).

![PathFinder negotiated congestion, stepped through with stepviz](images/pathfinder.gif)

A stepviz figure is a small JSON file. Readers step through it with Next / Back / Play or the arrow
keys; on a revealjs slide every click is one step; in Beamer every step becomes an overlay.

- **Generators** run the algorithm and make the steps, so the numbers are always right:
  PathFinder (negotiated congestion), an FPGA router on a channel grid, Dijkstra, BFS, DFS, A\*,
  Bellman–Ford, Floyd–Warshall, edit distance, matrix multiplication, bubble / insertion /
  selection / quick sort, binary search, sequence alignment (Needleman–Wunsch, Smith–Waterman),
  networks (distance-vector and link-state routing, spanning tree, max flow / min cut, network-on-chip
  deadlock, fat tree, hypercube, butterfly, Beneš, dragonfly), and **VPR runs** (routing per iteration, setup and
  hold critical paths, block types).
- **Hand-written figures** for anything else: graphs, matrices, arrays, FPGA timing paths.
- **Everything is editable**: press **✎ Edit** under a figure and click any text, change the layout
  or the side panel, or change the input and watch the algorithm run again.
- **Export** a step or every step as PNG / SVG, the whole figure as GIF or PDF.
- Layouts (drawing only, text beside or below, a side panel with pseudocode or your own text),
  themes and dark mode, LaTeX math, keyboard control, reduced motion.

**Documentation and live gallery:** https://miletaa.github.io/stepviz/

## Screenshots

| | |
|---|---|
| ![PathFinder on a 4×4 FPGA grid: nets on their tracks, over-used wires glowing red](images/fpga-grid.gif) | ![VPR critical path of the or1200 CPU on a 26×26 FPGA, with block types and delay timeline](images/vpr-critical-path.gif) |
| **FPGA grid**: PathFinder routing on the channels, over-used wires in red | **Critical path** from a VPR run, hop by hop, with block types |
| ![VPR routing of or1200, iteration by iteration: channel congestion heat map and followed nets](images/vpr-routing.gif) | ![Floyd–Warshall: graph and distance matrix side by side, with pseudocode](images/floyd-warshall.gif) |
| **VPR routing per iteration**: congestion heat map, nets on their tracks, convergence chart | **Graph + matrix** kept in sync, pseudocode highlighted |
| ![Edit distance kitten to sitting: the DP table filling up, then the edit path](images/edit-distance.gif) | ![Quicksort as bars with the partition, pivot and swaps](images/quicksort.gif) |
| **Dynamic programming** tables with dependency arrows | **Arrays and sorting** as animated bars |
| ![Needleman–Wunsch alignment of GATTACA and GCATGCU with the traceback and the aligned sequences](images/alignment.gif) | ![A 4-ary fat tree: eight flows routed by ECMP, then load-aware; congested link directions glow red](images/fattree.gif) |
| **Sequence alignment**: Needleman–Wunsch and Smith–Waterman | **Fat-tree routing**: ECMP hashing vs. load-aware paths |
| ![Edmonds–Karp maximum flow on the CLRS network: augmenting paths, flow/capacity labels and the minimum cut](images/max-flow.gif) | ![Network on chip: four packets deadlock around a square, XY routing avoids it](images/noc-deadlock.gif) |
| **Max flow / min cut** with Edmonds–Karp | **Network on chip**: wormhole deadlock and XY routing |

![Edit mode: click any text in a figure to change it](images/edit-mode.png)

**✎ Edit**: click any text in a figure (here the step heading) to change it; layout, side panel and input are editable too.

## Install

```bash
quarto add MiletaA/stepviz
```

This installs the extension under `_extensions/stepviz/` in your project.

## Use

Put a JSON file next to the page and add one line where the figure should appear:

```markdown
{{< stepviz src="dijkstra.json" >}}
```

```json
{
  "generator": "dijkstra",
  "source": "S", "target": "T", "directed": false,
  "nodes": {"S": {"x": 0, "y": 1}, "A": {"x": 1, "y": 0}, "B": {"x": 1, "y": 2}, "T": {"x": 2, "y": 1}},
  "edges": [["S", "A", 4], ["S", "B", 2], ["A", "B", 1], ["A", "T", 5], ["B", "T", 8]]
}
```

Shortcode options:

| Option | Values |
|---|---|
| `layout` | `side` (default), `stacked`, `drawing` |
| `text`, `code` / `aside` | `false` hides the step text or the side panel |
| `code-position` / `aside-position` | `text`, `right`, `below` |
| `view`, `analysis`, `path` | VPR figures: `view="timing"`, `analysis="hold"`, `path="2"` |
| `pdf` | in PDF output: `last` (default), `first`, `all` |

The full format (every field, generator and state) is in
[`_extensions/stepviz/AUTHORING.md`](_extensions/stepviz/AUTHORING.md); the [examples](examples/)
folder has a file for every feature.

## Check a figure

```bash
node _extensions/stepviz/check.mjs figure.json
```

The checker runs the generator and reports unknown nodes, routes along missing edges, cells outside
a matrix, positions outside an FPGA grid and unbalanced `$` math.

## VPR runs

Run VPR with `--save_routing_per_iteration on`, then import the run folder:

```bash
node _extensions/stepviz/vpr-import.mjs path/to/run --out run.json --title "My design"
```

```markdown
{{< stepviz src="run.json" layout="stacked" >}}                         routing, iteration by iteration
{{< stepviz src="run.json" view="timing" layout="stacked" >}}           worst setup path on the chip
{{< stepviz src="run.json" view="timing" analysis="hold" >}}            worst hold path
```

## PDF and Beamer

PDF and Beamer output need Node.js and Chrome/Chromium on the machine that renders: every step is
rendered to a page of `_stepviz/<name>/steps.pdf` (cached until the JSON changes). Set
`STEPVIZ_CHROME` if Chrome is not found.

## Writing figures with an AI

`_extensions/stepviz/claude-skill/SKILL.md` is a [Claude Code](https://claude.com/claude-code) skill:
copy it to `.claude/skills/stepviz/` in your project and ask for "a stepviz animation of …". The
authoring guide doubles as instructions for any other assistant.

## Requirements

- Quarto 1.4 or newer. Readers need JavaScript.
- No CDN: KaTeX (math), html-to-image (PNG/GIF export) and gifenc (GIF) are bundled in
  `_extensions/stepviz/vendor/` (all MIT, licenses included), so figures work offline and make no
  third-party requests.

## Development

```bash
npm test                 # known-answer tests for every generator, and the checker on every example
npm run docs             # render the documentation site into _site/
npm run smoke            # open every docs page in headless Chrome and check every figure builds
npm run screenshots      # remake the README GIFs and images from the docs site
```

## License

MIT © 2026 Mileta Avramovic. See [LICENSE](LICENSE).
