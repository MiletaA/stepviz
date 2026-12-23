#!/usr/bin/env node
// Check stepviz specs before they go on a page.
// Usage: node _extensions/stepviz/check.mjs path/to/*.json
// Runs the generator (if any), then checks that every step only refers to nodes, edges,
// matrices and cells that exist, and that $...$ math is balanced. Exit code 1 on errors.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import {fileURLToPath} from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const context = {window: {StepViz: {generators: {}}}, console};
vm.createContext(context);
for (const file of fs.readdirSync(path.join(root, "generators")).map(f => `generators/${f}`)) {
  vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context, {filename: file});
}
const generators = context.window.StepViz.generators;

const NODE_STATES = new Set(["active", "current", "visited", "target", "congested"]);
const CELL_STATES = new Set(["current", "dep", "chosen", "path", "good", "bad", "muted"]);

function check(file) {
  const errors = [], warnings = [];
  let spec;
  try {
    spec = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    return {errors: [`not valid JSON: ${e.message}`], warnings, summary: ""};
  }
  let data = spec;
  if (spec.generator) {
    if (!generators[spec.generator]) {
      return {errors: [`unknown generator "${spec.generator}" (have: ${Object.keys(generators).join(", ")})`], warnings, summary: ""};
    }
    try {
      data = generators[spec.generator](spec);
    } catch (e) {
      return {errors: [`generator failed: ${e.message}`], warnings, summary: ""};
    }
  }
  if (!Array.isArray(data.steps) || !data.steps.length) errors.push("no steps");

  const mathCheck = (text, where) => {
    const stripped = String(text).replace(/\$\$[\s\S]*?\$\$/g, "");
    if ((stripped.match(/\$/g) || []).length % 2) errors.push(`${where}: unbalanced $ in "${text}"`);
  };

  data.steps.forEach((step, i) => {
    const at = `step ${i + 1}`;
    for (const line of step.panel || []) mathCheck(line, at);
    if (step.heading) mathCheck(step.heading, at);
    if (step.sub) mathCheck(step.sub, at);
  });

  if (data.kind === "vpr") {
    const v = data.vpr;
    if (!Array.isArray(v.grid) || v.grid.length !== 2) errors.push('vpr.grid must be [columns, rows]');
    for (const s of v.snapshots || []) for (const n of v.follow || []) if (!s.trees[n]) errors.push(`iteration ${s.iter}: no routing for net ${n}`);
    const inside = (t, where) => {
      if (!Array.isArray(t) || t.length !== 2) return errors.push(`${where}: position must be [x, y]`);
      if (t[0] < 0 || t[1] < 0 || t[0] >= v.grid[0] || t[1] >= v.grid[1]) errors.push(`${where}: (${t}) is outside the ${v.grid.join("x")} grid`);
    };
    (v.timing || []).forEach((p, k) => { if (p.type && !["setup", "hold"].includes(p.type)) errors.push(`timing path ${k + 1}: type must be setup or hold`); });
    (v.timing || []).forEach((p, k) => (p.steps || []).forEach((s, i) => {
      const where = `timing path ${k + 1}, step ${i + 1}`;
      if (!["logic", "route", "dedicated"].includes(s.kind)) errors.push(`${where}: kind must be logic, route or dedicated`);
      if (typeof s.delay !== "number") errors.push(`${where}: delay must be a number`);
      if (s.kind === "logic") inside(s.at, where); else { inside(s.from, where); inside(s.to, where); }
    }));
    const what = data.timingGroups ? `timing view, ${data.timingGroups.length} hops` : `${(v.follow || []).length} nets followed`;
    return {errors, warnings, summary: `VPR ${v.grid.join("x")} grid, ${what}, ${data.steps.length} steps`};
  }

  if (data.kind === "fpga") {
    const N = data.fpga.grid;
    for (const n of data.fpga.nets) {
      for (const [x, y] of [n.source, n.sink]) if (x < 1 || y < 1 || x > N || y > N) errors.push(`net ${n.name}: CLB (${x}, ${y}) is outside the grid`);
    }
    return {errors, warnings, summary: `fpga ${N}x${N}, ${data.fpga.tracks} tracks, ${data.fpga.nets.length} nets, ${data.steps.length} steps`};
  }

  if (data.kind === "matrix") {
    const shape = {};
    for (const m of data.matrices || []) {
      const rows = m.values.length, cols = m.values[0].length;
      if (m.values.some(r => r.length !== cols)) errors.push(`matrix ${m.id}: rows have different lengths`);
      if (m.rowLabels && m.rowLabels.length !== rows) errors.push(`matrix ${m.id}: ${m.rowLabels.length} row labels for ${rows} rows`);
      if (m.colLabels && m.colLabels.length !== cols) errors.push(`matrix ${m.id}: ${m.colLabels.length} column labels for ${cols} columns`);
      shape[m.id] = [rows, cols];
    }
    const cellOk = (id, r, c, where) => {
      if (!shape[id]) return errors.push(`${where}: unknown matrix "${id}"`);
      if (r < 0 || c < 0 || r >= shape[id][0] || c >= shape[id][1]) errors.push(`${where}: cell ${id}[${r},${c}] is outside the matrix`);
    };
    data.steps.forEach((step, i) => {
      const at = `step ${i + 1}`;
      for (const field of ["set", "cells"]) {
        for (const [id, map] of Object.entries(step[field] || {})) {
          for (const [key, v] of Object.entries(map)) {
            const [r, c] = key.split(",").map(Number);
            cellOk(id, r, c, `${at} ${field}`);
            if (field === "cells" && !CELL_STATES.has(v)) errors.push(`${at}: unknown cell state "${v}"`);
          }
        }
      }
      for (const a of step.arrows || []) { cellOk(...a.from, `${at} arrow`); cellOk(...a.to, `${at} arrow`); }
    });
    return {errors, warnings, summary: `matrix, ${data.matrices.length} matrices, ${data.steps.length} steps`};
  }

  const nodes = data.graph.nodes;
  const edges = new Set();
  for (const e of data.graph.edges) {
    const [a, b] = Array.isArray(e) ? e : [e.from, e.to];
    for (const id of [a, b]) if (!nodes[id]) errors.push(`edge ${a}→${b}: unknown node "${id}"`);
    edges.add(`${a}>${b}`);
    if (data.graph.directed === false) edges.add(`${b}>${a}`);
  }
  for (const [id, n] of Object.entries(nodes)) {
    if (typeof n.x !== "number" || typeof n.y !== "number") errors.push(`node ${id}: needs numeric x and y`);
  }
  data.steps.forEach((step, i) => {
    const at = `step ${i + 1}`;
    for (const r of step.routes || []) {
      r.path.forEach((id, k) => {
        if (!nodes[id]) errors.push(`${at}: route uses unknown node "${id}"`);
        if (k && !edges.has(`${r.path[k - 1]}>${id}`)) warnings.push(`${at}: route goes ${r.path[k - 1]}→${id} but there is no such edge`);
      });
      if (!r.color) errors.push(`${at}: route ${r.path.join("→")} has no color`);
    }
    for (const [id, st] of Object.entries(step.nodes || {})) {
      if (!nodes[id]) errors.push(`${at}: state for unknown node "${id}"`);
      if (st.state && !NODE_STATES.has(st.state)) errors.push(`${at}: unknown node state "${st.state}"`);
    }
  });
  return {errors, warnings, summary: `graph, ${Object.keys(nodes).length} nodes, ${data.graph.edges.length} edges, ${data.steps.length} steps`};
}

let failed = false;
for (const file of process.argv.slice(2)) {
  const {errors, warnings, summary} = check(file);
  console.log(`${errors.length ? "✗" : "✓"} ${file}${summary ? `: ${summary}` : ""}`);
  for (const w of warnings) console.log(`    warning: ${w}`);
  for (const e of errors) console.log(`    error: ${e}`);
  if (errors.length) failed = true;
}
process.exit(failed ? 1 : 0);
