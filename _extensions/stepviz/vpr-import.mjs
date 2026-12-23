#!/usr/bin/env node
// Turn a VPR routing run into a stepviz figure (generator "vpr").
//
//   node _extensions/stepviz/vpr-import.mjs <run-dir> [options] > figure.json
//
// <run-dir> holds the files VPR wrote: iteration_NNN.route (from --save_routing_per_iteration on),
// and optionally the final <design>.route, <design>.place and vpr_stdout.log.
//
// Options:
//   --out FILE            write the JSON here instead of stdout
//   --iterations auto     which iterations become steps: auto (about a dozen, log-spaced), all, or 1,2,5,10
//   --nets 6              how many nets to follow (picked automatically: nets that fought over wires the longest)
//   --net NAME            follow this net (repeat the option for several)
//   --max-sinks 8         skip nets with more sinks than this when picking automatically
//   --title TEXT
//   --timing-paths 1      worst setup paths to import from report_timing.setup.rpt (0 = none)
//   --hold-paths 1        worst hold paths to import from report_timing.hold.rpt (0 = none)
//
// Timing: with report_timing.setup.rpt, the packed netlist (.net) and the placement in the folder,
// the worst paths are placed on the chip: each cell is mapped to its cluster and tile, and each
// connection between tiles gets the wires it was routed on in the final routing.
//
// The routing graph XML is not needed: wire positions and tracks are read from the .route files.
// Channel widths come from the first lines of *_rr_graph.xml if it is there, otherwise from the
// highest track number seen.
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const dir = args[0];
if (!dir || dir.startsWith("--")) {
  console.error("usage: node vpr-import.mjs <run-dir> [--out file.json] [--iterations auto|all|1,2,5] [--nets 6] [--net NAME]");
  process.exit(2);
}
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const many = name => args.map((a, i) => a === `--${name}` ? args[i + 1] : null).filter(Boolean);

const files = fs.readdirSync(dir);
const iterFiles = files.filter(f => /^iteration_\d+\.route$/.test(f)).sort();
if (!iterFiles.length) {
  console.error(`no iteration_NNN.route files in ${dir} (run VPR with --save_routing_per_iteration on)`);
  process.exit(1);
}
const iterNo = f => Number(f.match(/\d+/)[0]);

// ---- .route parsing ------------------------------------------------------------------------------
// Each net is printed as its routing tree in depth-first order; a node that appears again marks the
// start of a new branch from that node.
const NODE_RE = /^Node:\s+(\d+)\s+(SOURCE|SINK|OPIN|IPIN|CHANX|CHANY|MUX)\s+\((\d+),(\d+)(?:,(\d+))?\)(?:\s+to\s+\((\d+),(\d+)(?:,\d+)?\))?\s+(?:Track|Pin|Class|Pad):\s*(-?\d+)/;
const nodeInfo = new Map();   // id -> [type, x1, y1, x2, y2, track]
let arraySize = null;

function parseRoute(file, keepTrees) {
  const text = fs.readFileSync(path.join(dir, file), "utf8");
  const nets = [];
  let net = null;
  for (const line of text.split("\n")) {
    if (line.startsWith("Net ")) {
      const m = line.match(/^Net (\d+) \((.*)\)\s*$/);
      net = {name: m ? m[2] : line.slice(4), nodes: new Set(), seq: []};
      nets.push(net);
      continue;
    }
    if (!arraySize && line.startsWith("Array size:")) {
      const m = line.match(/(\d+)\s*x\s*(\d+)/);
      if (m) arraySize = [Number(m[1]), Number(m[2])];
    }
    if (!net || !line.startsWith("Node:")) continue;
    const m = line.match(NODE_RE);
    if (!m) continue;
    const id = Number(m[1]);
    if (!nodeInfo.has(id)) {
      const x1 = Number(m[3]), y1 = Number(m[4]);
      nodeInfo.set(id, [m[2], x1, y1, m[6] ? Number(m[6]) : x1, m[7] ? Number(m[7]) : y1, Number(m[8])]);
    }
    net.nodes.add(id);
    if (keepTrees) net.seq.push(id);
  }
  return nets;
}

// Wires and pins hold one net each; SOURCE / SINK classes can hold several and are not counted
const counted = id => {
  const t = nodeInfo.get(id)[0];
  return t === "CHANX" || t === "CHANY" || t === "IPIN" || t === "OPIN";
};

function occupancy(nets) {
  const occ = new Map();
  for (const n of nets) for (const id of n.nodes) occ.set(id, (occ.get(id) || 0) + 1);
  return occ;
}

// ---- Log: VPR's own per-iteration table ------------------------------------------------------------
function readLog() {
  const f = files.find(x => x === "vpr_stdout.log") || files.find(x => x.endsWith(".log"));
  if (!f) return [];
  const rows = [];
  for (const line of fs.readFileSync(path.join(dir, f), "utf8").split("\n")) {
    const m = line.match(/^\s*(\d+)\s+([\d.]+)\s+([\d.e+]+)\s+\d+\s+\d+\s+\d+\s+\d+\s+(\d+)\s+\(\s*([\d.]+)%\)\s+(\d+)\s+\(\s*([\d.]+)%\)\s+([\d.]+)/);
    if (m) rows.push({iter: +m[1], pres: +m[3], overused: +m[4], overusedPct: +m[5], wirelength: +m[6], cpd: +m[8]});
  }
  // A log can contain several routing attempts; keep the last run of increasing iterations
  let start = 0;
  for (let i = 1; i < rows.length; i++) if (rows[i].iter <= rows[i - 1].iter) start = i;
  return rows.slice(start);
}

function channelWidths(maxTrack) {
  const f = files.find(x => x.endsWith("_rr_graph.xml"));
  if (f) {
    const fd = fs.openSync(path.join(dir, f), "r");
    const buf = Buffer.alloc(4096);
    fs.readSync(fd, buf, 0, 4096, 0);
    fs.closeSync(fd);
    const m = buf.toString().match(/<channel[^>]*x_max="(\d+)"[^>]*y_max="(\d+)"/);
    if (m) return {x: Number(m[1]), y: Number(m[2])};
  }
  return {x: maxTrack.x + 1, y: maxTrack.y + 1};
}

const placeOf = new Map();   // cluster name -> [x, y]
function readPlacement() {
  const f = files.find(x => x.endsWith(".place"));
  if (!f) return [];
  const used = new Set();
  for (const line of fs.readFileSync(path.join(dir, f), "utf8").split("\n")) {
    if (line.startsWith("#") || !line.trim()) continue;
    const parts = line.trim().split(/\t+|\s{2,}/).length >= 4 ? line.trim().split(/\t+/) : line.trim().split(/\s+/);
    if (parts.length >= 4 && /^\d+$/.test(parts[1]) && /^\d+$/.test(parts[2])) {
      used.add(`${parts[1]},${parts[2]}`);
      placeOf.set(parts[0], [Number(parts[1]), Number(parts[2])]);
    }
  }
  return [...used].map(s => s.split(",").map(Number));
}

// ---- Run ------------------------------------------------------------------------------------------
const all = iterFiles.map(iterNo);
const pickIterations = () => {
  const spec = opt("iterations", "auto");
  if (spec === "all") return all;
  if (spec !== "auto") return spec.split(",").map(Number).filter(k => all.includes(k));
  const last = all[all.length - 1];
  const picks = new Set([all[0], last]);
  for (let k = 1; k <= last; k = Math.ceil(k * 1.6)) if (all.includes(k)) picks.add(k);
  return [...picks].sort((a, b) => a - b);
};
const snapshots = new Set(pickIterations());

process.stderr.write(`Reading ${iterFiles.length} iterations from ${dir}\n`);
const perIter = new Map();       // iteration -> {nets, occ}
const overusedSeries = [];
const netHistory = new Map();    // name -> {overusedIters, changes, sinks, lastSig}
for (const f of iterFiles) {
  const k = iterNo(f);
  const nets = parseRoute(f, true);
  const occ = occupancy(nets);
  let over = 0;
  for (const [id, c] of occ) if (c > 1 && counted(id)) over++;
  overusedSeries.push({iter: k, overused: over});
  for (const n of nets) {
    const h = netHistory.get(n.name) || {overusedIters: 0, changes: 0, sinks: 0, lastSig: ""};
    if ([...n.nodes].some(id => counted(id) && occ.get(id) > 1)) h.overusedIters++;
    const sig = [...n.nodes].sort((a, b) => a - b).join(",");
    if (h.lastSig && sig !== h.lastSig) h.changes++;
    h.lastSig = sig;
    h.sinks = n.seq.filter(id => nodeInfo.get(id)[0] === "SINK").length;
    netHistory.set(n.name, h);
  }
  if (snapshots.has(k)) perIter.set(k, {nets, occ});
  process.stderr.write(`\r  iteration ${k}: ${over} overused wires/pins   `);
}
process.stderr.write("\n");

// Nets to follow: chosen by name, or the ones that were in conflict the longest and moved the most
let chosen = many("net");
if (!chosen.length) {
  const maxSinks = Number(opt("max-sinks", 8));
  chosen = [...netHistory.entries()]
    .filter(([, h]) => h.sinks <= maxSinks && h.sinks >= 1)
    .sort((a, b) => (b[1].overusedIters + b[1].changes) - (a[1].overusedIters + a[1].changes))
    .slice(0, Number(opt("nets", 6)))
    .map(([name]) => name);
}
const missing = chosen.filter(n => !netHistory.has(n));
if (missing.length) {
  console.error(`unknown net(s): ${missing.join(", ")}`);
  process.exit(1);
}

let maxTrack = {x: 0, y: 0}, maxX = 0, maxY = 0;
for (const [type, x1, y1, x2, y2, t] of nodeInfo.values()) {
  if (type === "CHANX") maxTrack.x = Math.max(maxTrack.x, t);
  if (type === "CHANY") maxTrack.y = Math.max(maxTrack.y, t);
  maxX = Math.max(maxX, x1, x2);
  maxY = Math.max(maxY, y1, y2);
}
const widths = channelWidths(maxTrack);

// Routing tree of one net as drawable parts: wires, the parent -> child links, source and sinks
function tree(net, occ) {
  const index = new Map(), wires = [], links = [];
  let prev = null;
  const seen = new Set();
  let source = null;
  const sinks = [];
  for (const id of net.seq) {
    const info = nodeInfo.get(id);
    if (info[0] === "SOURCE") source = [info[1], info[2]];
    if (info[0] === "SINK") sinks.push([info[1], info[2]]);
    if (!index.has(id) && (info[0] === "CHANX" || info[0] === "CHANY" || info[0] === "OPIN" || info[0] === "IPIN")) {
      index.set(id, wires.length);
      wires.push([info[0][0] === "C" ? info[0][4] : info[0][0], info[1], info[2], info[3], info[4], info[5], (occ.get(id) || 0) > 1 ? 1 : 0]);
    }
    if (seen.has(id)) { prev = id; continue; }   // branch restarts here
    if (prev !== null && index.has(prev) && index.has(id)) links.push([index.get(prev), index.get(id)]);
    seen.add(id);
    prev = id;
  }
  return {w: wires, l: links, s: source, t: sinks};
}

// Channel use per tile: [x, y, nets using wires here, overused wires here]
function heat(nets, occ) {
  const cells = {X: new Map(), Y: new Map()};
  for (const [id, c] of occ) {
    const [type, x1, y1, x2, y2] = nodeInfo.get(id);
    if (type !== "CHANX" && type !== "CHANY") continue;
    const map = cells[type[4]];
    for (let x = Math.min(x1, x2); x <= Math.max(x1, x2); x++) {
      for (let y = Math.min(y1, y2); y <= Math.max(y1, y2); y++) {
        const key = `${x},${y}`;
        const v = map.get(key) || [x, y, 0, 0];
        v[2] += 1;
        if (c > 1) v[3] += 1;
        map.set(key, v);
      }
    }
  }
  return {x: [...cells.X.values()], y: [...cells.Y.values()]};
}

// ---- Timing: critical paths placed on the chip -------------------------------------------------------
function readClusters() {
  const f = files.find(x => x.endsWith(".net") && !x.endsWith(".post_routing"));
  const map = new Map();   // atom (cell) name -> cluster name
  if (!f) return map;
  const text = fs.readFileSync(path.join(dir, f), "utf8");
  const re = /<block\b([^>]*?)(\/?)>|<\/block>/g;
  let depth = 0, cluster = null, m;
  while ((m = re.exec(text))) {
    if (m[0].startsWith("</")) { depth--; continue; }
    const name = (m[1].match(/\bname="([^"]*)"/) || [])[1];
    const level = depth + 1;
    if (level === 2) cluster = name;
    else if (level > 2 && name && name !== "open" && !map.has(name)) map.set(name, cluster);
    if (level === 2 && name) map.set(name, name);
    if (!m[2]) depth++;
  }
  return map;
}

// Block type of every tile, read from the start of the routing graph (the <grid> section comes
// before the huge node list, so only the first few MB are read). Falls back to the packed
// netlist's cluster types for placed blocks.
function readTileTypes() {
  const f = files.find(x => x.endsWith("_rr_graph.xml"));
  if (f) {
    const fd = fs.openSync(path.join(dir, f), "r");
    let text = "", pos = 0;
    const buf = Buffer.alloc(1 << 20);
    while (!text.includes("</grid>") && pos < 64 * (1 << 20)) {
      const n = fs.readSync(fd, buf, 0, buf.length, pos);
      if (!n) break;
      text += buf.toString("utf8", 0, n);
      pos += n;
    }
    fs.closeSync(fd);
    const types = new Map();
    for (const m of text.matchAll(/<block_type\b([^>]*)>/g)) {
      const a = k => (m[1].match(new RegExp(`\\b${k}="([^"]*)"`)) || [])[1];
      types.set(Number(a("id")), {name: a("name"), w: Number(a("width") || 1), h: Number(a("height") || 1)});
    }
    const names = [...new Set([...types.values()].map(t => t.name).filter(n => n !== "EMPTY"))];
    const tiles = [];
    for (const m of text.matchAll(/<grid_loc\b([^>]*)\/>/g)) {
      const a = k => Number((m[1].match(new RegExp(`\\b${k}="([^"]*)"`)) || [])[1]);
      if (a("width_offset") || a("height_offset")) continue;
      const t = types.get(a("block_type_id"));
      if (!t || t.name === "EMPTY") continue;
      tiles.push([a("x"), a("y"), names.indexOf(t.name), t.w, t.h]);
    }
    if (tiles.length) return {names, tiles};
  }
  const net = files.find(x => x.endsWith(".net") && !x.endsWith(".post_routing"));
  if (!net) return null;
  const typeOf = new Map();
  const text = fs.readFileSync(path.join(dir, net), "utf8");
  let depth = 0;
  for (const m of text.matchAll(/<block\b([^>]*?)(\/?)>|<\/block>/g)) {
    if (m[0].startsWith("</")) { depth--; continue; }
    if (depth === 1) {
      const name = (m[1].match(/\bname="([^"]*)"/) || [])[1];
      const inst = (m[1].match(/\binstance="([^"\[]*)/) || [])[1];
      if (name && inst) typeOf.set(name, inst);
    }
    if (!m[2]) depth++;
  }
  const names = [...new Set(typeOf.values())];
  const tiles = [...placeOf.entries()].filter(([n]) => typeOf.has(n)).map(([n, [x, y]]) => [x, y, names.indexOf(typeOf.get(n)), 1, 1]);
  return tiles.length ? {names, tiles, placedOnly: true} : null;
}

function readTimingPaths(file, count, type) {
  const f = files.find(x => x === file);
  if (!f || !count) return [];
  const paths = [];
  for (const block of fs.readFileSync(path.join(dir, f), "utf8").split(/^#Path /m).slice(1)) {
    if (paths.length >= count) break;
    const lines = block.split("\n");
    const start = (block.match(/^Startpoint:\s*(\S+)/m) || [])[1];
    const end = (block.match(/^Endpoint\s*:\s*(\S+)/m) || [])[1];
    const points = [];
    for (const line of lines) {
      if (/^data arrival time/.test(line)) break;
      const m = line.match(/^(\S+)\s+\(([^)]*)\)(?:\s+\[[^\]]*\])?\s+(-?[\d.]+)\s+(-?[\d.]+)\s*$/);
      if (!m || !m[1].includes(".")) continue;
      const dot = m[1].lastIndexOf(".");
      points.push({atom: m[1].slice(0, dot), pin: m[1].slice(dot + 1), type: m[2].replace(/^\./, ""), incr: +m[3], time: +m[4], full: m[1]});
    }
    const arrival = +((block.match(/^data arrival time\s+(-?[\d.]+)/m) || [])[1]);
    const required = +((block.match(/^data required time\s+(-?[\d.]+)/m) || [])[1]);
    const slack = block.match(/^slack \((\w+)\)\s+(-?[\d.]+)/m);
    const from = points.findIndex(p => p.full === start);
    paths.push({type, number: paths.length + 1, start, end, arrival, required, slack: slack ? +slack[2] : null,
      met: slack ? slack[1] === "MET" : null, points: points.slice(Math.max(0, from))});
  }
  return paths;
}

// Final routing, kept per net with its tree order (for one source -> sink connection)
function finalRouting() {
  const f = files.find(x => x.endsWith(".route") && !x.startsWith("iteration_")) || iterFiles[iterFiles.length - 1];
  return parseRoute(f, true);
}

function connection(net, toTile) {
  // parent of each node in the tree, then walk back from the sink in toTile
  const parent = new Map();
  const seen = new Set();
  let prev = null, sink = null;
  for (const id of net.seq) {
    if (seen.has(id)) { prev = id; continue; }
    if (prev !== null) parent.set(id, prev);
    seen.add(id);
    prev = id;
    const info = nodeInfo.get(id);
    if (info[0] === "SINK" && info[1] === toTile[0] && info[2] === toTile[1] && sink === null) sink = id;
  }
  if (sink === null) return null;
  const chain = [];
  for (let id = sink; id !== undefined; id = parent.get(id)) chain.unshift(id);
  return chain.map(id => nodeInfo.get(id)).filter(i => i[0] !== "SOURCE" && i[0] !== "SINK")
    .map(i => [i[0][0] === "C" ? i[0][4] : i[0][0], i[1], i[2], i[3], i[4], i[5], 0]);
}

function placeTiming(paths) {
  if (!paths.length) return null;
  const clusterOf = readClusters();
  const routed = finalRouting();
  const byName = new Map(routed.map(n => [n.name, n]));
  const tileOf = atom => placeOf.get(clusterOf.get(atom) || atom) || null;
  const srcTile = net => { for (const id of net.seq) { const i = nodeInfo.get(id); if (i[0] === "SOURCE") return [i[1], i[2]]; } return null; };
  const findNet = (driver, a, b) => {
    const named = byName.get(driver);
    if (named && connection(named, b)) return named;
    return routed.find(n => { const s = srcTile(n); return s && s[0] === a[0] && s[1] === a[1] && connection(n, b); }) || null;
  };
  return paths.map(p => {
    const steps = [];
    const same = (a, b) => a && b && a[0] === b[0] && a[1] === b[1];
    p.points.forEach((pt, i) => {
      const at = tileOf(pt.atom);
      const cluster = clusterOf.get(pt.atom) || pt.atom;
      const prev = p.points[i - 1];
      const prevAt = prev ? tileOf(prev.atom) : null;
      const last = steps[steps.length - 1];
      if (prev && prev.atom !== pt.atom && prevAt && at && !same(prevAt, at)) {
        // A connection between two tiles: routed wires, or a dedicated link (carry chain) if no net has it
        const net = findNet(prev.atom, prevAt, at);
        steps.push({kind: net ? "route" : "dedicated", label: net ? `net ${net.name}` : "dedicated link (carry chain)",
          from: prevAt, to: at, delay: pt.incr, net: net ? net.name : undefined,
          wires: net ? connection(net, at) : undefined});
        steps.push({kind: "logic", label: cluster, at, delay: 0, cells: []});
      } else if (last && last.kind === "logic" && same(last.at, at)) {
        last.delay += pt.incr;
      } else {
        steps.push({kind: "logic", label: cluster, at, delay: pt.incr, cells: []});
      }
      const cur = steps[steps.length - 1];
      if (cur.kind === "logic" && !cur.cells.includes(pt.atom)) cur.cells.push(pt.atom);
    });
    for (const s of steps) {
      s.delay = Math.round(s.delay * 1000) / 1000;
      if (s.cells && s.cells.length > 4) s.cells = [...s.cells.slice(0, 3), `… ${s.cells.length - 3} more`];
    }
    return {type: p.type, name: `${p.type === "hold" ? "Hold" : "Setup"} path ${p.number}`, start: p.start, end: p.end, arrival: p.arrival, required: p.required,
      slack: p.slack, met: p.met, steps: steps.filter(s => s.kind !== "logic" || s.delay > 0 || s.cells.length)};
  });
}

const timingPaths = readTimingPaths("report_timing.setup.rpt", Number(opt("timing-paths", 1)), "setup")
  .concat(readTimingPaths("report_timing.hold.rpt", Number(opt("hold-paths", 1)), "hold"));

const out = {
  generator: "vpr",
  title: opt("title", `VPR routing: ${path.basename(path.resolve(dir))}`),
  vpr: {
    design: (files.find(f => f.endsWith(".place")) || "").replace(/\.place$/, ""),
    arraySize,
    grid: [maxX + 1, maxY + 1],
    widths,
    nets: netHistory.size,
    placement: readPlacement(),
    tileTypes: null,
    timing: null,
    log: readLog(),
    overused: overusedSeries,
    follow: chosen,
    snapshots: [...perIter.entries()].map(([k, {nets, occ}]) => ({
      iter: k,
      heat: heat(nets, occ),
      trees: Object.fromEntries(chosen.map(name => [name, tree(nets.find(n => n.name === name), occ)])),
    })),
  },
};
out.vpr.tileTypes = readTileTypes();
if (!out.vpr.tileTypes) delete out.vpr.tileTypes;
out.vpr.timing = placeTiming(timingPaths);
if (!out.vpr.timing) delete out.vpr.timing;
const json = JSON.stringify(out);
const target = opt("out", null);
if (target) fs.writeFileSync(target, json);
else process.stdout.write(json);
process.stderr.write(`Followed nets: ${chosen.join(", ")}\nSnapshots: ${[...perIter.keys()].join(", ")}\n` +
  `${target ? `Wrote ${target}: ` : ""}${(json.length / 1024).toFixed(0)} KB\n`);
