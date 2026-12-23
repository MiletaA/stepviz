/*
 * FPGA routing generator for stepviz: PathFinder on an island-style FPGA.
 *
 * Architecture (phase 1, synthetic):
 *   - grid x grid logic blocks (CLBs), CLB (x, y) with x, y = 1..grid, y = 1 at the bottom
 *   - horizontal channels CHANX(x, j), j = 0..grid, and vertical channels CHANY(i, y), i = 0..grid,
 *     each segment one tile long with `tracks` parallel wires (capacity 1 each)
 *   - a disjoint switch box at every channel crossing (track t connects only to track t)
 *   - connection boxes with Fc = 1: a CLB's output and input pins reach every track of the
 *     four channels around it
 *
 * Routing: 2-pin nets, each routed with Dijkstra on the routing-resource graph. A wire costs
 *   cost_n = (b_n + h_n) * p_n,   p_n = 1 + X_n * p_base
 * where b_n = 1 (one tile of wire), X_n = how many other nets use the wire now, and h_n the
 * history cost. Each iteration rips up and reroutes every net in turn against the current routes
 * of all the others (negotiated congestion), then raises p_base and h_n of over-used wires.
 *
 * Spec:
 *   {generator: "fpgaroute", grid: 4, tracks: 2,
 *    nets: [{name: "a", source: [1, 1], sink: [4, 3], color: "red"}, ...],
 *    pathfinder: {pbase_start, pbase_step, h_step, max_iterations, detail: [1, "last"]}}
 */
(function () {
  "use strict";

  const PALETTE = ["red", "blue", "green", "purple", "orange", "teal", "pink", "yellow"];
  const fmt = v => String(Math.round(v * 100) / 100);

  window.StepViz.generators.fpgaroute = function (spec) {
    const N = spec.grid || 4, W = spec.tracks || 2;
    const opts = Object.assign({pbase_start: 0, pbase_step: 0.5, h_step: 0.5, max_iterations: 40, detail: [1, "last"]},
      spec.pathfinder || {});
    const nets = spec.nets.map((n, k) => ({
      name: n.name || String.fromCharCode(97 + k), source: n.source, sink: n.sink, color: n.color || PALETTE[k % PALETTE.length],
    }));
    for (const n of nets) {
      for (const [x, y] of [n.source, n.sink]) {
        if (x < 1 || y < 1 || x > N || y > N) throw new Error(`fpgaroute: net ${n.name} uses CLB (${x}, ${y}) outside the ${N}x${N} grid`);
      }
    }

    // ---- Routing-resource graph --------------------------------------------------------------
    const adj = new Map();
    const link = (a, b) => {
      if (!adj.has(a)) adj.set(a, new Set());
      if (!adj.has(b)) adj.set(b, new Set());
      adj.get(a).add(b);
      adj.get(b).add(a);
    };
    const wires = [];
    for (let j = 0; j <= N; j++) for (let x = 1; x <= N; x++) for (let t = 0; t < W; t++) wires.push(`X:${x},${j},${t}`);
    for (let i = 0; i <= N; i++) for (let y = 1; y <= N; y++) for (let t = 0; t < W; t++) wires.push(`Y:${i},${y},${t}`);
    for (const w of wires) adj.set(w, new Set());
    // Switch boxes: corner (i, j) joins the wires that end there, track to same track
    for (let i = 0; i <= N; i++) {
      for (let j = 0; j <= N; j++) {
        for (let t = 0; t < W; t++) {
          const ends = [];
          if (i >= 1) ends.push(`X:${i},${j},${t}`);
          if (i + 1 <= N) ends.push(`X:${i + 1},${j},${t}`);
          if (j >= 1) ends.push(`Y:${i},${j},${t}`);
          if (j + 1 <= N) ends.push(`Y:${i},${j + 1},${t}`);
          for (let a = 0; a < ends.length; a++) for (let b = a + 1; b < ends.length; b++) link(ends[a], ends[b]);
        }
      }
    }
    // Connection boxes: pins of CLB (x, y) to every track of the four channels around it
    const channelsAround = (x, y) => [`X:${x},${y - 1}`, `X:${x},${y}`, `Y:${x - 1},${y}`, `Y:${x},${y}`];
    for (let x = 1; x <= N; x++) {
      for (let y = 1; y <= N; y++) {
        for (const ch of channelsAround(x, y)) {
          for (let t = 0; t < W; t++) {
            link(`O:${x},${y}`, `${ch},${t}`);
            link(`I:${x},${y}`, `${ch},${t}`);
          }
        }
      }
    }
    const isWire = id => id[0] === "X" || id[0] === "Y";

    // ---- PathFinder ----------------------------------------------------------------------------
    const occ = Object.fromEntries(wires.map(w => [w, 0]));
    const hist = Object.fromEntries(wires.map(w => [w, 0]));
    const routes = nets.map(() => null);

    // Dijkstra from the source output pin to the sink input pin; returns the path and the
    // wires it expanded (for drawing the search)
    function route(net, pbase, own) {
      const src = `O:${net.source.join(",")}`, dst = `I:${net.sink.join(",")}`;
      const dist = new Map([[src, 0]]), prev = new Map(), done = new Set(), expanded = [];
      const ownSet = new Set(own || []);
      const cost = w => {
        const others = occ[w] - (ownSet.has(w) ? 1 : 0);
        return (1 + hist[w]) * (1 + others * pbase);
      };
      const queue = [[0, src]];
      while (queue.length) {
        queue.sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1));
        const [d, u] = queue.shift();
        if (done.has(u)) continue;
        done.add(u);
        if (u === dst) break;
        if (isWire(u)) expanded.push(u);
        for (const v of adj.get(u)) {
          // Only the sink's own input pin may be entered; other pins are not routing resources
          if (!isWire(v) && v !== dst) continue;
          const nd = d + (isWire(v) ? cost(v) : 0);
          if (!dist.has(v) || nd < dist.get(v) - 1e-9) { dist.set(v, nd); prev.set(v, u); queue.push([nd, v]); }
        }
      }
      if (!done.has(dst)) throw new Error(`fpgaroute: net ${net.name} cannot be routed`);
      const path = [];
      for (let v = dst; v !== undefined; v = prev.get(v)) path.unshift(v);
      return {path, cost: dist.get(dst), expanded};
    }

    const overused = () => wires.filter(w => occ[w] > 1);
    const iterations = [];
    for (let k = 1; k <= opts.max_iterations; k++) {
      const pbase = Math.round((opts.pbase_start + (k - 1) * opts.pbase_step) * 1e6) / 1e6;
      const records = [];
      nets.forEach((net, i) => {
        const old = routes[i];
        if (old) for (const w of old.path) if (isWire(w)) occ[w]--;
        const r = route(net, pbase, null);
        for (const w of r.path) if (isWire(w)) occ[w]++;
        routes[i] = r;
        const shared = r.path.filter(w => isWire(w) && occ[w] > 1);
        records.push({net, r, shared, changed: !old || old.path.join() !== r.path.join(), occ: {...occ}});
      });
      const over = overused();
      const histBefore = {...hist};
      for (const w of over) hist[w] += opts.h_step * (occ[w] - 1);
      iterations.push({k, pbase, records, over, occ: {...occ}, histBefore, routes: routes.map(r => r.path)});
      if (!over.length) break;
    }
    const last = iterations[iterations.length - 1];
    const converged = !last.over.length;

    // ---- Steps --------------------------------------------------------------------------------
    const wiresOf = path => path.filter(isWire);
    const occMap = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v > 0));
    const routeList = (paths, upto, style = "solid") => paths.slice(0, upto).map((p, i) => ({net: i, path: p, style}));
    const colorCss = c => String(c).startsWith("#") || String(c).includes("(") ? c : `var(--sv-c-${c})`;
    const netTex = n => `<b style="color:${colorCss(n.color)}">${n.name}</b>`;
    const clb = ([x, y]) => `(${x}, ${y})`;
    const code = [
      "While shared resources exist (global router)",
      "  Loop over all signals s_i (signal router)",
      "    Rip up routing tree RT_i",
      "    RT_i <- s_i",
      "    Loop until all sinks t_ij have been found",
      "      Initialize priority queue PQ to RT_i at cost 0",
      "      Loop until new t_ij is found",
      "        Remove lowest cost node m from PQ",
      "        Loop over fanouts n of node m",
      "          Add n to PQ at cost c_n + P_im",
      "        End",
      "      End",
      "      Loop over nodes n in path t_ij to s_i (backtrace)",
      "        Update c_n",
      "        Add n to RT_i",
      "      End",
      "    End",
      "  End",
      "End",
    ];
    const steps = [{
      heading: "The FPGA",
      panel: [
        `A ${N}×${N} grid of logic blocks (CLBs). Between them run routing channels with <b>${W}</b> tracks each; ` +
          "every wire is one tile long and can carry <b>one</b> net.",
        "Switch boxes (small squares) connect wires where channels cross; a track only continues on the same track.",
        "Nets to route: " + nets.map(n => `${netTex(n)} ${clb(n.source)} → ${clb(n.sink)}`).join(", ") + ".",
      ],
      fpga: {routes: [], occupancy: {}},
      lines: [],
    }];

    const detail = new Set(opts.detail.map(d => d === "last" ? last.k : d));
    for (const it of iterations) {
      if (detail.has(it.k)) {
        it.records.forEach((rec, i) => {
          const wireCount = wiresOf(rec.r.path).length;
          steps.push({
            heading: `Iteration ${it.k}: net ${netTex(rec.net)}`,
            sub: `$p_{base} = ${fmt(it.pbase)}$`,
            panel: [
              `Rip up ${netTex(rec.net)} and search from CLB ${clb(rec.net.source)} to ${clb(rec.net.sink)}. ` +
                `The faint wires are the ${rec.r.expanded.length} wires the search looked at.`,
              `Chosen route: ${wireCount} wires, cost $${fmt(rec.r.cost)}$.`,
              rec.shared.length
                ? `<span class="sv-bad">Shares ${rec.shared.length} wire${rec.shared.length > 1 ? "s" : ""} with another net</span>: ` +
                  `still cheaper than a detour at $p_{base} = ${fmt(it.pbase)}$.`
                : "No wire is shared with another net.",
            ],
            fpga: {
              routes: it.records.map((r2, j) => j === i ? null : {net: j, path: j < i ? r2.r.path : (iterations[it.k - 2] || {routes: []}).routes[j], style: "solid"})
                .filter(r2 => r2 && r2.path)
                .concat([{net: i, path: rec.r.path, style: "solid", current: true}]),
              explored: rec.r.expanded, exploredNet: i,
              occupancy: occMap(rec.occ),
            },
            lines: [2, 3, 6, 8, 9, 10, 13, 14],
          });
        });
      } else {
        const changed = it.records.filter(r => r.changed).map(r => netTex(r.net));
        steps.push({
          heading: `Iteration ${it.k}`,
          sub: `$p_{base} = ${fmt(it.pbase)}$`,
          panel: [
            changed.length ? `Rerouted onto a different path: ${changed.join(", ")}.` : "No net changed its route.",
            it.over.length ? `<span class="sv-bad">${it.over.length} over-used wire${it.over.length > 1 ? "s" : ""}</span> (red).` : "",
          ].filter(Boolean),
          fpga: {routes: routeList(it.routes, nets.length), occupancy: occMap(it.occ)},
          lines: [1, 2],
        });
        continue;
      }
      const lengths = it.routes.map((p, i) => `${netTex(nets[i])}: ${wiresOf(p).length}`).join(", ");
      steps.push({
        heading: it.over.length ? `End of iteration ${it.k}` : "Legal routing",
        sub: `$p_{base} = ${fmt(it.pbase)}$`,
        panel: it.over.length ? [
          `<span class="sv-bad">${it.over.length} wire${it.over.length > 1 ? "s are" : " is"} used by more than one net</span> (red).`,
          `Raise $p_{base}$ to $${fmt(it.pbase + opts.pbase_step)}$ and add history cost to the red wires ($h_n \\mathrel{+}= ${fmt(opts.h_step)}$ per extra net), then route again.`,
          `Wires per net: ${lengths}.`,
        ] : [
          `<b class="sv-good">Every wire carries at most one net ✓</b> PathFinder converged after <b>${it.k}</b> iteration${it.k > 1 ? "s" : ""}.`,
          `Wires per net: ${lengths} (total ${it.routes.reduce((a, p) => a + wiresOf(p).length, 0)}).`,
        ],
        fpga: {routes: routeList(it.routes, nets.length), occupancy: occMap(it.occ)},
        lines: it.over.length ? [1] : [1, 19],
      });
    }
    if (!converged) {
      steps.push({heading: "Stopped", panel: [`Still congested after ${opts.max_iterations} iterations: try more tracks.`],
        fpga: {routes: routeList(last.routes, nets.length), occupancy: occMap(last.occ)}, lines: []});
    }

    return {
      kind: "fpga",
      title: spec.title || `PathFinder on a ${N}×${N} FPGA`,
      header: spec.header || ["$Cost_n = (b_n + h_n) \\times p_n$", "$p_n = 1 + X_n \\times p_{base}$", "$b_n = 1$ per wire"],
      fpga: {grid: N, tracks: W, nets},
      steps,
      iterations,
      code,
      codeTitle: "Negotiated congestion algorithm",
      playDelay: spec.playDelay || 1400,
    };
  };
})();
