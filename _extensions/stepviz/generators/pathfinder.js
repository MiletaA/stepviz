/*
 * PathFinder (negotiated congestion) step generator for stepviz.
 *
 * Follows the cost model used in the slides:
 *   Cost(path) = (sum of delays + sum of h_n) * product over shared nodes of p_n
 *   p_n        = 1 + X_n * p_base
 * where X_n is the number of nets already routed through n in the current iteration.
 * Every iteration rips up all nets and reroutes them in order; p_base grows by a fixed
 * step after each iteration, and (when history is on) h_n grows for over-used nodes.
 *
 * Spec fields:
 *   nodes:  {id: {x, y, label}}
 *   edges:  [[from, to, delay], ...]
 *   nets:   [{source, sink, color}]
 *   pathfinder: {pbase_start, pbase_step, history, h_step, max_iterations, detail}
 *     detail: iterations shown step by step; "last" means the final iteration.
 */
(function () {
  "use strict";

  const EPS = 1e-9;
  const fmt = v => String(Math.round(v * 100) / 100);
  const round6 = v => Math.round(v * 1e6) / 1e6;

  window.StepViz.generators.pathfinder = function (spec) {
    const opts = Object.assign({
      pbase_start: 0.1, pbase_step: 0.1, history: false, h_step: 1,
      max_iterations: 100, detail: [1, "last"],
    }, spec.pathfinder || {});

    const label = id => (spec.nodes[id] && spec.nodes[id].label) || id;
    const edges = spec.edges.map(([from, to, delay]) => ({from, to, delay, label: delay}));
    const out = {};
    for (const e of edges) (out[e.from] = out[e.from] || []).push(e);

    // Net endpoints are private; every other node is a shared routing resource
    const endpoints = new Set(spec.nets.flatMap(n => [n.source, n.sink]));
    const isShared = id => !endpoints.has(id);

    function simplePaths(src, dst) {
      const result = [];
      (function walk(node, nodes, delays) {
        if (node === dst) { result.push({nodes: nodes.slice(), delays: delays.slice()}); return; }
        for (const e of out[node] || []) {
          if (nodes.includes(e.to)) continue;
          nodes.push(e.to); delays.push(e.delay);
          walk(e.to, nodes, delays);
          nodes.pop(); delays.pop();
        }
      })(src, [src], []);
      return result;
    }

    const nets = spec.nets.map(n => ({...n, candidates: simplePaths(n.source, n.sink)}));
    const h = {};
    for (const id of Object.keys(spec.nodes)) if (isShared(id)) h[id] = 0;

    function routeIteration(k) {
      const pbase = round6(opts.pbase_start + (k - 1) * opts.pbase_step);
      const occ = {};
      const records = [];
      for (const net of nets) {
        const evaluated = net.candidates.map(c => {
          const shared = c.nodes.filter(isShared);
          const terms = c.delays.map(String);
          let base = c.delays.reduce((a, b) => a + b, 0);
          if (opts.history) for (const n of shared) { terms.push(fmt(h[n])); base += h[n]; }
          let factor = 1;
          const factors = shared.map(n => {
            const x = occ[n] || 0;
            factor *= 1 + x * pbase;
            return `(1 + ${x} \\times ${fmt(pbase)})`;
          });
          const cost = round6(base * factor);
          const tex = `Cost = (${terms.join(" + ")})` +
            (factors.length ? " \\times " + factors.join(" \\times ") : "") + ` = ${fmt(cost)}`;
          return {...c, shared, cost, tex};
        });
        let best = 0;
        evaluated.forEach((c, i) => { if (c.cost < evaluated[best].cost - EPS) best = i; });
        for (const n of evaluated[best].shared) occ[n] = (occ[n] || 0) + 1;
        records.push({net, evaluated, best, occ: {...occ}});
      }
      const overused = Object.keys(occ).filter(n => occ[n] > 1);
      const hBefore = {...h};
      if (opts.history) for (const n of overused) h[n] = round6(h[n] + opts.h_step);
      return {k, pbase, records, occ, overused, hBefore};
    }

    const iterations = [];
    for (let k = 1; k <= opts.max_iterations; k++) {
      const it = routeIteration(k);
      iterations.push(it);
      if (!it.overused.length) break;
    }
    const last = iterations[iterations.length - 1];
    const converged = !last.overused.length;

    const pathTex = nodes => "$" + nodes.map(label).join(" \\to ") + "$";
    const chosenRoutes = (records, upto) => records.slice(0, upto).map(r => ({
      path: r.evaluated[r.best].nodes, color: r.net.color, style: "solid",
    }));
    const nodeStates = occ => {
      const states = {};
      for (const [n, x] of Object.entries(occ)) {
        if (x > 0) states[n] = {state: x > 1 ? "congested" : "active", badge: `×${x}`};
      }
      return states;
    };
    const iterationSub = it => `$p_{base} = ${fmt(it.pbase)}$` +
      (opts.history ? "&nbsp;&nbsp;" + Object.keys(it.hBefore).map(n => `$h_{${label(n)}} = ${fmt(it.hBefore[n])}$`).join(", ") : "");

    const header = spec.header || (opts.history
      ? ["$Cost_n = (delay_n + h_n) \\times p_n$", "$p_n = 1 + X_n \\times p_{base}$", "$h_n$ of over-used nodes grows every iteration"]
      : ["$Cost_n = delay_n \\times p_n$", "$p_n = 1 + X_n \\times p_{base}$", "$p_{base}$ increases after every iteration"]);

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
    const LINES_NET = [2, 3, 8, 9, 10, 13, 14, 15];

    const steps = [];
    steps.push({
      heading: spec.intro_heading || "The routing problem",
      lines: [1],
      panel: spec.intro || [
        "Each net must connect its source to its sink: " +
          spec.nets.map(n => `<span style="color:${n.color}">${pathTex([n.source, n.sink])}</span>`).join(", ") + ".",
        "The middle nodes are shared routing resources. Two nets may not use the same one.",
        "Numbers in brackets are delays. Click <b>Next</b> to watch PathFinder negotiate.",
      ],
      routes: [],
      nodes: {},
    });

    const detailSet = new Set(opts.detail.map(d => d === "last" ? last.k : d));

    function detailedIteration(it) {
      it.records.forEach((r, i) => {
        const routes = chosenRoutes(it.records, i);
        r.evaluated.forEach((c, j) => {
          if (j !== r.best) routes.push({path: c.nodes, color: r.net.color, style: "dashed"});
        });
        routes.push({path: r.evaluated[r.best].nodes, color: r.net.color, style: "solid"});
        steps.push({
          heading: `Iteration ${it.k}`,
          sub: iterationSub(it),
          panel: [`Routing <b style="color:${r.net.color}">${pathTex([r.net.source, r.net.sink])}</b>:`].concat(
            r.evaluated.map((c, j) =>
              `<div class="sv-candidate${j === r.best ? " sv-chosen" : ""}">` +
              `<b>${pathTex(c.nodes)}</b>${j === r.best ? ' <span class="sv-check">✓</span>' : ""}` +
              `<br>$${c.tex}$</div>`)),
          routes,
          nodes: nodeStates(r.occ),
          lines: LINES_NET,
        });
      });
      const nextP = fmt(it.pbase + opts.pbase_step);
      steps.push({
        heading: `End of iteration ${it.k}`,
        sub: iterationSub(it),
        panel: it.overused.length
          ? it.overused.map(n => `$${label(n)}$ is used by ${it.occ[n]} nets: <b class="sv-bad">congestion</b>.`).concat([
              `Rip up every net, raise $p_{base}$ to $${nextP}$` +
                (opts.history ? ", increase $h_n$ of the over-used nodes" : "") + " and route again.",
            ])
          : [`No resource is shared by two nets. <b class="sv-good">Routing is legal ✓</b>`,
             `PathFinder converged after <b>${it.k}</b> iteration${it.k > 1 ? "s" : ""}.`],
        routes: chosenRoutes(it.records, it.records.length),
        nodes: nodeStates(it.occ),
        lines: it.overused.length ? [1] : [1, 19],
      });
    }

    // Iterations not shown in detail are summarised, grouping runs with the same routes
    function summary(skipped) {
      const groups = [];
      for (const it of skipped) {
        const key = it.records.map(r => r.best).join(",");
        const g = groups[groups.length - 1];
        if (g && g.key === key) g.to = it; else groups.push({key, from: it, to: it});
      }
      const lastIt = skipped[skipped.length - 1];
      steps.push({
        heading: `Iterations ${skipped[0].k}–${lastIt.k}`,
        sub: `$p_{base}$ grows from $${fmt(skipped[0].pbase)}$ to $${fmt(lastIt.pbase)}$`,
        panel: groups.map(g => {
          const range = g.from.k === g.to.k ? `Iteration ${g.from.k}` : `Iterations ${g.from.k}–${g.to.k}`;
          const routes = g.from.records.map(r =>
            `<span style="color:${r.net.color}">${pathTex(r.evaluated[r.best].nodes)}</span>`).join(", ");
          const shared = g.from.overused.map(n => `$${label(n)}$ ×${g.from.occ[n]}`).join(", ");
          return `<div class="sv-candidate"><b>${range}</b>: ${routes}` +
            (shared ? `<br><span class="sv-bad">shared: ${shared}</span>` : "") + "</div>";
        }),
        routes: chosenRoutes(lastIt.records, lastIt.records.length),
        nodes: nodeStates(lastIt.occ),
        lines: [1, 2],
      });
    }

    let skipped = [];
    for (const it of iterations) {
      if (detailSet.has(it.k)) {
        if (skipped.length) { summary(skipped); skipped = []; }
        detailedIteration(it);
      } else {
        skipped.push(it);
      }
    }
    if (skipped.length) summary(skipped);
    if (!converged) {
      steps.push({
        heading: "Stopped", panel: [`No legal routing after ${opts.max_iterations} iterations.`],
        routes: chosenRoutes(last.records, last.records.length), nodes: nodeStates(last.occ),
      });
    }

    return {
      title: spec.title,
      header,
      graph: {nodes: spec.nodes, edges},
      steps,
      iterations,
      code,
      codeTitle: "Negotiated congestion algorithm",
    };
  };
})();
