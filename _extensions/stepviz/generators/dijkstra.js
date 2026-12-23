/*
 * Dijkstra shortest-path step generator for stepviz.
 *
 * Spec fields:
 *   nodes:    {id: {x, y, label}}
 *   edges:    [[from, to, weight], ...]
 *   directed: false to treat every edge as two-way (default true)
 *   source, target: node ids
 */
(function () {
  "use strict";

  window.StepViz.generators.dijkstra = function (spec) {
    const label = id => (spec.nodes[id] && spec.nodes[id].label) || id;
    const directed = spec.directed !== false;
    const adj = {};
    for (const id of Object.keys(spec.nodes)) adj[id] = [];
    for (const [a, b, w] of spec.edges) {
      adj[a].push({to: b, w});
      if (!directed) adj[b].push({to: a, w});
    }

    const dist = {}, prev = {}, done = new Set();
    for (const id of Object.keys(spec.nodes)) dist[id] = Infinity;
    dist[spec.source] = 0;
    const show = d => d === Infinity ? "∞" : String(d);
    const tex = d => d === Infinity ? "\\infty" : String(d);

    const treeRoutes = () => Object.entries(prev).map(([v, u]) => ({path: [u, v], color: "#7a8a8f", style: "solid"}));
    const nodeStates = current => {
      const states = {};
      for (const id of Object.keys(spec.nodes)) {
        const state = id === current ? "current" : done.has(id) ? "visited" : id === spec.target ? "target" : undefined;
        states[id] = {state, badge: show(dist[id])};
      }
      return states;
    };
    const queueLine = () => {
      const q = Object.keys(dist).filter(id => !done.has(id) && dist[id] < Infinity)
        .sort((a, b) => dist[a] - dist[b]);
      return "Priority queue: " + (q.length ? q.map(id => `$${label(id)}{:}\\,${dist[id]}$`).join(", ") : "empty");
    };

    const steps = [{
      heading: "Start",
      panel: [
        `Shortest paths from $${label(spec.source)}$. Every distance starts at $\\infty$, except the source, which is $0$.`,
        "Each step takes the closest unfinished node from the priority queue and relaxes its edges.",
        queueLine(),
      ],
      routes: [],
      nodes: nodeStates(null),
      lines: [1, 2],
    }];

    while (true) {
      let u = null;
      for (const id of Object.keys(dist)) {
        if (!done.has(id) && dist[id] < Infinity && (u === null || dist[id] < dist[u])) u = id;
      }
      if (u === null) break;

      const lines = [`Pop $${label(u)}$ with distance $${dist[u]}$. Relax its edges:`];
      const relaxing = [];
      let updated = false;
      for (const {to: v, w} of adj[u]) {
        if (done.has(v)) continue;
        const cand = dist[u] + w;
        const better = cand < dist[v];
        lines.push(`<div class="sv-candidate${better ? " sv-chosen" : ""}">` +
          `$${label(v)}$: $${dist[u]} + ${w} = ${cand}$ ${better ? "&lt;" : "≥"} $${tex(dist[v])}$` +
          (better ? ' <span class="sv-check">update</span>' : " keep") + "</div>");
        relaxing.push({path: [u, v], color: "#eb811b", style: "dashed"});
        if (better) { dist[v] = cand; prev[v] = u; updated = true; }
      }
      done.add(u);
      lines.push(queueLine());
      steps.push({
        heading: `Visit $${label(u)}$`,
        sub: `${done.size} of ${Object.keys(spec.nodes).length} done`,
        panel: lines,
        routes: treeRoutes().concat(relaxing),
        nodes: nodeStates(u),
        lines: updated ? [3, 4, 5, 6, 7, 8] : [3, 4, 5, 6],
      });
    }

    const path = [];
    for (let v = spec.target; v !== undefined; v = prev[v]) path.unshift(v);
    const reached = path[0] === spec.source;
    steps.push({
      heading: "Shortest path",
      panel: reached ? [
        `$${path.map(label).join(" \\to ")}$`,
        `Length: <b>${dist[spec.target]}</b>. The grey edges form the shortest-path tree from $${label(spec.source)}$.`,
      ] : [`$${label(spec.target)}$ cannot be reached.`],
      routes: treeRoutes().concat(reached ? [{path, color: "#c0392b", style: "solid"}] : []),
      nodes: nodeStates(null),
      lines: [9],
    });

    return {
      title: spec.title,
      header: spec.header,
      graph: {nodes: spec.nodes, edges: spec.edges, directed},
      steps,
      codeTitle: "Dijkstra",
      code: [
        "dist[s] = 0; dist[v] = ∞ for every other v",
        "PQ = {s}",
        "while PQ is not empty:",
        "    u = PQ.pop_min()",
        "    for (v, w) in edges(u):",
        "        if dist[u] + w < dist[v]:",
        "            dist[v] = dist[u] + w; prev[v] = u",
        "            PQ.push(v, dist[v])",
        "path = follow prev[] back from t",
      ],
    };
  };
})();
