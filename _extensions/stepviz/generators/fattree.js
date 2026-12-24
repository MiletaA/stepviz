/*
 * Fat-tree routing for stepviz: a k-ary fat tree (Al-Fares et al.) with core, aggregation and edge
 * switches and k^3/4 hosts. Flows are routed over the equal-cost shortest paths, with ECMP (a hash
 * of the flow picks the path) and/or load-aware routing (the least loaded path), and links that
 * carry more than one flow are marked.
 *
 *   {generator: "fattree", k: 4, routing: "both" | "ecmp" | "balanced",
 *    flows: [["H0", "H12"], ...]  or  {"random": 8, "seed": 3}}
 *
 * Hosts are H0..H(k^3/4 - 1), numbered pod by pod and edge switch by edge switch.
 */
(function () {
  "use strict";

  const COLORS = ["blue", "green", "purple", "orange", "teal", "pink", "yellow", "red"];

  window.StepViz.generators.fattree = function (spec) {
    const k = spec.k || 4;
    if (k % 2 || k < 2 || k > 8) throw new Error("fattree: k must be an even number from 2 to 8");
    const h = k / 2;
    const nodes = {}, edges = [];
    const role = {};
    const hostsCount = k * h * h;
    const width = Math.max(480, hostsCount * 34), height = 360;

    // Layout: core on top, then aggregation, edge, hosts; x in host units
    for (let c = 0; c < h * h; c++) {
      nodes[`C${c}`] = {x: (c + 0.5) * hostsCount / (h * h) - 0.5, y: 0, label: `C${c}`};
      role[`C${c}`] = "core";
    }
    const agg = (p, i) => `A${p * h + i}`, edge = (p, e) => `E${p * h + e}`, host = (p, e, j) => `H${p * h * h + e * h + j}`;
    for (let p = 0; p < k; p++) {
      for (let i = 0; i < h; i++) {
        const x = p * h * h + (i + 0.5) * h - 0.5;
        nodes[agg(p, i)] = {x, y: 1}; role[agg(p, i)] = "agg";
        nodes[edge(p, i)] = {x, y: 2}; role[edge(p, i)] = "edge";
        for (let j = 0; j < h; j++) {
          nodes[host(p, i, j)] = {x: p * h * h + i * h + j, y: 3}; role[host(p, i, j)] = "host";
          edges.push([edge(p, i), host(p, i, j)]);
        }
      }
      for (let e = 0; e < h; e++) for (let i = 0; i < h; i++) edges.push([agg(p, i), edge(p, e)]);
      for (let i = 0; i < h; i++) for (let c = 0; c < h; c++) edges.push([`C${i * h + c}`, agg(p, i)]);
    }
    const where = id => {
      const n = Number(id.slice(1));
      return {pod: Math.floor(n / (h * h)), edge: Math.floor((n % (h * h)) / h)};
    };

    // All equal-cost shortest paths between two hosts
    function paths(src, dst) {
      const s = where(src), d = where(dst);
      const es = edge(s.pod, s.edge), ed = edge(d.pod, d.edge);
      if (src === dst) return [[src]];
      if (s.pod === d.pod && s.edge === d.edge) return [[src, es, dst]];
      if (s.pod === d.pod) return Array.from({length: h}, (_, i) => [src, es, agg(s.pod, i), ed, dst]);
      const out = [];
      for (let i = 0; i < h; i++) for (let c = 0; c < h; c++) out.push([src, es, agg(s.pod, i), `C${i * h + c}`, agg(d.pod, i), ed, dst]);
      return out;
    }

    // Flows: given, or a random permutation from a seeded generator: every host sends at most once
    // and receives at most once, always to another pod (so a perfect routing exists in principle)
    let flows = spec.flows;
    if (!Array.isArray(flows)) {
      const count = Math.min((flows && flows.random) || 8, hostsCount);
      let seed = (flows && flows.seed) || 1;
      const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
      const shuffle = arr => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };
      for (let attempt = 0; attempt < 200; attempt++) {
        const dst = shuffle(Array.from({length: hostsCount}, (_, i) => i));
        if (k > 2 && dst.some((d, s) => where(`H${d}`).pod === where(`H${s}`).pod)) continue;
        flows = shuffle(Array.from({length: hostsCount}, (_, i) => i)).slice(0, count).map(s => [`H${s}`, `H${dst[s]}`]);
        break;
      }
      if (!Array.isArray(flows)) throw new Error("fattree: could not draw a permutation; give \"flows\" explicitly");
    }
    for (const [s, d] of flows) for (const x of [s, d]) if (!nodes[x] || role[x] !== "host") throw new Error(`fattree: ${x} is not a host (H0..H${hostsCount - 1})`);

    // Links are full duplex: each direction is its own lane, so up- and down-going flows don't collide
    const linkKey = (u, v) => `${u}|${v}`;
    const linksOf = p => p.slice(1).map((v, i) => linkKey(p[i], v));
    // A small deterministic hash, as a switch would compute from the flow's addresses
    const hash = (s, d) => {
      let x = 2166136261;
      for (const ch of `${s}>${d}`) x = Math.imul(x ^ ch.charCodeAt(0), 16777619) >>> 0;
      return x;
    };

    const modes = spec.routing === "ecmp" ? ["ecmp"] : spec.routing === "balanced" ? ["balanced"]
      : spec.routing === "valiant" ? ["valiant"] : spec.routing === "all" ? ["ecmp", "valiant", "balanced"] : ["ecmp", "balanced"];
    let vseed = spec.seed || 5;
    const vrand = () => (vseed = (vseed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const modeName = m => ({ecmp: "ECMP", balanced: "Load-aware", valiant: "Valiant"})[m];
    const flowColor = i => COLORS[i % COLORS.length];
    const flowTex = ([s, d], i) => `<b style="color:var(--sv-c-${flowColor(i)})">${s} → ${d}</b>`;
    const steps = [];
    steps.push({
      heading: `A ${k}-ary fat tree`,
      panel: [
        `${h * h} core switches, ${k * h} aggregation and ${k * h} edge switches in ${k} pods, and ${hostsCount} hosts. ` +
          "Every switch has the same number of ports, yet the links toward the core give the same total bandwidth at every level. Links are full duplex: each direction carries one flow at full speed.",
        `Two hosts in different pods are connected by <b>${h * h}</b> equal-cost paths (one per core switch); in the same pod by ${h}.`,
        `${flows.length} flows to route (each host sends at most once and receives at most once): ` + flows.map(flowTex).join(", ") + ".",
      ],
      routes: [],
      nodes: {},
      lines: [],
    });

    const results = {};
    for (const mode of modes) {
      const load = new Map();
      const chosen = [];
      flows.forEach(([s, d], f) => {
        const cands = paths(s, d);
        let pick;
        let why;
        if (mode === "valiant") {
          pick = Math.floor(vrand() * cands.length);
          why = `Valiant: a random intermediate switch, here path ${pick + 1} of ${cands.length}; random choices spread any traffic pattern on average.`;
        } else if (mode === "ecmp") {
          pick = hash(s, d) % cands.length;
          why = `ECMP: $hash(${s}, ${d}) \\bmod ${cands.length} = ${pick}$, so path ${pick + 1} of ${cands.length}, whatever the other flows do.`;
        } else {
          const score = p => { const ls = linksOf(p).map(l => load.get(l) || 0); return [Math.max(0, ...ls), ls.reduce((a, b) => a + b, 0)]; };
          pick = 0;
          cands.forEach((p, i) => { const a = score(p), b = score(cands[pick]); if (a[0] < b[0] || (a[0] === b[0] && a[1] < b[1])) pick = i; });
          const sc = cands.map(score);
          why = `Load-aware: the busiest link on each path carries ${sc.map(x => x[0]).join(", ")} flow(s) so far; pick the least loaded (path ${pick + 1}).`;
        }
        const path = cands[pick];
        for (const l of linksOf(path)) load.set(l, (load.get(l) || 0) + 1);
        chosen.push(path);
        const shared = linksOf(path).filter(l => load.get(l) > 1).length;
        const routes = linksOf(path).filter(l => load.get(l) > 1).map(l => ({path: l.split("|"), color: "red", style: "halo"}))
          .concat(chosen.slice(0, -1).map((p, i) => ({path: p, color: flowColor(i)})));
        if (cands.length > 1) cands.forEach((p, i) => { if (i !== pick) routes.push({path: p, color: flowColor(f), style: "dashed"}); });
        routes.push({path, color: flowColor(f)});
        steps.push({
          heading: `${modeName(mode)}: flow ${f + 1}`,
          sub: `${s} → ${d}`,
          panel: [
            `Flow ${flowTex([s, d], f)} has ${cands.length} shortest path${cands.length > 1 ? "s" : ""} (dashed).`,
            why,
            shared ? `<span class="sv-bad">It now shares ${shared} link${shared > 1 ? "s" : ""} with earlier flows.</span>` : "No link is shared so far.",
          ],
          routes,
          nodes: switchLoads(chosen, s, d),
          lines: mode === "balanced" ? [1, 2, 5, 6] : mode === "valiant" ? [1, 2, 7] : [1, 2, 3, 4],
        });
      });
      const over = [...load.entries()].filter(([, n]) => n > 1);
      const maxLoad = Math.max(0, ...load.values());
      results[mode] = {over: over.length, maxLoad};
      // Congested link directions glow red behind the flows
      const routes = over.map(([l]) => ({path: l.split("|"), color: "red", style: "halo"}))
        .concat(chosen.map((p, i) => ({path: p, color: flowColor(i)})));
      steps.push({
        heading: `${modeName(mode)} routing: result`,
        panel: [
          over.length
            ? `<b class="sv-bad">${over.length} link direction${over.length > 1 ? "s carry" : " carries"} more than one flow</b> (red glow); ` +
              `the busiest carries ${maxLoad}, so those flows get 1/${maxLoad} of the bandwidth.`
            : `<b class="sv-good">Every link direction carries at most one flow ✓</b> All flows run at full speed.`,
          mode === "valiant"
            ? "Valiant routing picks the intermediate switch at random: good on average for any traffic, but it does not react to the actual load."
            : mode === "ecmp"
            ? "ECMP spreads flows by hashing, without looking at load, so collisions happen by chance even when free paths exist."
            : "Choosing the least loaded path uses the fat tree's path diversity; it needs knowledge of the current load (a controller or adaptive switches).",
        ].concat(Object.keys(results).length > 1 ? [
          Object.entries(results).map(([m, r]) => `${modeName(m)}: ${r.over} shared link directions, busiest ${r.maxLoad}`).join("<br>"),
        ] : []),
        routes,
        nodes: switchLoads(chosen),
        lines: [7],
      });
    }

    // Badges: how many flows pass through each switch; the current flow's hosts stand out
    function switchLoads(chosen, s, d) {
      const count = {};
      for (const p of chosen) for (const v of p) if (role[v] !== "host") count[v] = (count[v] || 0) + 1;
      const states = {};
      for (const [v, c] of Object.entries(count)) states[v] = {state: "active", badge: String(c)};
      if (s) states[s] = {state: "current"};
      if (d) states[d] = {state: "target"};
      return states;
    }

    return {
      title: spec.title || `Routing in a ${k}-ary fat tree`,
      header: spec.header || ["Top to bottom: core, aggregation and edge switches, hosts", `${flows.length} flows`, `${h * h} paths between pods`],
      graph: {nodes, edges, directed: false, width, height, nodeRadius: k <= 4 ? 10 : 7},
      steps,
      playDelay: spec.playDelay || 1300,
      codeTitle: "Equal-cost routing",
      code: [
        "for each flow (s, d):",
        "    P = all shortest paths from s to d",
        "    if ECMP:",
        "        p = P[hash(s, d) mod |P|]",
        "    else (load-aware):",
        "        p = path in P whose busiest link has the fewest flows",
        "count flows per link; more than one = shared bandwidth",
        "Valiant: p = path through a random core switch",
      ],
    };
  };
})();
