/*
 * Network generators for stepviz:
 *   distancevector  RIP-style distance-vector routing, a link failure and count-to-infinity
 *   linkstate       OSPF-style flooding of link-state packets, then shortest paths at one router
 *   stp             Spanning Tree Protocol: root election, root ports, designated and blocked ports
 *   maxflow         Edmonds–Karp maximum flow and the minimum cut
 *   noc             a network-on-chip mesh: XY routing, a wormhole deadlock and the turn model
 *   topology        hypercube, butterfly, Beneš and dragonfly networks with their routing schemes
 */
(function () {
  "use strict";

  const G = window.StepViz.generators;
  const COLORS = ["blue", "green", "purple", "orange", "teal", "pink", "yellow", "red"];
  const flowColor = i => COLORS[i % COLORS.length];
  const colorCss = c => `var(--sv-c-${c})`;
  const labelOf = spec => id => (spec.nodes[id] && spec.nodes[id].label) || id;

  function undirected(spec) {
    const adj = {};
    for (const id of Object.keys(spec.nodes)) adj[id] = [];
    for (const [a, b, c] of spec.edges) {
      adj[a].push({to: b, cost: c ?? 1});
      adj[b].push({to: a, cost: c ?? 1});
    }
    for (const id of Object.keys(adj)) adj[id].sort((p, q) => String(p.to).localeCompare(String(q.to)));
    return adj;
  }

  // ---- Distance vector ------------------------------------------------------------------------
  G.distancevector = function (spec) {
    const ids = Object.keys(spec.nodes), label = labelOf(spec);
    const INF = spec.infinity || 16;
    const fix = spec.fix || "none";               // "none" or "poison-reverse" (same as split horizon here)
    const focus = spec.focus || ids[ids.length - 1];
    let links = spec.edges.map(([a, b, c]) => ({a, b, c: c ?? 1, up: true}));
    const neighbours = x => links.filter(l => l.up && (l.a === x || l.b === x)).map(l => ({n: l.a === x ? l.b : l.a, c: l.c}));
    const D = {}, hop = {};
    for (const x of ids) {
      D[x] = {}; hop[x] = {};
      for (const d of ids) { D[x][d] = x === d ? 0 : INF; hop[x][d] = null; }
      for (const {n, c} of neighbours(x)) { D[x][n] = Math.min(INF, c); hop[x][n] = n; }
    }
    const show = v => v >= INF ? "∞" : v;
    const idx = Object.fromEntries(ids.map((id, i) => [id, i]));
    const snapshot = () => { const set = {}; for (const x of ids) for (const d of ids) set[`${idx[x]},${idx[d]}`] = show(D[x][d]); return set; };
    const failed = new Set();
    const graphState = () => {
      const routes = ids.filter(x => x !== focus && hop[x][focus] && D[x][focus] < INF)
        .map(x => ({path: [x, hop[x][focus]], color: "blue"}));
      const nodes = Object.fromEntries(ids.map(x => [x, {state: x === focus ? "target" : undefined, badge: String(show(D[x][focus]))}]));
      const edges = Object.fromEntries([...failed].map(k => [k, {state: "down"}]));
      return {routes, nodes, edges};
    };
    const steps = [{
      heading: "Each router knows only its neighbours",
      panel: [
        "The table: row = router, column = destination, value = cost of its best route. Badges and arrows show the routes towards " +
          `<b>${label(focus)}</b> (arrow = next hop).`,
        `Every round, each router sends its whole row to its neighbours and keeps, for each destination, the cheapest neighbour + link cost. ` +
          `RIP counts ${INF} as infinity (unreachable).`,
      ],
      set: {D: snapshot()},
      ...graphState(),
      lines: [1],
    }];

    function round() {
      const old = {}; for (const x of ids) old[x] = {...D[x]};
      const oldHop = {}; for (const x of ids) oldHop[x] = {...hop[x]};
      const changes = [];
      for (const x of ids) {
        for (const d of ids) {
          if (d === x) continue;
          let best = INF, via = null;
          for (const {n, c} of neighbours(x)) {
            // Poison reverse: n tells x "infinity" for routes that go through x
            const adv = fix !== "none" && oldHop[n][d] === x ? INF : old[n][d];
            const v = Math.min(INF, c + adv);
            if (v < best || (v === best && via !== null && n < via)) { best = v; via = best < INF ? n : null; }
          }
          if (best !== old[x][d] || via !== oldHop[x][d]) {
            changes.push({x, d, from: old[x][d], to: best, via});
            D[x][d] = best; hop[x][d] = via;
          }
        }
      }
      return changes;
    }
    const changeLines = changes => changes.slice(0, 8).map(ch =>
      `<div class="sv-candidate${ch.to < ch.from ? " sv-chosen" : ""}">${label(ch.x)} → ${label(ch.d)}: ` +
      `${show(ch.from)} → <b>${show(ch.to)}</b>${ch.via ? ` via ${label(ch.via)}` : ""}</div>`)
      .concat(changes.length > 8 ? [`… and ${changes.length - 8} more`] : []);
    const cellsOf = changes => ({D: Object.fromEntries(changes.map(ch => [`${idx[ch.x]},${idx[ch.d]}`, ch.to > ch.from ? "bad" : "good"]))});

    let k = 0;
    for (;;) {
      const changes = round();
      if (!changes.length) break;
      k++;
      steps.push({heading: `Round ${k}`, panel: changeLines(changes), set: {D: snapshot()}, cells: cellsOf(changes),
        ...graphState(), lines: [2, 3, 4, 5]});
    }
    steps.push({heading: "Converged", panel: ["No table changes any more: every router has its shortest routes."],
      ...graphState(), cols: {D: [idx[focus]]}, lines: [2]});

    if (spec.fail) {
      const [a, b] = spec.fail;
      const link = links.find(l => (l.a === a && l.b === b) || (l.a === b && l.b === a));
      if (!link) throw new Error(`distancevector: no link ${a}-${b} to fail`);
      link.up = false;
      failed.add(`${link.a}>${link.b}`);
      // The two ends notice at once: routes through the dead link become unreachable
      const changes = [];
      for (const [x, y] of [[a, b], [b, a]]) {
        for (const d of ids) {
          if (hop[x][d] === y) { changes.push({x, d, from: D[x][d], to: INF, via: null}); D[x][d] = INF; hop[x][d] = null; }
        }
      }
      steps.push({
        heading: `Link ${label(a)}–${label(b)} fails`,
        panel: [`${label(a)} and ${label(b)} notice and mark the routes through the dead link as unreachable.`].concat(changeLines(changes)),
        set: {D: snapshot()}, cells: cellsOf(changes), ...graphState(), lines: [6],
      });
      let r = 0, counting = false;
      const max = spec.maxRounds || 25;
      for (; r < max; r++) {
        const ch = round();
        if (!ch.length) break;
        const up = ch.filter(c => c.to > c.from);
        if (up.length && up.some(c => c.to < INF)) counting = true;
        const loop = ids.some(x => { const n = hop[x][focus]; return n && hop[n][focus] === x; });
        steps.push({
          heading: `After the failure: round ${r + 1}`,
          panel: changeLines(ch).concat(loop ? [`<span class="sv-bad">Routing loop: two routers point at each other for ${label(focus)}.</span>`] : []),
          set: {D: snapshot()}, cells: cellsOf(ch), ...graphState(), lines: [2, 3, 4, 5],
        });
      }
      steps.push({
        heading: counting ? "Count to infinity" : "Converged again",
        panel: counting ? [
          `The routers kept offering each other a route that went through the dead link, raising the cost by one link at a time until it reached ${INF} (= unreachable).`,
          fix === "none" ? "Split horizon / poison reverse (`\"fix\": \"poison-reverse\"`) stops this for loops of two routers: a router never offers a route back to the neighbour it uses." : "",
        ].filter(Boolean) : [fix !== "none" ? "With poison reverse the bad news spread at once: no counting to infinity." : "The network found the remaining routes."],
        ...graphState(), cols: {D: [idx[focus]]}, lines: [7],
      });
    }

    return {
      title: spec.title || "Distance-vector routing",
      header: spec.header || [`$D_x(d) = \\min_n \\big(c(x, n) + D_n(d)\\big)$`, `∞ = ${INF}`],
      graph: {nodes: spec.nodes, edges: spec.edges, directed: false},
      matrices: [{id: "D", title: "routing tables", rowLabels: ids.map(label), colLabels: ids.map(label),
        values: ids.map(() => ids.map(() => ""))}],
      steps,
      codeTitle: "Distance vector (RIP)",
      code: [
        "D[x][x] = 0;  D[x][n] = c(x, n) for neighbours",
        "every round, every router x:",
        "    send its vector D[x] to its neighbours",
        "    for each destination d:",
        "        D[x][d] = min over neighbours n of c(x, n) + D[n][d]",
        "a link fails: routes through it become infinity",
        "keep exchanging until nothing changes (or infinity is reached)",
      ],
    };
  };

  // ---- Link state ------------------------------------------------------------------------------
  G.linkstate = function (spec) {
    const ids = Object.keys(spec.nodes), label = labelOf(spec), adj = undirected(spec);
    const router = spec.router || ids[0];
    const known = Object.fromEntries(ids.map(x => [x, new Set([x])]));
    const idx = Object.fromEntries(ids.map((id, i) => [id, i]));
    const table = () => { const set = {}; for (const x of ids) for (const o of ids) set[`${idx[x]},${idx[o]}`] = known[x].has(o) ? "✓" : ""; return set; };
    const steps = [{
      heading: "Every router describes its own links",
      panel: [
        "Each router makes a link-state packet (LSP): its neighbours and link costs. The table shows which LSPs each router has (row = router, column = whose LSP).",
        "Routers flood every LSP they receive to all their neighbours, so in the end everyone has the whole map.",
      ],
      set: {LSDB: table()}, routes: [], nodes: {}, lines: [1],
    }];
    for (let r = 1; r <= ids.length; r++) {
      const before = Object.fromEntries(ids.map(x => [x, new Set(known[x])]));
      const routes = [], cells = {};
      for (const x of ids) {
        for (const {to: n} of adj[x]) {
          const gained = [...before[n]].filter(o => !known[x].has(o));
          if (gained.length) routes.push({path: [n, x], color: "blue", style: "dashed"});
          for (const o of gained) { known[x].add(o); cells[`${idx[x]},${idx[o]}`] = "good"; }
        }
      }
      if (!Object.keys(cells).length) break;
      const missing = ids.reduce((a, x) => a + ids.length - known[x].size, 0);
      steps.push({
        heading: `Flooding: round ${r}`,
        panel: [`${Object.keys(cells).length} new LSPs arrive (dashed arrows).`,
          missing ? `${missing} still missing.` : "<b class=\"sv-good\">Every router has every LSP: all databases are identical ✓</b>"],
        set: {LSDB: table()}, cells: {LSDB: cells}, routes,
        nodes: Object.fromEntries(ids.map(x => [x, {state: known[x].size === ids.length ? "visited" : undefined, badge: `${known[x].size}/${ids.length}`}])),
        lines: [2, 3],
      });
    }
    // Then shortest paths at one router, with the Dijkstra generator on the same map
    const spf = G.dijkstra({nodes: spec.nodes, edges: spec.edges, directed: false, source: router, target: spec.target || ids[ids.length - 1]});
    for (const s of spf.steps) {
      steps.push({...s, heading: `SPF at ${label(router)}: ${s.heading}`, lines: (s.lines || []).map(n => n + 4)});
    }
    return {
      title: spec.title || "Link-state routing",
      header: spec.header || ["flood the map, then run Dijkstra locally"],
      graph: {nodes: spec.nodes, edges: spec.edges, directed: false},
      matrices: [{id: "LSDB", title: "link-state databases", rowLabels: ids.map(label), colLabels: ids.map(label),
        values: ids.map(() => ids.map(() => ""))}],
      steps,
      codeTitle: "Link state (OSPF)",
      code: ["each router builds an LSP: its links and costs", "send every new LSP to all neighbours",
        "repeat until every database has every LSP", "then, at each router, Dijkstra on the full map:"].concat(spf.code),
    };
  };

  // ---- Spanning Tree Protocol ------------------------------------------------------------------
  G.stp = function (spec) {
    const ids = Object.keys(spec.nodes), label = labelOf(spec), adj = undirected(spec);
    const bid = Object.fromEntries(ids.map((id, i) => [id, spec.nodes[id].bridgeId ?? (i + 1)]));
    const nameOf = x => `${label(x)}`;
    const believe = Object.fromEntries(ids.map(x => [x, x]));
    const steps = [{
      heading: "Bridges with loops",
      panel: [
        "The links form loops, so a broadcast would circle forever. STP turns some ports off to leave a tree.",
        "Each bridge has an ID (badge); the lowest ID becomes the root. Link costs are in brackets.",
      ],
      nodes: Object.fromEntries(ids.map(x => [x, {badge: `id ${bid[x]}`}])), routes: [], lines: [1],
    }];
    for (let r = 1; r <= ids.length; r++) {
      const old = {...believe};
      let changed = 0;
      for (const x of ids) for (const {to: n} of adj[x]) if (bid[old[n]] < bid[believe[x]]) { believe[x] = old[n]; changed++; }
      if (!changed) break;
      steps.push({
        heading: `Root election: BPDU round ${r}`,
        panel: ["Each bridge tells its neighbours who it thinks the root is, and adopts any lower ID it hears.",
          ids.map(x => `${nameOf(x)}: ${nameOf(believe[x])}`).join(", ")],
        nodes: Object.fromEntries(ids.map(x => [x, {state: believe[x] === x ? "current" : undefined, badge: `root ${nameOf(believe[x])}`}])),
        routes: [], lines: [2, 3],
      });
    }
    const root = ids.reduce((a, b) => (bid[a] < bid[b] ? a : b));
    // Root path cost, ties broken by the lower bridge ID of the neighbour
    const cost = {[root]: 0}, parent = {};
    const done = new Set();
    while (done.size < ids.length) {
      let u = null;
      for (const x of ids) if (!done.has(x) && cost[x] !== undefined && (u === null || cost[x] < cost[u] || (cost[x] === cost[u] && bid[x] < bid[u]))) u = x;
      if (u === null) break;
      done.add(u);
      for (const {to: v, cost: c} of adj[u]) {
        const nc = cost[u] + c;
        if (!done.has(v) && (cost[v] === undefined || nc < cost[v] || (nc === cost[v] && bid[u] < bid[parent[v]]))) { cost[v] = nc; parent[v] = u; }
      }
    }
    const treeRoutes = () => Object.entries(parent).map(([v, u]) => ({path: [v, u], color: "green"}));
    steps.push({
      heading: `Root ports`,
      panel: [`${nameOf(root)} has the lowest ID: it is the root bridge.`,
        "Every other bridge picks its <b>root port</b>: the port with the cheapest path to the root (ties: the neighbour with the lower ID).",
        ids.filter(x => x !== root).map(x => `${nameOf(x)} → ${nameOf(parent[x])} (cost ${cost[x]})`).join(", ")],
      nodes: Object.fromEntries(ids.map(x => [x, {state: x === root ? "current" : "visited", badge: `cost ${cost[x]}`}])),
      routes: treeRoutes(), lines: [4],
    });
    // Designated port per link: the end with the lower (root cost, ID); the other end blocks unless it is its root port
    const blocked = [];
    for (const [a, b] of spec.edges) {
      if (parent[a] === b || parent[b] === a) continue;
      const des = cost[a] < cost[b] || (cost[a] === cost[b] && bid[a] < bid[b]) ? a : b;
      blocked.push({a, b, blocker: des === a ? b : a, des});
    }
    const edgesState = Object.fromEntries(blocked.map(({a, b}) => [`${a}>${b}`, {state: "blocked"}]));
    steps.push({
      heading: "Designated and blocked ports",
      panel: ["On every link, the bridge closer to the root (then the lower ID) owns the <b>designated port</b> and forwards.",
        blocked.length ? blocked.map(x => `Link ${nameOf(x.a)}–${nameOf(x.b)}: ${nameOf(x.blocker)} <b class="sv-bad">blocks</b> its port (designated: ${nameOf(x.des)}).`).join("<br>") : "No link needs blocking."],
      nodes: Object.fromEntries(ids.map(x => [x, {state: x === root ? "current" : "visited", badge: `cost ${cost[x]}`}])),
      routes: treeRoutes(), edges: edgesState, lines: [5, 6],
    });
    steps.push({
      heading: "The spanning tree",
      panel: [`${ids.length - 1} links forward, ${blocked.length} blocked: every bridge reaches every other along exactly one path, with no loops.`,
        "If a forwarding link fails, the bridges run the election again and a blocked port can take over."],
      nodes: Object.fromEntries(ids.map(x => [x, {state: x === root ? "current" : "visited"}])),
      routes: treeRoutes(), edges: edgesState, lines: [],
    });
    return {
      title: spec.title || "Spanning Tree Protocol",
      header: spec.header || ["lowest bridge ID = root", "cheapest path to the root = root port"],
      graph: {nodes: spec.nodes, edges: spec.edges, directed: false},
      steps,
      codeTitle: "Spanning Tree Protocol",
      code: ["every bridge starts as its own root", "exchange BPDUs: adopt the lowest root ID heard",
        "until all bridges agree on the root", "each non-root bridge: root port = cheapest path to the root",
        "each link: designated port = end closest to the root", "every other port blocks"],
    };
  };

  // ---- Max flow (Edmonds–Karp) -------------------------------------------------------------------
  G.maxflow = function (spec) {
    const ids = Object.keys(spec.nodes), label = labelOf(spec);
    const s = spec.source, t = spec.sink;
    const cap = {}, flow = {};
    for (const [u, v, c] of spec.edges) { cap[`${u}>${v}`] = c; flow[`${u}>${v}`] = 0; }
    const residual = (u, v) => (cap[`${u}>${v}`] || 0) - (flow[`${u}>${v}`] || 0) + (flow[`${v}>${u}`] || 0);
    const nbrs = u => ids.filter(v => v !== u && (cap[`${u}>${v}`] !== undefined || cap[`${v}>${u}`] !== undefined));
    const labels = (active = []) => Object.fromEntries(spec.edges.map(([u, v, c]) => {
      const k = `${u}>${v}`;
      const state = active.includes(k) ? "active" : flow[k] === c ? "full" : undefined;
      return [k, {label: `${flow[k]}/${c}`, state}];
    }));
    const bfs = () => {
      const parent = {[s]: null}, q = [s];
      while (q.length) {
        const u = q.shift();
        for (const v of nbrs(u)) if (!(v in parent) && residual(u, v) > 0) { parent[v] = u; q.push(v); }
      }
      return parent;
    };
    let total = 0;
    const steps = [{
      heading: "A network with capacities",
      panel: [`Send as much as possible from <b>${label(s)}</b> to <b>${label(t)}</b>. Labels are flow/capacity.`,
        "Edmonds–Karp repeats: find the shortest path with room left (BFS on the residual network), push as much as its tightest edge allows."],
      edges: labels(), nodes: {[s]: {state: "current"}, [t]: {state: "target"}}, routes: [], lines: [1],
    }];
    for (let k = 1; k <= 100; k++) {
      const parent = bfs();
      if (!(t in parent)) break;
      const path = [];
      for (let v = t; v !== null; v = parent[v]) path.unshift(v);
      const b = Math.min(...path.slice(1).map((v, i) => residual(path[i], v)));
      const back = [];
      path.slice(1).forEach((v, i) => {
        const u = path[i];
        let left = b;
        const rev = `${v}>${u}`;
        if (flow[rev]) { const take = Math.min(flow[rev], left); flow[rev] -= take; left -= take; if (take) back.push(`${label(v)}→${label(u)}`); }
        if (left) flow[`${u}>${v}`] += left;
      });
      total += b;
      const active = path.slice(1).map((v, i) => cap[`${path[i]}>${v}`] !== undefined ? `${path[i]}>${v}` : `${v}>${path[i]}`);
      steps.push({
        heading: `Augmenting path ${k}`,
        sub: `+${b} → flow ${total}`,
        panel: [`Shortest path with room: $${path.map(label).join(" \\to ")}$`,
          `Its tightest edge has room for <b>${b}</b>, so ${b} more units flow along it.`]
          .concat(back.length ? [`It uses ${back.join(", ")} backwards: that cancels flow sent earlier, rerouting it.`] : []),
        edges: labels(active), routes: [{path, color: "orange"}],
        nodes: {[s]: {state: "current", badge: String(total)}, [t]: {state: "target", badge: String(total)}},
        lines: [2, 3, 4],
      });
    }
    // Min cut: everything still reachable from s in the residual network is on the source side
    const side = bfs();
    const cut = spec.edges.filter(([u, v]) => u in side && !(v in side));
    const cutCap = cut.reduce((a, [, , c]) => a + c, 0);
    const final = labels();
    for (const [u, v] of cut) final[`${u}>${v}`].state = "cut";
    steps.push({
      heading: `Maximum flow = ${total}`,
      panel: [`No path with room is left. The nodes still reachable from ${label(s)} (green) form the source side of a <b>minimum cut</b>.`,
        `The cut edges (red dashed) ${cut.map(([u, v, c]) => `${label(u)}→${label(v)} (${c})`).join(", ")} add up to <b>${cutCap}</b> = the maximum flow: max-flow = min-cut.`],
      edges: final, routes: [],
      nodes: Object.fromEntries(ids.map(x => [x, {state: x in side ? "visited" : "target"}])),
      lines: [5, 6],
    });
    return {
      title: spec.title || "Maximum flow (Edmonds–Karp)",
      header: spec.header || ["labels: flow / capacity", "max flow = min cut"],
      graph: {nodes: spec.nodes, edges: spec.edges.map(([u, v, c]) => [u, v, c]), directed: true},
      steps,
      codeTitle: "Edmonds–Karp",
      code: ["flow = 0 on every edge", "while BFS finds a path s → t with room left (residual > 0):",
        "    b = smallest room on the path", "    push b along it (cancel reverse flow first)",
        "nodes reachable from s = source side of the cut", "max flow = capacity of the cut edges"],
    };
  };

  // ---- Network on chip ---------------------------------------------------------------------------
  G.noc = function (spec) {
    const [W, H] = spec.size || [3, 3];
    const id = (x, y) => `${x},${y}`;
    const nodes = {}, edges = [];
    for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) nodes[id(x, y)] = {x, y: H - 1 - y, label: id(x, y)};
    for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) {
      if (x + 1 < W) edges.push([id(x, y), id(x + 1, y)]);
      if (y + 1 < H) edges.push([id(x, y), id(x, y + 1)]);
    }
    const dirName = {E: "east", W: "west", N: "north", S: "south"};
    const walk = (from, moves) => {
      let [x, y] = from;
      const path = [id(x, y)];
      for (const m of moves) { if (m === "E") x++; if (m === "W") x--; if (m === "N") y++; if (m === "S") y--; path.push(id(x, y)); }
      return path;
    };
    const xy = (a, b) => {
      const dx = b[0] - a[0], dy = b[1] - a[1];
      return walk(a, [...Array(Math.abs(dx)).fill(dx > 0 ? "E" : "W"), ...Array(Math.abs(dy)).fill(dy > 0 ? "N" : "S")]);
    };
    const steps = [];
    const packetTex = (p, i) => `<b style="color:${colorCss(flowColor(i))}">P${i + 1}</b>`;

    if (spec.demo !== "deadlock") {
      // Plain XY routing of the given packets, with link-direction load
      const packets = spec.packets || [[[0, 0], [W - 1, H - 1]]];
      const load = new Map(), routes = [];
      steps.push({heading: `A ${W}×${H} mesh`, panel: ["Each router links to its neighbours; links carry one packet per direction at a time.",
        "XY routing: go along X until the column is right, then along Y. Simple, minimal and deadlock-free."], routes: [], nodes: {}, lines: [1]});
      packets.forEach(([a, b], i) => {
        const path = xy(a, b);
        path.slice(1).forEach((v, k) => { const key = `${path[k]}|${v}`; load.set(key, (load.get(key) || 0) + 1); });
        routes.push({path, color: flowColor(i)});
        const halos = [...load.entries()].filter(([, n]) => n > 1).map(([k]) => ({path: k.split("|"), color: "red", style: "halo"}));
        steps.push({heading: `Packet ${i + 1}: (${a}) → (${b})`, panel: [`${packetTex(null, i)} goes ${b[0] - a[0] ? "along X first" : "straight along Y"}: ${path.length - 1} hops.`,
          halos.length ? `<span class="sv-bad">${halos.length} link direction(s) are shared and must take turns.</span>` : "No link is shared."],
          routes: halos.concat(routes.slice()), nodes: {[id(...a)]: {state: "current"}, [id(...b)]: {state: "target"}}, lines: [2, 3]});
      });
    } else {
      if (W < 2 || H < 2) throw new Error("noc: the deadlock demo needs at least a 2×2 mesh");
      // Four packets around one square, each turning the same way: a cycle of waiting
      const arbitrary = [
        {from: [0, 0], to: [1, 1], moves: ["E", "N"]},
        {from: [1, 0], to: [0, 1], moves: ["N", "W"]},
        {from: [1, 1], to: [0, 0], moves: ["W", "S"]},
        {from: [0, 1], to: [1, 0], moves: ["S", "E"]},
      ];
      steps.push({
        heading: "Wormhole routing and turns",
        panel: ["A packet keeps the link it is using until it gets the next one (wormhole flow control).",
          "If routing allows every turn, packets can end up waiting for each other in a circle: a deadlock."],
        routes: [], nodes: {}, lines: [1],
      });
      const held = [], waiting = [];
      arbitrary.forEach((p, i) => {
        const path = walk(p.from, p.moves);
        held.push({path: path.slice(0, 2), color: flowColor(i)});
        waiting.push({path: path.slice(1, 3), color: flowColor(i), style: "dashed"});
        steps.push({
          heading: `Packet ${i + 1} sets off`,
          sub: `(${p.from}) → (${p.to})`,
          panel: [`${packetTex(null, i)} takes the ${dirName[p.moves[0]]} link and will then turn ${dirName[p.moves[1]]}.`],
          routes: held.slice(), nodes: {[id(...p.from)]: {state: "current"}, [id(...p.to)]: {state: "target"}}, lines: [4],
        });
      });
      steps.push({
        heading: "Deadlock",
        panel: [
          "Every packet holds one link of the square and waits (dashed) for the link held by the next packet: P1 waits for P2, P2 for P3, P3 for P4, P4 for P1.",
          "<b class=\"sv-bad\">Nobody can move, ever.</b> The cycle of waiting follows the four turns east→north, north→west, west→south, south→east.",
        ],
        routes: arbitrary.map((p, i) => ({path: walk(p.from, p.moves).slice(0, 2), color: "red", style: "halo"})).concat(held, waiting),
        nodes: {}, lines: [5],
      });
      // XY: X first, so a packet never turns from Y back to X and the cycle cannot close
      const xyRoutes = arbitrary.map((p, i) => ({path: xy(p.from, p.to), color: flowColor(i)}));
      steps.push({
        heading: "The same packets with XY routing",
        panel: [
          "XY routing finishes the X direction before Y, so the turns north→west, north→east, south→west and south→east never happen.",
          "Without those turns no cycle of waiting can close (the <b>turn model</b>): every packet finds its next link free and arrives.",
          xyRoutes.map((r, i) => `${packetTex(null, i)}: ${r.path.length - 1} hops`).join(", "),
        ],
        routes: xyRoutes, nodes: {}, lines: [2, 3, 6],
      });
    }
    return {
      title: spec.title || (spec.demo === "deadlock" ? "Network on chip: deadlock and XY routing" : `XY routing on a ${W}×${H} mesh`),
      header: spec.header || [`${W}×${H} mesh`, "XY: X first, then Y"],
      graph: {nodes, edges, directed: false, width: Math.max(380, W * 110), height: Math.max(300, H * 100), nodeRadius: 15},
      steps,
      codeTitle: "Routing in a mesh",
      code: ["route(packet, from, to):", "    while x != to.x: step east or west", "    while y != to.y: step north or south",
        "(without a rule, a packet may turn whenever it likes)", "wait while the next link is busy, keep the current one",
        "XY never turns from Y back to X: no cycle, no deadlock"],
    };
  };

  // ---- Topologies ----------------------------------------------------------------------------
  // Each topology gives a graph, the candidate paths of a flow, and routing policies to compare.
  function seeded(seed) {
    let x = seed || 1;
    return () => (x = (x * 1103515245 + 12345) % 2147483648) / 2147483648;
  }

  function compareRouting({title, header, graph, flows, policies, explain, nameOf, code}) {
    const steps = [{heading: title, panel: explain, routes: [], nodes: {}, lines: []}];
    const results = [];
    for (const pol of policies) {
      const load = new Map(), chosen = [];
      const picks = pol.assign ? pol.assign(flows) : null;
      flows.forEach(([s, d], f) => {
        const {path, why} = picks ? picks[f] : pol.choose(s, d, load, f);
        path.slice(1).forEach((v, i) => { const k = `${path[i]}|${v}`; load.set(k, (load.get(k) || 0) + 1); });
        chosen.push(path);
        if (!pol.perFlow) return;
        const halos = [...load.entries()].filter(([, n]) => n > 1).map(([k]) => ({path: k.split("|"), color: "red", style: "halo"}));
        steps.push({heading: `${pol.name}: flow ${f + 1}`, sub: `${nameOf(s)} → ${nameOf(d)}`, panel: [why],
          routes: halos.concat(chosen.map((p, i) => ({path: p, color: flowColor(i)}))),
          nodes: {[s]: {state: "current"}, [d]: {state: "target"}}, lines: pol.lines || []});
      });
      const over = [...load.entries()].filter(([, n]) => n > 1);
      const maxLoad = Math.max(0, ...load.values());
      const hops = chosen.reduce((a, p) => a + p.length - 1, 0);
      results.push({name: pol.name, over: over.length, maxLoad, hops});
      steps.push({
        heading: `${pol.name}: result`,
        panel: [over.length ? `<b class="sv-bad">Busiest link: ${maxLoad} flows</b> (each gets 1/${maxLoad} of its bandwidth); ${over.length} link direction${over.length > 1 ? "s are" : " is"} shared.`
          : `<b class="sv-good">No link direction is shared ✓</b> Every flow gets full bandwidth.`, `${hops} hops in total.`, pol.summary || ""]
          .concat(results.length > 1 ? [results.map(r => `${r.name}: busiest link ${r.maxLoad}, ${r.over} shared, ${r.hops} hops`).join("<br>")] : []).filter(Boolean),
        routes: over.map(([k]) => ({path: k.split("|"), color: "red", style: "halo"})).concat(chosen.map((p, i) => ({path: p, color: flowColor(i)}))),
        nodes: {}, lines: pol.lines || [],
      });
    }
    return {title, header, graph, steps, codeTitle: "Routing", code: code || []};
  }

  G.topology = function (spec) {
    const type = spec.type || "hypercube";
    const rand = seeded(spec.seed || 3);
    if (type === "hypercube") {
      const n = spec.n || 3;
      if (n < 1 || n > 4) throw new Error("topology hypercube: n must be 1–4");
      const N = 1 << n, bin = v => v.toString(2).padStart(n, "0");
      const nodes = {}, edges = [];
      for (let v = 0; v < N; v++) {
        const b = i => (v >> i) & 1;
        nodes[bin(v)] = {x: 2 * b(0) + 0.9 * (b(2) || 0) + 4.2 * (b(3) || 0), y: 2 * b(1) + 0.9 * (b(2) || 0) + 0.3 * (b(3) || 0)};
        for (let i = 0; i < n; i++) if (!(v >> i & 1)) edges.push([bin(v), bin(v | (1 << i))]);
      }
      const ecube = (s, d, order) => {
        let v = parseInt(s, 2);
        const path = [s];
        for (const i of order) if (((v ^ parseInt(d, 2)) >> i) & 1) { v ^= 1 << i; path.push(bin(v)); }
        return path;
      };
      const lowFirst = Array.from({length: n}, (_, i) => i);
      // Routing policies; "routing": ["ecube", "adaptive", "valiant"] chooses which to compare
      const minimalPaths = (s, d) => {
        const diff = lowFirst.filter(i => ((parseInt(s, 2) ^ parseInt(d, 2)) >> i) & 1);
        const perms = arr => arr.length <= 1 ? [arr] : arr.flatMap((x, i) => perms([...arr.slice(0, i), ...arr.slice(i + 1)]).map(p => [x, ...p]));
        return perms(diff).map(order => ecube(s, d, order));
      };
      const hypercubePolicies = {
        ecube: {name: "E-cube (lowest bit first)", perFlow: true, lines: [1, 2],
          choose: (s, d) => ({path: ecube(s, d, lowFirst), why: `Flip the differing bits from the lowest up: ${ecube(s, d, lowFirst).join(" → ")}.`}),
          summary: "Dimension-order routing is deterministic and deadlock-free, but it ignores the other shortest paths."},
        adaptive: {name: "Adaptive (least loaded shortest path)", perFlow: true, lines: [3],
          choose: (s, d, load) => {
            const cands = minimalPaths(s, d);
            const score = p => { const ls = p.slice(1).map((v, i) => load.get(`${p[i]}|${v}`) || 0); return [Math.max(0, ...ls), ls.reduce((a, b) => a + b, 0)]; };
            let best = cands[0];
            for (const p of cands) { const a = score(p), b = score(best); if (a[0] < b[0] || (a[0] === b[0] && a[1] < b[1])) best = p; }
            return {path: best, why: `${cands.length} shortest paths (one per order of flipping the bits); take the least loaded: ${best.join(" → ")}.`};
          },
          summary: "A hypercube has many shortest paths; choosing among them by load keeps the route short and avoids most collisions."},
        valiant: {name: "Valiant (random midpoint)", perFlow: true, lines: [4],
          choose: (s, d) => {
            const mid = bin(Math.floor(rand() * N));
            const path = ecube(s, mid, lowFirst).concat(ecube(mid, d, lowFirst).slice(1));
            return {path, why: `Go to a random node first (${mid}), then to the destination: ${path.join(" → ")}.`};
          },
          summary: "Random midpoints protect against worst-case traffic in large networks, at the price of about twice the hops; on a small cube the price usually outweighs the gain."},
      };

      // Default traffic: bit reversal, a classic hard pattern for dimension-order routing
      const rev = v => parseInt(bin(v).split("").reverse().join(""), 2);
      const flows = spec.flows || Array.from({length: N}, (_, v) => [bin(v), bin(rev(v))]).filter(([a, b]) => a !== b);
      return compareRouting({
        title: spec.title || `${n}-dimensional hypercube`,
        header: spec.header || [`${N} nodes, each linked to the ${n} nodes that differ in one bit`],
        graph: {nodes, edges, directed: false, width: n === 4 ? 760 : 520, height: 380, nodeRadius: n === 4 ? 13 : 16},
        flows, nameOf: x => x,
        explain: [`Node labels are ${n}-bit addresses; a link joins nodes that differ in exactly one bit, so a route flips the differing bits one at a time.`,
          `Traffic: ${flows.length} flows, each node sends to its bit-reversed address (${flows.slice(0, 3).map(([a, b]) => `${a}→${b}`).join(", ")}, …).`],
        policies: (spec.routing || ["ecube", "adaptive"]).map(r => hypercubePolicies[r]).filter(Boolean),
        code: ["e-cube: for each bit i from lowest to highest:", "    if source and destination differ in bit i: cross dimension i",
          "adaptive: among all orders of the differing bits, take the least loaded path",
          "Valiant: route s → random node m → d (both with e-cube)"],
      });
    }
    if (type === "butterfly" || type === "benes") {
      const n = spec.n || 3;
      if (n < 1 || n > 4) throw new Error(`topology ${type}: n must be 1–4`);
      const N = 1 << n;
      const bits = type === "butterfly" ? Array.from({length: n}, (_, l) => n - 1 - l)
        : [...Array.from({length: n}, (_, l) => n - 1 - l), ...Array.from({length: n - 1}, (_, l) => l + 1)];
      const L = bits.length;
      const nid = (l, r) => `${l}.${r}`;
      const nodes = {}, edges = [];
      for (let l = 0; l <= L; l++) for (let r = 0; r < N; r++) nodes[nid(l, r)] = {x: l, y: r, label: l === 0 ? `in${r}` : l === L ? `out${r}` : " "};
      for (let l = 0; l < L; l++) for (let r = 0; r < N; r++) {
        edges.push([nid(l, r), nid(l + 1, r)]);
        const c = r ^ (1 << bits[l]);
        if (c > r) { edges.push([nid(l, r), nid(l + 1, c)]); edges.push([nid(l, c), nid(l + 1, r)]); }
      }
      // All paths: at each level keep or flip that level's bit; the result must end at d
      const allPaths = (s, d) => {
        const out = [];
        (function go(l, r, path) {
          if (l === L) { if (r === d) out.push(path); return; }
          for (const flip of [0, 1]) {
            const nr = flip ? r ^ (1 << bits[l]) : r;
            // a bit's last level must set it to the destination's value
            const lastUse = bits.lastIndexOf(bits[l]) === l;
            if (lastUse && ((nr >> bits[l]) & 1) !== ((d >> bits[l]) & 1)) continue;
            go(l + 1, nr, path.concat(nid(l + 1, nr)));
          }
        })(0, s, [nid(0, s)]);
        return out;
      };
      const rev = v => parseInt(v.toString(2).padStart(n, "0").split("").reverse().join(""), 2);
      const perm = spec.permutation || Array.from({length: N}, (_, v) => rev(v));
      const flows = perm.map((d, s) => [nid(0, s), nid(L, d)]);
      const toRow = x => Number(x.split(".")[1]);
      const policies = [];
      if (type === "butterfly") {
        policies.push({name: "Destination-tag routing", perFlow: true, lines: [1, 2],
          choose: (s, d) => { const p = allPaths(toRow(s), toRow(d))[0]; return {path: p, why: `The only path from in${toRow(s)} to out${toRow(d)}: at each stage the switch sets one address bit.`}; },
          summary: "A butterfly has exactly one path per input–output pair, so some permutations collide and nothing can avoid it: the network is blocking."});
      } else {
        policies.push({name: "Greedy (first free choice)", perFlow: true, lines: [1, 2],
          choose: (s, d) => { const p = allPaths(toRow(s), toRow(d))[0]; return {path: p, why: `Always take the first option: ${allPaths(toRow(s), toRow(d)).length} paths exist for this pair.`}; },
          summary: "Ignoring the choices, a Beneš network behaves like two butterflies and still collides."});
        policies.push({name: "Rearranged (conflict-free)", perFlow: true, lines: [3, 4],
          assign: fl => {
            const options = fl.map(([s, d]) => allPaths(toRow(s), toRow(d)));
            const used = new Set(), pick = Array(fl.length);
            let budget = 200000;
            const linkSet = p => p.slice(1).map((v, i) => `${p[i]}|${v}`);
            (function place(f) {
              if (f === fl.length) return true;
              for (const p of options[f]) {
                if (--budget < 0) return false;
                const ls = linkSet(p);
                if (ls.some(l => used.has(l))) continue;
                ls.forEach(l => used.add(l)); pick[f] = p;
                if (place(f + 1)) return true;
                ls.forEach(l => used.delete(l));
              }
              return false;
            })(0);
            return fl.map((x, f) => ({path: pick[f] || options[f][0],
              why: pick[f] ? `Chosen so that no other flow uses the same link (searched among ${options[f].length} paths).` : "No conflict-free choice found within the search budget."}));
          },
          summary: "Beneš networks are rearrangeable: for any permutation the choices can be set so that no two flows share a link."});
      }
      return compareRouting({
        title: spec.title || (type === "butterfly" ? `${N}-input butterfly` : `${N}-input Beneš network`),
        header: spec.header || [`${L} stages`, type === "butterfly" ? "one path per pair" : `${1 << (n - 1)} paths per pair`],
        graph: {nodes, edges, directed: true, width: Math.max(480, (L + 1) * 90), height: Math.max(320, N * 42), nodeRadius: 9},
        flows, nameOf: x => (x.startsWith("0.") ? `in${toRow(x)}` : `out${toRow(x)}`),
        explain: [`Inputs on the left, outputs on the right. Each stage either keeps a wire's row or swaps it with the row that differs in one bit.`,
          `Traffic: a permutation (${perm.map((d, s) => `${s}→${d}`).join(", ")}); every input sends to a different output.`],
        policies,
        code: ["at each stage, a 2×2 switch sends the flow straight or crossed", "butterfly: the crossing is fixed by one bit of the destination",
          "Beneš: the first n-1 stages are free choices", "choose them so no two flows share a link (always possible)"],
      });
    }
    if (type === "dragonfly") {
      const g = spec.groups || 5, a = spec.routers || 2;
      const nodes = {}, edges = [];
      const rid = (grp, r) => `G${grp}.${r}`;
      for (let q = 0; q < g; q++) {
        const ang = (2 * Math.PI * q) / g - Math.PI / 2;
        for (let r = 0; r < a; r++) {
          const off = (r - (a - 1) / 2) * 0.55;
          nodes[rid(q, r)] = {x: 3 * Math.cos(ang) - off * Math.sin(ang), y: 3 * Math.sin(ang) + off * Math.cos(ang), label: `${q}.${r}`};
        }
        for (let r = 0; r < a; r++) for (let s = r + 1; s < a; s++) edges.push([rid(q, r), rid(q, s)]);
      }
      // One global link per pair of groups, spread over the routers of each group
      const globalOf = {};
      let count = Array(g).fill(0);
      for (let p = 0; p < g; p++) for (let q = p + 1; q < g; q++) {
        const rp = count[p]++ % a, rq = count[q]++ % a;
        edges.push([rid(p, rp), rid(q, rq)]);
        globalOf[`${p}-${q}`] = [rid(p, rp), rid(q, rq)];
        globalOf[`${q}-${p}`] = [rid(q, rq), rid(p, rp)];
      }
      const grp = x => Number(x.slice(1).split(".")[0]);
      const local = (x, y) => (x === y ? [x] : [x, y]);
      const minimal = (s, d) => {
        if (grp(s) === grp(d)) return local(s, d);
        const [out, inn] = globalOf[`${grp(s)}-${grp(d)}`];
        return local(s, out).concat(local(inn, d));
      };
      // Adversarial traffic: every router of group 0 sends to group 1
      const flows = spec.flows || Array.from({length: a}, (_, r) => [rid(0, r), rid(1, r)]);
      return compareRouting({
        title: spec.title || `Dragonfly: ${g} groups of ${a} routers`,
        header: spec.header || ["local links inside a group, one global link per pair of groups"],
        graph: {nodes, edges, directed: false, width: 560, height: 480, nodeRadius: 14},
        flows, nameOf: x => x.slice(1),
        explain: ["Routers inside a group are fully connected (short local links); groups are joined by long global links, one per pair.",
          `Traffic: ${flows.map(([s, d]) => `${s.slice(1)}→${d.slice(1)}`).join(", ")}: every router of group 0 sends to group 1 (adversarial traffic for minimal routing).`],
        policies: [
          {name: "Minimal routing", perFlow: true, lines: [1],
            choose: (s, d) => { const p = minimal(s, d); return {path: p, why: `Local hop to the router with the global link to group ${grp(d)}, across, then local: ${p.map(x => x.slice(1)).join(" → ")}.`}; },
            summary: "With adversarial traffic, all flows between two groups squeeze through their single global link."},
          {name: "Valiant routing", perFlow: true, lines: [2, 3],
            choose: (s, d) => {
              if (grp(s) === grp(d)) return {path: local(s, d), why: "Same group: one local hop."};
              let mid;
              do { mid = Math.floor(rand() * g); } while (mid === grp(s) || mid === grp(d));
              const [o1, i1] = globalOf[`${grp(s)}-${mid}`], [o2, i2] = globalOf[`${mid}-${grp(d)}`];
              const p = local(s, o1).concat(local(i1, o2)).concat(local(i2, d));
              return {path: p, why: `Through a random intermediate group ${mid}: ${p.map(x => x.slice(1)).join(" → ")}.`};
            },
            summary: "Valiant routing sends each flow through a random group first: twice the global hops, but the load is spread over many global links."},
        ],
        code: ["minimal: local → global link to the destination group → local", "Valiant: pick a random intermediate group",
          "    route minimally to it, then minimally to the destination"],
      });
    }
    throw new Error(`topology: unknown type "${type}" (hypercube, butterfly, benes, dragonfly)`);
  };
})();
