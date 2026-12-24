// Known-answer tests for the stepviz generators and the spec features (notes, overrides, code, aside).
// Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import {fileURLToPath} from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const ext = path.join(here, "..", "_extensions", "stepviz");
const examples = path.join(here, "..", "examples");

// Load the browser code into a sandbox with just enough of a DOM to run buildData()
const context = {
  window: {},
  document: {readyState: "complete", querySelectorAll: () => [], addEventListener() {}},
  setTimeout: () => 0,
  console,
};
context.window.window = context.window;
vm.createContext(context);
const load = file => vm.runInContext(fs.readFileSync(path.join(ext, file), "utf8"), context, {filename: file});
load("stepviz.js");
for (const f of fs.readdirSync(path.join(ext, "generators"))) load(`generators/${f}`);
const {generators, buildData} = context.window.StepViz;
const example = name => JSON.parse(fs.readFileSync(path.join(examples, name), "utf8"));
const strip = html => String(html).replace(/<[^>]+>/g, "");
// Values made in the sandbox come from another realm; compare their plain JSON form
const plain = x => JSON.parse(JSON.stringify(x));
const same = (actual, expected, message) => assert.deepEqual(plain(actual), plain(expected), message);

test("PathFinder first order matches the slides and converges at iteration 21", () => {
  const d = generators.pathfinder(example("pathfinder-first-order.json"));
  const costs = it => d.iterations[it - 1].records.map(r => r.evaluated.map(c => c.cost));
  same(costs(1), [[4, 2], [6, 2.2, 8], [2.4, 6]]);
  assert.equal(d.iterations.length, 21);
  same(costs(21), [[4, 2], [6, 6.2, 8], [6.2, 6]]);
  const final = d.iterations[20].records.map(r => r.evaluated[r.best].nodes.join(">"));
  same(final, ["S1>B>D1", "S2>A>D2", "S3>C>D3"]);
});

test("PathFinder second order needs history and converges at iteration 11", () => {
  const d = generators.pathfinder(example("pathfinder-second-order.json"));
  assert.equal(d.iterations.length, 11);
  same(d.iterations[0].records.map(r => r.evaluated.map(c => c.cost)), [[4, 2], [4.4, 2], [2.2]]);
  const final = d.iterations[10].records.map(r => r.evaluated[r.best].nodes.join(">"));
  same(final, ["S1>A>D1", "S2>B>D2", "S3>C>D3"]);
  const without = generators.pathfinder(example("pathfinder-second-order-no-history.json"));
  assert.equal(without.iterations.length, 30);
  assert.ok(without.iterations[29].overused.length > 0, "without history it must not converge");
});

test("Dijkstra, BFS, A* and Bellman-Ford find the known answers", () => {
  const dij = generators.dijkstra(example("dijkstra.json"));
  assert.match(strip(dij.steps.at(-1).panel.join(" ")), /Length: 12/);
  const bfs = generators.bfs(example("bfs.json"));
  assert.match(bfs.steps.at(-1).panel.join(" "), /A \\to B \\to D \\to F \\to G\$ \(4 edges\)/);
  const astar = generators.astar(example("astar.json"));
  assert.match(strip(astar.steps.at(-1).panel[0]), /S \\to B \\to C \\to T\$, length 5\.5/);
  const bf = generators.bellmanford(example("bellman-ford.json"));
  const dist = Object.fromEntries(Object.entries(bf.steps.at(-1).nodes).map(([k, v]) => [k, v.badge]));
  same(dist, {S: "0", A: "2", B: "7", C: "4", D: "-2"});   // CLRS figure 24.4
});

test("sorting generators sort, and bubble/insertion swap once per inversion", () => {
  const apply = d => {
    const a = d.matrices[0].values[0].slice();
    for (const s of d.steps) for (const [k, v] of Object.entries((s.set || {}).A || {})) a[Number(k.split(",")[1])] = v;
    return a;
  };
  let seed = 7;
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (const algorithm of ["bubble", "insertion", "selection", "quick"]) {
    for (let trial = 0; trial < 25; trial++) {
      const values = Array.from({length: 2 + Math.floor(rand() * 9)}, () => Math.floor(rand() * 20));
      const d = generators.sort({generator: "sort", algorithm, values});
      same(apply(d), values.slice().sort((x, y) => x - y), `${algorithm} on ${values}`);
    }
  }
  const fixed = [5, 2, 8, 1, 9, 3, 7];
  for (const algorithm of ["bubble", "insertion"]) {
    const done = strip(generators.sort({generator: "sort", algorithm, values: fixed}).steps.at(-1).panel[0]);
    assert.match(done, /9 swaps/, algorithm);
  }
});

test("binary search, edit distance, matrix multiplication and Floyd-Warshall", () => {
  assert.equal(generators.binarysearch(example("binary-search.json")).steps.at(-1).heading, "Found at index 5");
  assert.equal(generators.binarysearch({values: [1, 3, 5], target: 4}).steps.at(-1).heading, "Not found");
  assert.equal(generators.editdistance(example("edit-distance.json")).steps.at(-1).heading, "Edit distance = 3");
  const mm = generators.matmul(example("matmul.json"));
  const c = [["", ""], ["", ""]];
  for (const s of mm.steps) for (const [k, v] of Object.entries((s.set || {}).C || {})) { const [r, q] = k.split(",").map(Number); c[r][q] = v; }
  same(c, [[58, 64], [139, 154]]);

  // Floyd-Warshall against a brute-force all-pairs search
  const spec = example("floyd-warshall.json");
  const fw = generators.floydwarshall(spec);
  const D = spec.nodes.map(() => spec.nodes.map(() => ""));
  for (const s of fw.steps) for (const [k, v] of Object.entries((s.set || {}).D || {})) { const [r, q] = k.split(",").map(Number); D[r][q] = v; }
  const idx = Object.fromEntries(spec.nodes.map((n, i) => [n, i]));
  const best = spec.nodes.map(() => spec.nodes.map(() => Infinity));
  spec.nodes.forEach((_, i) => { best[i][i] = 0; });
  for (const [u, v, w] of spec.edges) best[idx[u]][idx[v]] = Math.min(best[idx[u]][idx[v]], w);
  for (let k = 0; k < spec.nodes.length; k++) for (let i = 0; i < spec.nodes.length; i++) for (let j = 0; j < spec.nodes.length; j++) {
    best[i][j] = Math.min(best[i][j], best[i][k] + best[k][j]);
  }
  same(D.map(r => r.map(v => v === "∞" ? Infinity : v)), best);
});

test("sequence alignment matches the textbook examples", () => {
  const nw = generators.alignment(example("alignment-global.json"));
  assert.equal(nw.steps.at(-1).heading, "Alignment score 0");
  const sw = generators.alignment(example("alignment-local.json"));
  assert.equal(sw.steps.at(-1).heading, "Best local alignment: score 13");   // Wikipedia's Smith-Waterman example
  assert.match(sw.steps.at(-1).panel[1], /GTT-AC\n[| ]+\nGTTGAC/);
  const rows = generators.alignment({...example("alignment-global.json"), step: "row"});
  assert.equal(rows.steps.length, 1 + 7 + 1);
});

test("fat tree: every flow has (k/2)^2 paths across pods and load-aware routing removes the collisions", () => {
  const d = generators.fattree(example("fattree.json"));
  assert.equal(Object.keys(d.graph.nodes).length, 4 + 8 + 8 + 16);
  assert.equal(d.graph.edges.length, 48);
  const results = d.steps.filter(s => /result/.test(s.heading)).map(s => strip(s.panel[0]));
  assert.match(results[0], /^7 link directions carry more than one flow/);
  assert.match(results[1], /^Every link direction carries at most one flow/);
  for (const s of d.steps) for (const r of s.routes || []) {
    for (let i = 1; i < r.path.length; i++) {
      const [u, v] = [r.path[i - 1], r.path[i]];
      assert.ok(d.graph.edges.some(([a, b]) => (a === u && b === v) || (a === v && b === u)), `${u}-${v} is a link`);
    }
  }
});

test("network protocols: distance vector, link state and spanning tree", () => {
  const dv = generators.distancevector(example("distance-vector.json"));
  assert.equal(dv.steps.at(-1).heading, "Count to infinity");
  const dColumn = s => Object.entries(s.set ? s.set.D : {}).filter(([k]) => k.endsWith(",3")).map(([, v]) => v);
  const lastTable = [...dv.steps].reverse().find(s => s.set);
  assert.ok(dColumn(lastTable).slice(0, 3).every(v => v === "∞"), "A, B and C end with D unreachable");
  const poison = generators.distancevector(example("distance-vector-poison.json"));
  assert.equal(poison.steps.at(-1).heading, "Converged again");
  assert.ok(poison.steps.length < dv.steps.length);
  const ls = generators.linkstate(example("link-state.json"));
  assert.ok(strip(ls.steps.at(-1).panel.join(" ")).includes("$A \\to B \\to C \\to D \\to E$ Length: 7"));
  const stp = generators.stp(example("stp.json"));
  const blocked = Object.keys(stp.steps.at(-1).edges).sort();
  same(blocked, ["S1>S3", "S2>S5", "S4>S5"]);
  assert.match(strip(stp.steps.at(-1).panel[0]), /^4 links forward, 3 blocked/);
});

test("max flow equals the min cut on the CLRS network", () => {
  const mf = generators.maxflow(example("max-flow.json"));
  assert.equal(mf.steps.at(-1).heading, "Maximum flow = 23");
  const cut = Object.entries(mf.steps.at(-1).edges).filter(([, e]) => e.state === "cut").map(([k]) => k).sort();
  same(cut, ["v1>v3", "v4>t", "v4>v3"]);
  // flow conservation at every inner node
  const flows = Object.fromEntries(Object.entries(mf.steps.at(-1).edges).map(([k, e]) => [k, Number(e.label.split("/")[0])]));
  for (const v of ["v1", "v2", "v3", "v4"]) {
    const inflow = Object.entries(flows).filter(([k]) => k.endsWith(">" + v)).reduce((a, [, f]) => a + f, 0);
    const outflow = Object.entries(flows).filter(([k]) => k.startsWith(v + ">")).reduce((a, [, f]) => a + f, 0);
    assert.equal(inflow, outflow, v);
  }
});

test("network on chip: the turn cycle deadlocks, XY routing does not", () => {
  const d = generators.noc(example("noc-deadlock.json"));
  assert.ok(d.steps.some(s => s.heading === "Deadlock"));
  const xy = d.steps.at(-1).routes.map(r => r.path);
  const used = new Set();
  for (const p of xy) for (let i = 1; i < p.length; i++) {
    const k = p[i - 1] + ">" + p[i];
    assert.ok(!used.has(k), "XY routes of the four packets use different link directions");
    used.add(k);
  }
});

test("topologies: butterfly blocks, Beneš rearranges, adaptive and Valiant spread the load", () => {
  const busiest = d => d.steps.filter(s => /result/.test(s.heading)).map(s => {
    const m = strip(s.panel[0]).match(/Busiest link: (\d+)/);
    return m ? Number(m[1]) : 1;
  });
  same(busiest(generators.topology(example("butterfly.json"))), [2]);
  same(busiest(generators.topology(example("benes.json"))), [2, 1]);
  same(busiest(generators.topology(example("hypercube.json"))), [2, 1]);
  same(busiest(generators.topology(example("dragonfly.json"))), [4, 1]);
  const ft = generators.fattree(example("fattree-valiant.json"));
  assert.equal(ft.steps.filter(s => /result/.test(s.heading)).length, 3);
});

test("FPGA router converges to a legal routing", () => {
  const d = generators.fpgaroute(example("fpga-route.json"));
  same(d.iterations.map(it => it.over.length), [8, 3, 0]);
  const used = new Map();
  for (const p of d.iterations.at(-1).routes) for (const w of p) if (w[0] === "X" || w[0] === "Y") used.set(w, (used.get(w) || 0) + 1);
  assert.ok([...used.values()].every(n => n === 1), "every wire carries at most one net");
});

test("VPR timing view groups carry chains and keeps the path delay", () => {
  const byHand = generators.vpr(example("timing-by-hand.json"));
  assert.equal(byHand.timingGroups.length, 7);
  const or1200 = example("vpr-or1200.json");
  const timing = generators.vpr({...or1200, view: "timing"});
  assert.equal(timing.timingGroups.length, 15);
  const total = timing.timingGroups.reduce((a, g) => a + g.delay, 0);
  assert.ok(Math.abs(total - 17.624) < 0.002, `total ${total}`);
  assert.equal(generators.vpr({...or1200, view: "timing", analysis: "hold"}).timingGroups.length, 1);
  const routing = generators.vpr(or1200);
  assert.equal(routing.steps.length, or1200.vpr.snapshots.length + 1);
});

test("notes, overrides, custom code and the side panel are applied by buildData", () => {
  const spec = {
    ...example("pathfinder-first-order.json"),
    title: "My title",
    header: ["only this"],
    notes: {"2": "my note"},
    overrides: {"2": {heading: "New heading", panel: ["Replaced text"]}, last: {sub: "the end"}},
    code: "line one\nline two",
    lineMap: {"2": [1], "8": [2]},
  };
  const d = buildData(spec);
  assert.equal(d.title, "My title");
  same(d.header, ["only this"]);
  assert.equal(d.steps[1].heading, "New heading");
  same(d.steps[1]._panelBase, ["Replaced text"]);
  assert.match(d.steps[1].panel.at(-1), /my note/);
  assert.equal(d.steps.at(-1).sub, "the end");
  same(d.code, ["line one", "line two"]);
  same(d.steps[2].lines, [1, 2]);
  const aside = buildData({...example("bfs-handwritten.json"), aside: {title: "T", content: "all", steps: {"2": "two"}}});
  same(aside.aside, {title: "T", content: "all", steps: {"2": "two"}});
});

test("every example passes the checker", async () => {
  const {execFileSync} = await import("node:child_process");
  const files = fs.readdirSync(examples).filter(f => f.endsWith(".json")).map(f => path.join(examples, f));
  const out = execFileSync(process.execPath, [path.join(ext, "check.mjs"), ...files], {encoding: "utf8"});
  assert.equal((out.match(/^✓/gm) || []).length, files.length, out);
});
