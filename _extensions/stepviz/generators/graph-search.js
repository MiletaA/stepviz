/*
 * Graph search generators for stepviz: BFS, DFS, A*, Bellman–Ford.
 *
 * Common spec fields:
 *   nodes:    {id: {x, y, label}}
 *   edges:    [[from, to, weight], ...]   (weight optional for BFS / DFS)
 *   directed: true / false (default false for BFS, DFS and A*, true for Bellman–Ford)
 *   source:   start node;  target: optional goal node
 */
(function () {
  "use strict";

  const G = window.StepViz.generators;

  function setup(spec, defaultDirected) {
    const directed = spec.directed === undefined ? defaultDirected : spec.directed;
    const ids = Object.keys(spec.nodes);
    const label = id => (spec.nodes[id] && spec.nodes[id].label) || id;
    const adj = Object.fromEntries(ids.map(id => [id, []]));
    for (const [a, b, w] of spec.edges) {
      adj[a].push({to: b, w: w ?? 1});
      if (!directed) adj[b].push({to: a, w: w ?? 1});
    }
    // Visit neighbours in a stable, readable order
    if (spec.sort_neighbours !== false) for (const id of ids) adj[id].sort((p, q) => String(p.to).localeCompare(String(q.to)));
    const graph = {nodes: spec.nodes, edges: spec.edges, directed};
    return {directed, ids, label, adj, graph};
  }

  const treeRoutes = (parent, color = "blue") =>
    Object.entries(parent).filter(([, u]) => u !== null).map(([v, u]) => ({path: [u, v], color}));

  function pathTo(parent, target) {
    const path = [];
    for (let v = target; v !== undefined && v !== null; v = parent[v]) path.unshift(v);
    return path;
  }

  /* Breadth-first search: badges are the number of edges from the source. */
  G.bfs = function (spec) {
    const {ids, label, adj, graph} = setup(spec, false);
    const s = spec.source, level = {[s]: 0}, parent = {[s]: null}, done = new Set();
    const queue = [s];
    const states = cur => Object.fromEntries(ids.map(id => [id, {
      state: id === cur ? "current" : done.has(id) ? "visited" : id in level ? "active" : id === spec.target ? "target" : undefined,
      badge: id in level ? String(level[id]) : undefined,
    }]));
    const q = () => `Queue: $[${queue.map(label).join(",\\ ")}]$`;
    const steps = [{
      heading: "Start",
      panel: [`Start at $${label(s)}$ (distance 0). BFS visits nodes in rings: everything 1 edge away, then 2, and so on.`, q()],
      nodes: states(null), lines: [1, 2],
    }];
    while (queue.length) {
      const u = queue.shift();
      const found = [], seen = [], routes = [];
      for (const {to: v} of adj[u]) {
        if (v in level) { if (!done.has(v) && v !== u) seen.push(v); continue; }
        level[v] = level[u] + 1; parent[v] = u; queue.push(v); found.push(v);
        routes.push({path: [u, v], color: "orange", style: "dashed"});
      }
      done.add(u);
      steps.push({
        heading: `Visit $${label(u)}$`,
        sub: `distance ${level[u]}`,
        panel: [
          found.length ? `New neighbours: ${found.map(v => `$${label(v)}$`).join(", ")} at distance ${level[u] + 1}.` : "No new neighbours.",
          q(),
        ],
        routes: treeRoutes(parent).concat(routes),
        nodes: states(u),
        lines: found.length ? [3, 4, 5, 6, 7, 8] : [3, 4, 5, 6],
      });
      if (u === spec.target && spec.stop_at_target) break;
    }
    const finalRoutes = treeRoutes(parent);
    const panel = ["The blue edges form the BFS tree: each one is a shortest path in number of edges."];
    if (spec.target && spec.target in level) {
      const path = pathTo(parent, spec.target);
      finalRoutes.push({path, color: "red"});
      panel.push(`Shortest path to $${label(spec.target)}$: $${path.map(label).join(" \\to ")}$ (${level[spec.target]} edges).`);
    }
    steps.push({heading: "Done", panel, routes: finalRoutes, nodes: states(null), lines: [9]});
    return {
      title: spec.title || "Breadth-first search", header: spec.header, graph, steps,
      codeTitle: "BFS",
      code: [
        "dist[s] = 0",
        "queue = [s]",
        "while queue is not empty:",
        "    u = queue.pop_front()",
        "    for v in neighbours(u):",
        "        if v not seen:",
        "            dist[v] = dist[u] + 1; parent[v] = u",
        "            queue.push_back(v)",
        "path = follow parent[] back from t",
      ],
    };
  };

  /* Depth-first search with discovery / finish times. */
  G.dfs = function (spec) {
    const {ids, label, adj, graph, directed} = setup(spec, false);
    const disc = {}, fin = {}, parent = {};
    let time = 0;
    const stack = [];
    const extra = [];
    const steps = [];
    const states = cur => Object.fromEntries(ids.map(id => [id, {
      state: id === cur ? "current" : id in fin ? "visited" : id in disc ? "active" : undefined,
      badge: id in fin ? `${disc[id]}/${fin[id]}` : id in disc ? String(disc[id]) : undefined,
    }]));
    const st = () => `Call stack: $[${stack.map(label).join(",\\ ")}]$`;
    steps.push({
      heading: "Start",
      panel: [`Depth-first search from $${label(spec.source)}$: go as deep as possible, then back up.`,
        "Badges show discovery time, then discovery/finish time."],
      nodes: states(null), lines: [1],
    });

    const visit = u => {
      disc[u] = ++time;
      stack.push(u);
      steps.push({
        heading: `Enter $${label(u)}$`, sub: `time ${disc[u]}`,
        panel: [parent[u] ? `Reached from $${label(parent[u])}$.` : "Start node.", st()],
        routes: treeRoutes(parent).concat(extra), nodes: states(u), lines: [2, 3],
      });
      for (const {to: v} of adj[u]) {
        if (!(v in disc)) {
          parent[v] = u;
          visit(v);
        } else if (!(v in fin) && (directed || v !== parent[u])) {
          // Edge back to a node still on the stack: a cycle
          extra.push({path: [u, v], color: "red", style: "dashed"});
        }
      }
      fin[u] = ++time;
      stack.pop();
      steps.push({
        heading: `Finish $${label(u)}$`, sub: `time ${fin[u]}`,
        panel: ["All neighbours explored, back up.", st()],
        routes: treeRoutes(parent).concat(extra), nodes: states(stack[stack.length - 1] || null), lines: [6],
      });
    };
    parent[spec.source] = null;
    visit(spec.source);
    steps.push({
      heading: "Done",
      panel: ["Blue edges form the DFS tree." +
        (extra.length ? " Dashed red edges point back to a node that was still open: the graph has a cycle." : " No edge pointed back to an open node: no cycle was found."),
        "Finish times in reverse order give a topological order when the graph is directed and acyclic."],
      routes: treeRoutes(parent).concat(extra), nodes: states(null), lines: [],
    });
    return {
      title: spec.title || "Depth-first search", header: spec.header, graph, steps,
      codeTitle: "DFS",
      code: [
        "dfs(s)",
        "def dfs(u):",
        "    disc[u] = ++time",
        "    for v in neighbours(u):",
        "        if v not discovered: parent[v] = u; dfs(v)",
        "    finish[u] = ++time",
      ],
    };
  };

  /* A*: like Dijkstra, but ordered by f = g + h, where h estimates the distance to the target. */
  G.astar = function (spec) {
    const {ids, label, adj, graph} = setup(spec, false);
    const s = spec.source, t = spec.target;
    const scale = spec.heuristic_scale ?? 1;
    const h = spec.h || Object.fromEntries(ids.map(id => {
      const a = spec.nodes[id], b = spec.nodes[t];
      return [id, Math.round(Math.hypot(a.x - b.x, a.y - b.y) * scale * 10) / 10];
    }));
    const g = {[s]: 0}, parent = {[s]: null}, closed = new Set();
    const open = new Set([s]);
    const f = id => Math.round((g[id] + h[id]) * 10) / 10;
    const states = cur => Object.fromEntries(ids.map(id => [id, {
      state: id === cur ? "current" : closed.has(id) ? "visited" : open.has(id) ? "active" : id === t ? "target" : undefined,
      badge: id in g ? `f${f(id)}` : `h${h[id]}`,
    }]));
    const openLine = () => "Open: " + ([...open].sort((a, b) => f(a) - f(b))
      .map(id => `$${label(id)}$ ($${g[id]} + ${h[id]} = ${f(id)}$)`).join(", ") || "empty");
    const steps = [{
      heading: "Start",
      panel: [
        `$h$ estimates the remaining distance to $${label(t)}$` + (spec.h ? "." : " (straight-line distance)."),
        "Always expand the open node with the smallest $f = g + h$: cost so far plus estimate.",
        openLine(),
      ],
      nodes: states(null), lines: [1, 2],
    }];
    let reached = false;
    while (open.size) {
      const u = [...open].reduce((a, b) => f(b) < f(a) ? b : a);
      open.delete(u);
      closed.add(u);
      if (u === t) { reached = true; break; }
      const lines = [`Expand $${label(u)}$: $f = ${g[u]} + ${h[u]} = ${f(u)}$`];
      const routes = [];
      for (const {to: v, w} of adj[u]) {
        if (closed.has(v)) continue;
        const cand = g[u] + w;
        const better = !(v in g) || cand < g[v];
        lines.push(`<div class="sv-candidate${better ? " sv-chosen" : ""}">$${label(v)}$: $g = ${g[u]} + ${w} = ${cand}$` +
          (better ? ` <span class="sv-check">update</span>` : ` ≥ $${g[v]}$, keep`) + "</div>");
        routes.push({path: [u, v], color: "orange", style: "dashed"});
        if (better) { g[v] = cand; parent[v] = u; open.add(v); }
      }
      lines.push(openLine());
      steps.push({
        heading: `Expand $${label(u)}$`, sub: `${closed.size} expanded`,
        panel: lines, routes: treeRoutes(parent, "grey").concat(routes), nodes: states(u), lines: [3, 4, 6, 7, 8, 9],
      });
    }
    const path = reached ? pathTo(parent, t) : [];
    steps.push({
      heading: reached ? "Goal reached" : "No path",
      panel: reached ? [
        `$${path.map(label).join(" \\to ")}$, length <b>${g[t]}</b>.`,
        `Expanded ${closed.size} of ${ids.length} nodes. Dijkstra expands every node closer than the goal; the estimate $h$ lets A* skip some.`,
      ] : [`$${label(t)}$ cannot be reached.`],
      routes: treeRoutes(parent, "grey").concat(reached ? [{path, color: "red"}] : []),
      nodes: states(null), lines: [5],
    });
    return {
      title: spec.title || "A* search", header: spec.header, graph, steps,
      codeTitle: "A*",
      code: [
        "g[s] = 0; open = {s}",
        "f(n) = g[n] + h(n)",
        "while open is not empty:",
        "    u = node in open with the smallest f",
        "    if u == target: return path",
        "    for (v, w) in edges(u):",
        "        if g[u] + w < g[v]:",
        "            g[v] = g[u] + w; parent[v] = u",
        "            add v to open",
      ],
    };
  };

  /* Bellman–Ford: relax every edge, |V| - 1 rounds; works with negative weights. */
  G.bellmanford = function (spec) {
    const {ids, label, graph, directed} = setup(spec, true);
    const edges = spec.edges.flatMap(([a, b, w]) => directed ? [[a, b, w]] : [[a, b, w], [b, a, w]]);
    const dist = Object.fromEntries(ids.map(id => [id, Infinity])), parent = {};
    dist[spec.source] = 0;
    const show = d => d === Infinity ? "∞" : String(d);
    const tex = d => d === Infinity ? "\\infty" : String(d);
    const states = changed => Object.fromEntries(ids.map(id => [id, {
      state: changed.has(id) ? "current" : dist[id] < Infinity ? "visited" : undefined,
      badge: show(dist[id]),
    }]));
    const steps = [{
      heading: "Start",
      panel: [`Distances start at $\\infty$, except $${label(spec.source)}$ = 0.`,
        `Each round tries every edge once. After $|V| - 1 = ${ids.length - 1}$ rounds all shortest paths are found, even with negative weights.`],
      nodes: states(new Set()), lines: [1],
    }];
    for (let round = 1; round <= ids.length - 1; round++) {
      const changed = new Set(), lines = [], routes = [];
      for (const [a, b, w] of edges) {
        if (dist[a] === Infinity) continue;
        if (dist[a] + w < dist[b]) {
          lines.push(`<div class="sv-candidate sv-chosen">$${label(b)}$: $${dist[a]} + (${w}) = ${dist[a] + w} < ${tex(dist[b])}$</div>`);
          dist[b] = dist[a] + w; parent[b] = a; changed.add(b);
          routes.push({path: [a, b], color: "orange"});
        }
      }
      steps.push({
        heading: `Round ${round}`, sub: `of ${ids.length - 1}`,
        panel: lines.length ? lines : ["No distance changed: everything is already final."],
        routes: treeRoutes(parent, "grey").concat(routes), nodes: states(changed), lines: lines.length ? [2, 3, 4, 5] : [2, 3, 4],
      });
      if (!lines.length) break;
    }
    const cycle = edges.find(([a, b, w]) => dist[a] + w < dist[b]);
    steps.push({
      heading: cycle ? "Negative cycle!" : "Done",
      panel: cycle
        ? [`Edge $${label(cycle[0])} \\to ${label(cycle[1])}$ can still be relaxed after $|V| - 1$ rounds, so a negative cycle is reachable and shortest paths are undefined.`]
        : ["One more pass changes nothing: no negative cycle.", "Grey edges form the shortest-path tree."],
      routes: treeRoutes(parent, "grey").concat(cycle ? [{path: [cycle[0], cycle[1]], color: "red"}] : []),
      nodes: states(new Set()), lines: [6, 7],
    });
    return {
      title: spec.title || "Bellman–Ford", header: spec.header, graph, steps,
      codeTitle: "Bellman–Ford",
      code: [
        "dist[s] = 0; dist[v] = ∞ for every other v",
        "repeat |V| - 1 times:",
        "    for (u, v, w) in edges:",
        "        if dist[u] + w < dist[v]:",
        "            dist[v] = dist[u] + w; parent[v] = u",
        "for (u, v, w) in edges:",
        "    if dist[u] + w < dist[v]: negative cycle",
      ],
    };
  };
})();
