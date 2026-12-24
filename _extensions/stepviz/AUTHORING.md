# Writing stepviz visualizations

A visualization is one JSON file. Put it next to the page and add one line where it should appear:

```markdown
{{< stepviz src="my-animation.json" >}}
```

On a normal page readers get Back / Next / Play / speed / a slider, the arrow keys (P plays and
pauses), **✎ Edit** (edit the input and run again; click an edge weight or a value to change it)
and **⤓ Export** (PNG of a step with its text, SVG of the drawing, PNG or SVG of every step as a .zip,
a GIF or PDF of all steps, the JSON).
On a revealjs slide every click or → press is one step.

In **PDF and Beamer** output the shortcode renders every step to `_stepviz/<name>/steps.pdf` with
headless Chrome (needs Node and Chrome; set `STEPVIZ_CHROME` if it isn't found). Beamer shows one
overlay per step; a plain PDF shows the final step (`pdf="first"` or `pdf="all"` to change that).
The export is cached and only re-runs when the JSON changes. To run it by hand:
`node _extensions/stepviz/export.mjs spec.json out/dir`.

Before publishing, check the file:

```bash
node _extensions/stepviz/check.mjs path/to/my-animation.json
```

There are two ways to write a file: let a **generator** compute the steps by running an algorithm,
or write the **steps by hand**. Prefer a generator when one exists: the numbers are then guaranteed
to be right.

## Generators

| `generator` | Fields | Shows |
|---|---|---|
| `pathfinder` | `nodes`, `edges` `[from, to, delay]`, `nets` `[{source, sink, color}]`, `pathfinder: {pbase_start, pbase_step, history, h_step, max_iterations, detail}` | PathFinder negotiated-congestion routing |
| `dijkstra` | `nodes`, `edges` `[a, b, weight]`, `directed`, `source`, `target` | Shortest path with distance badges and the priority queue |
| `editdistance` | `a`, `b` (two strings) | Levenshtein DP table and the edits |
| `matmul` | `A`, `B` (2-D number arrays) | Row × column for each output cell |
| `fpgaroute` | `grid` (N for an N×N CLB array), `tracks` (W per channel), `nets` `[{name, source: [x, y], sink: [x, y], color}]`, `pathfinder: {pbase_start, pbase_step, h_step, max_iterations, detail}` | PathFinder on an island-style FPGA: channels, switch boxes, the search per net, congestion halos |
| `vpr` | made by `vpr-import.mjs` from a VPR run (see below) | A real routing run: channel congestion per iteration, followed nets on their tracks, VPR's own numbers and convergence chart |
| `alignment` | `a`, `b` (sequences), `mode`: `global` (Needleman–Wunsch) or `local` (Smith–Waterman), `scores` `{match, mismatch, gap}`, `step`: `cell` or `row` | Sequence alignment: the score table with arrows, then the traceback and the aligned sequences |
| `fattree` | `k` (even, 2–8), `routing`: `ecmp`, `valiant`, `balanced`, `both` (ECMP + load-aware) or `all`, `flows` `[["H0", "H9"], ...]` or `{"random": 8, "seed": 2}` | A k-ary fat tree: equal-cost paths per flow, ECMP hashing vs. load-aware routing, link directions carrying more than one flow |
| `distancevector` | `nodes`, `edges` `[a, b, cost]`, `focus` (destination shown on the graph), `fail` `[a, b]`, `fix`: `none` or `poison-reverse`, `infinity` (16) | Routing tables round by round, a link failure, count-to-infinity |
| `linkstate` | `nodes`, `edges` `[a, b, cost]`, `router`, `target` | Flooding of link-state packets, then Dijkstra at one router |
| `stp` | `nodes` (optional `bridgeId`), `edges` `[a, b, cost]` | Spanning Tree Protocol: root election, root ports, blocked ports |
| `maxflow` | `nodes`, `edges` `[u, v, capacity]` (directed), `source`, `sink` | Edmonds–Karp augmenting paths with flow/capacity labels, then the min cut |
| `noc` | `size` `[w, h]`, `packets` `[[[x, y], [x, y]], ...]`, or `demo`: `deadlock` | Network-on-chip mesh: XY routing, wormhole deadlock and the turn model |
| `topology` | `type`: `hypercube` (`n`, `routing`: `ecube` / `adaptive` / `valiant`), `butterfly` / `benes` (`n`, `permutation`), `dragonfly` (`groups`, `routers`); `flows`, `seed` | Interconnection networks and their routing: load per link direction for each routing scheme |
| `bfs` | `nodes`, `edges` `[a, b]`, `directed`, `source`, optional `target` | Breadth-first search, levels, BFS tree |
| `dfs` | `nodes`, `edges`, `directed`, `source` | Depth-first search, discovery/finish times, cycle edges |
| `astar` | `nodes`, `edges` `[a, b, w]`, `source`, `target`, optional `h` `{node: estimate}` or `heuristic_scale` | A* with $f = g + h$ (default $h$ = straight-line distance from the node positions) |
| `bellmanford` | `nodes`, `edges` `[a, b, w]` (negative allowed), `directed` (default true), `source` | Rounds of relaxation and the negative-cycle check |
| `sort` | `algorithm`: `bubble` / `insertion` / `selection` / `quick`, `values` | Sorting as bars, with comparisons and swaps |
| `binarysearch` | `values` (sorted), `target` | Halving the search range |
| `floydwarshall` | `nodes` (list of names), `edges` `[from, to, w]`, `directed`, optional `positions` | All-pairs shortest-path matrix, round by round; with `positions` the graph is drawn alongside and kept in sync |

Every generator also accepts `title`, `header` (list of always-visible formula strings) and `playDelay` (ms per step when playing).

## Hand-written graph animation

```json
{
  "title": "Shown above the box",
  "header": ["$Cost = d \\times p$"],
  "graph": {
    "directed": true,
    "nodes": {"A": {"x": 0, "y": 0, "label": "S_1"}, "B": {"x": 1, "y": 0}},
    "edges": [["A", "B", 3]]
  },
  "steps": [
    {
      "heading": "Step title, may contain $math$",
      "sub": "small text after the title",
      "panel": ["One HTML string per line. $inline$ and $$display$$ math work."],
      "routes": [{"path": ["A", "B"], "color": "#c0392b", "style": "solid"}],
      "nodes": {"B": {"state": "current", "badge": "3"}}
    }
  ]
}
```

- `nodes`: `x` / `y` are grid positions (any units; the drawing is scaled to fit). For big graphs add `"width"`, `"height"` (canvas size, default 480 × 380) and `"nodeRadius"` (default 17) to `graph`. `label` is optional, `S_1` draws S with subscript 1.
- `edges`: `[from, to]` or `[from, to, label]`; the label is drawn as `(label)`.
- `routes` are drawn on top of the edges. `style`: `solid` (thick, animated drawing), `dashed` (thin, for candidates or edges being examined) or `halo` (a wide translucent glow, e.g. for congested links; list it first so it sits behind).
  New solid routes animate; routes that were already there in the previous step stay still.
- Node `state`: `current` (orange), `visited` (green), `active` (bold outline), `congested` (pulsing red), `target` (red outline). `badge`: a short text in a bubble.
- Everything in a step applies to **that step only**: repeat routes and node states you want to keep.

## Hand-written matrix animation

```json
{
  "kind": "matrix",
  "matrices": [
    {"id": "A", "title": "A", "rowLabels": ["a", "b"], "colLabels": ["x", "y"], "values": [[1, 2], [3, ""]], "op": "="}
  ],
  "steps": [
    {
      "heading": "Fill the gap",
      "panel": ["$A_{b,y} = A_{a,y} + A_{b,x} = 5$"],
      "set": {"A": {"1,1": 5}},
      "cells": {"A": {"1,1": "current", "0,1": "dep", "1,0": "dep"}},
      "rows": {"A": [1]}, "cols": {"A": [1]},
      "arrows": [{"from": ["A", 0, 1], "to": ["A", 1, 1], "color": "#eb811b"}]
    }
  ]
}
```

- Several matrices are drawn left to right; `op` is drawn after a matrix (`×`, `=`, `+`).
- Cells are addressed as `"row,col"`, counting from 0.
- `set` **keeps** its values for all later steps. `cells`, `rows`, `cols` and `arrows` apply to that step only.
- Cell states: `current`, `dep` (an input), `chosen`, `path`, `good` (green), `bad` (red), `muted` (faded).

## Your own text on generated steps

Generators write the panel text themselves. Add your own lines to any step with `notes`
(step numbers count from 1, `"last"` is the final step). They appear in a purple box under the
generated text, and `$math$` works:

```json
{"generator": "pathfinder", "...": "...",
 "notes": {"3": "Here $S_2$ shares $B$ with $S_1$.", "last": ["Two lines", "on the last step"]}}
```

Readers of the page can do the same in **✎ Edit** ("Note for step N"); **⤓ Export → JSON** saves
the spec with those notes so you can put it back next to the page.

## Layout

Shortcode options (they override the same fields in the JSON: `layout`, `showText`, `showCode`, `codePosition`):

- `layout="side"` (default: drawing, text beside), `"stacked"` (text below), `"drawing"` (drawing only)
- `text="false"`, `code="false"`: hide the text panel or the pseudocode
- `code-position="text"` (under the text), `"right"` (own column), `"below"` (under everything)

## Real VPR runs

1. Run VPR with `--save_routing_per_iteration on`, so it writes `iteration_001.route`, `iteration_002.route`, …
   next to its `.place`, `.route` and `vpr_stdout.log`.
2. Import the run folder into one figure file:

   ```bash
   node _extensions/stepviz/vpr-import.mjs path/to/run --out my-run.json --title "My design"
   ```

   Options: `--iterations auto|all|1,2,5,10` (which iterations become steps; `auto` picks about ten,
   spaced out), `--nets 6` (how many nets to follow, chosen as the ones that fought over wires the
   longest), `--net NAME` (follow a specific net; repeat for more), `--max-sinks 8`.
3. Show it: `{{< stepviz src="my-run.json" layout="stacked" >}}`.

The overused-node counts are computed from the route files and match VPR's own log; the log's
`pres_fac`, wirelength and critical path are shown when `vpr_stdout.log` is in the folder.
The 200 MB routing-graph XML is not needed. Everything in the figure stays editable (✎ Edit);
the JSON box shows the imported data as a placeholder.

## Critical paths (timing view)

The VPR importer also reads `report_timing.setup.rpt` and `report_timing.hold.rpt` (plus the `.net`
and `.place` files) and stores the worst paths in the same JSON (`--timing-paths 3`, `--hold-paths 3`
for more, `0` for none). Show them with `view="timing"`; `analysis="hold"` picks the hold paths and
`path="2"` the second one:

```markdown
{{< stepviz src="my-run.json" view="timing" layout="stacked" >}}
{{< stepviz src="my-run.json" view="timing" analysis="hold" path="2" >}}
```

In a hand-written file, give each path `"type": "setup"` or `"type": "hold"`.

### Block types

The importer also stores every tile's block type (`vpr.tileTypes`), read from the start of the
`*_rr_graph.xml` (or, without it, from the packed netlist for placed blocks only). Tiles are coloured
by type (io teal, CLB grey, BRAM purple, DSP orange, others from the palette), blocks several tiles
tall are drawn as one shape, unused blocks are faint, and a legend sits under the chip. Change the
colours per figure with `"tileColors": {"DSP": "#e67e22", "BRAM": "purple"}`. By hand:

```json
"tileTypes": {"names": ["io", "CLB", "DSP"],
              "tiles": [[0, 1, 0, 1, 1], [1, 1, 1, 1, 1], [3, 1, 2, 1, 4]]}
```

Each tile is `[x, y, type index, width, height]` with `(x, y)` its bottom-left tile.

Without VPR, write a timing figure by hand. Only `grid` and the path's `steps` are required; positions
are `[x, y]` tiles, delays are in ns, and `wires` is optional (without it a connection is drawn
straight). Zero-delay links between neighbouring blocks are merged into one carry-chain hop
(`"groupChains": false` turns that off).

```json
{
  "generator": "vpr", "view": "timing", "timingTitle": "My critical path",
  "vpr": {
    "grid": [6, 6], "widths": {"x": 4, "y": 4},
    "timing": [{
      "start": "reg_a.Q", "end": "reg_b.D", "arrival": 3.9, "required": 3.5, "slack": -0.4, "met": false,
      "steps": [
        {"kind": "logic", "at": [1, 1], "delay": 0.3, "label": "register A", "cells": ["reg_a"]},
        {"kind": "route", "from": [1, 1], "to": [3, 1], "delay": 0.9, "net": "n1",
         "wires": [["X", 1, 1, 3, 1, 2, 0]]},
        {"kind": "logic", "at": [3, 1], "delay": 0.6, "label": "adder"}
      ]
    }]
  }
}
```

A wire is `[kind, x1, y1, x2, y2, track, 0]`: kind `"X"` runs along the horizontal channel above
tile row `y1` from column `x1` to `x2`; `"Y"` runs along the vertical channel right of column `x1`
from row `y1` to `y2`. The full example is `examples/timing-by-hand.json` in the stepviz repository.

## Editing everything (✎ Edit)

Press **✎ Edit** under a figure, then **click any text** in it: the title, the formulas above the
drawing, a step's heading, the small text after it, the step's explanation, your notes, the side
panel's title and content, or the code. A dialog shows the source (with `$math$`), and
**Back to the original** undoes a change. "+ add …" placeholders appear where something is empty.
**⤓ Export → JSON** saves the result; put that file next to the page to keep the edits.

The edits are stored in the spec, so you can also write them by hand:

```json
{
  "title": "My FPGA: routing six nets",
  "header": ["$cost = (b + h) \\cdot p$", "Every wire holds one net"],
  "overrides": {
    "3": {"heading": "Net b looks for a path", "sub": "...", "panel": ["My own explanation"]},
    "last": {"panel": ["Done!"]}
  }
}
```

`overrides` replace what a generator wrote for that step; the drawing and the numbers still come
from the algorithm. `notes` (below) add text instead of replacing it.

## Side panel: your own text (or code)

The third panel is a **side panel**. By default it shows the generator's pseudocode, but any
visualization (generated or hand-written) can show your own content instead:

```json
"aside": {
  "title": "What to notice",
  "content": "Shown on every step that has no text of its own.",
  "steps": {"3": "Only on step 3", "last": "On the final step"}
}
```

Content is light Markdown: a blank line starts a new paragraph, `- item` / `1. item` make lists,
`# Heading`, `**bold**`, `*italic*`, `` `code` ``, `[link](url)`, `![caption](image.png)`, and `$math$`.
`"type": "code"` turns it into numbered pseudocode instead (same as `"code"` below).

Where it goes and whether it shows: `code-position` / `aside-position` (`text`, `right`, `below`) and
`code="false"` / `aside="false"` in the shortcode. In **✎ Edit → Side panel** readers can write it
for all steps or only the current one, switch between text and code, or go back to the generator's code.

## Your own pseudocode

Replace any generator's pseudocode with `"code"` (a string with `\n`, or a list of lines) and
`"codeTitle"`. Then say which of your lines light up:

- `"lineMap": {"8": [3, 4]}`: whenever the generator highlights its line 8, light up your lines 3 and 4
- `"highlight": {"5": [2, 3], "last": [6]}`: exact lines for a given step (overrides everything)

Readers can also paste their own algorithm in **✎ Edit → Algorithm (pseudocode)**.

## Pseudocode panel

Add the algorithm as a list of lines, then say in each step which lines (counting from 1) are running:

```json
{
  "codeTitle": "Dijkstra",
  "code": ["dist[s] = 0", "while PQ is not empty:", "    u = PQ.pop_min()"],
  "steps": [{"heading": "Visit A", "lines": [2, 3]}]
}
```

All generators include their own pseudocode. Hide it on a crowded slide with
`{{< stepviz src="..." code="false" >}}`.

## Graph and matrix together

Give one spec both a `graph` and `matrices`: the graph is drawn on the left, the matrices on the
right, and each step can use the graph fields (`routes`, `nodes`) and the matrix fields (`set`,
`cells`, `rows`, `cols`, `arrows`) at the same time. Use the same colours for matching things (a blue
matrix arrow and a blue route in the graph).

A step can also say what hovering a matrix cell shows in the graph:

```json
"hover": {"D": {"0,2": {"path": ["A", "B", "C"], "label": "$d_{A,C} = 5$", "color": "#c0392b"}}}
```

The `floydwarshall` generator does all of this when the spec has `positions` (`{"A": [x, y], ...}`).

## Colours and themes

Colours can be names: `red`, `blue`, `green`, `orange`, `grey`, `purple`, `teal`, `pink`, `yellow`
(or any CSS colour). Named colours follow dark mode automatically. A spec can restyle everything:

```json
"theme": {"accent": "#7c3aed", "good": "#0891b2", "bad": "#db2777",
          "palette": {"red": "#db2777", "blue": "#2563eb"}, "font": "Georgia, serif"}
```

Graph steps can also change edges: `"edges": {"A>B": {"label": "3/5", "state": "full"}}` sets an edge's
label and look for that step (`active`, `full`, `cut`, `down`, `blocked`); for undirected graphs `"B>A"`
works too.

Arrays: a matrix with `"bars": true` draws a bar above each value of its first row.
Generators accept `"playDelay"` (ms per step when playing).

## Style rules

- Prefer colour names over hex values, so dark mode and themes work.
- One idea per step. Put the formula with the actual numbers in the panel.
- Keep panel lines short; 2–5 lines per step fit next to the drawing.
- Escape backslashes in JSON: `"$\\frac{a}{b}$"`.
