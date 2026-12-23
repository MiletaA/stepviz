/*
 * "vpr" generator: steps for a real VPR routing run, from the JSON written by vpr-import.mjs.
 * One step per saved iteration: channel congestion heat map, the routing trees of the followed
 * nets, and VPR's own numbers for that iteration (overused nodes, pres_fac, wirelength, delay).
 */
(function () {
  "use strict";

  const COLORS = ["red", "blue", "green", "purple", "orange", "teal", "pink", "yellow"];
  const fmtInt = n => Number(n).toLocaleString("en-US");

  window.StepViz.generators.vpr = function (spec) {
    const v = spec.vpr;
    if (!v) throw new Error("vpr: no \"vpr\" data (run vpr-import.mjs, or write it by hand: see the authoring guide)");
    if (spec.view === "timing") return timingView(spec, v);
    if (!v.snapshots || !v.snapshots.length) throw new Error("vpr: no routing snapshots; use \"view\": \"timing\" for a timing-only figure");
    const logByIter = Object.fromEntries((v.log || []).map(r => [r.iter, r]));
    const series = (v.log && v.log.length ? v.log : v.overused).map(r => [r.iter, r.overused]);
    const lastIter = series.length ? series[series.length - 1][0] : v.snapshots[v.snapshots.length - 1].iter;
    const colors = Object.fromEntries(v.follow.map((n, i) => [n, (spec.colors && spec.colors[n]) || COLORS[i % COLORS.length]]));
    const colorCss = c => String(c).startsWith("#") ? c : `var(--sv-c-${c})`;
    const netLabel = n => `<b style="color:${colorCss(colors[n])}">${escape(n)}</b>`;

    // Small convergence chart: overused nodes per iteration (log scale), with the current iteration marked
    function chart(k) {
      const W = 300, H = 92, padL = 34, padB = 16, max = Math.max(...series.map(s => s[1]), 1);
      const xs = it => padL + (it - 1) / Math.max(1, lastIter - 1) * (W - padL - 6);
      const ys = c => 6 + (1 - Math.log10(c + 1) / Math.log10(max + 1)) * (H - padB - 6);
      const line = series.map(([it, c]) => `${xs(it).toFixed(1)},${ys(c).toFixed(1)}`).join(" ");
      const cur = series.find(s => s[0] === k);
      const ticks = [max, Math.round(Math.sqrt(max)), 0].map(c =>
        `<text x="${padL - 4}" y="${ys(c) + 3}" text-anchor="end">${c}</text>`).join("");
      return `<svg class="sv-chart" viewBox="0 0 ${W} ${H}" width="100%">` +
        `<line x1="${padL}" y1="${H - padB}" x2="${W - 4}" y2="${H - padB}" class="sv-chart-axis"/>` + ticks +
        `<text x="${W - 4}" y="${H - 3}" text-anchor="end">iteration ${lastIter}</text><text x="${padL}" y="${H - 3}">1</text>` +
        `<polyline points="${line}" class="sv-chart-line"/>` +
        (k && cur ? `<circle cx="${xs(k)}" cy="${ys(cur[1])}" r="4" class="sv-chart-dot"/>` : "") +
        `</svg><div class="sv-muted-text">Overused routing nodes per iteration (log scale)</div>`;
    }

    const steps = [];
    const arr = v.arraySize ? `${v.arraySize[0]}×${v.arraySize[1]}` : `${v.grid[0]}×${v.grid[1]}`;
    steps.push({
      heading: v.design ? `Design ${escape(v.design)}` : "The routing run",
      panel: [
        `A ${arr} FPGA. Horizontal channels have <b>${v.widths.x}</b> tracks, vertical ones <b>${v.widths.y}</b>. ` +
          `<b>${fmtInt(v.nets)}</b> nets to route.`,
        `VPR needed <b>${lastIter}</b> PathFinder iterations to remove every conflict. ` +
          "The figure shows the saved routing of selected iterations: each channel is coloured by how full it is, " +
          "and <span class=\"sv-bad\">red</span> marks channels with wires used by more than one net.",
        "Followed nets (the ones that fought over wires the longest): " + v.follow.map(netLabel).join(", ") + ".",
        chart(null),
      ],
      vpr: {snap: null},
      lines: [],
    });

    let prevTrees = null;
    v.snapshots.forEach((s, i) => {
      const log = logByIter[s.iter] || {};
      const ours = (v.overused.find(o => o.iter === s.iter) || {}).overused;
      const over = log.overused ?? ours;
      const changed = prevTrees ? v.follow.filter(n => JSON.stringify(prevTrees[n].w) !== JSON.stringify(s.trees[n].w)) : [];
      const conflicted = v.follow.filter(n => s.trees[n].w.some(w => w[6]));
      steps.push({
        heading: `Iteration ${s.iter}`,
        sub: log.pres !== undefined ? `$pres\\_fac = ${log.pres}$` : "",
        panel: [
          over === 0
            ? `<b class="sv-good">0 overused nodes: the routing is legal ✓</b>`
            : `<b class="sv-bad">${fmtInt(over)}</b> overused routing nodes` + (log.overusedPct !== undefined ? ` (${log.overusedPct}%)` : "") + ".",
          [log.wirelength !== undefined ? `Wirelength ${fmtInt(log.wirelength)}` : "", log.cpd !== undefined ? `critical path ${log.cpd} ns` : ""]
            .filter(Boolean).join(", ") + (log.wirelength !== undefined ? "." : ""),
          i === 0 ? "First iteration: every net takes its cheapest path, ignoring the others."
            : changed.length ? `Rerouted since iteration ${v.snapshots[i - 1].iter}: ${changed.map(netLabel).join(", ")}.`
            : `None of the followed nets changed since iteration ${v.snapshots[i - 1].iter}.`,
          conflicted.length ? `Still sharing a wire: ${conflicted.map(netLabel).join(", ")} (red halo).` : "",
          chart(s.iter),
        ].filter(Boolean),
        vpr: {snap: i},
        lines: over === 0 ? [1, 19] : i === 0 ? [2, 5, 6, 7, 8, 9, 10] : [1, 2, 3, 13, 14],
      });
      prevTrees = s.trees;
    });

    return {
      kind: "vpr",
      title: spec.title || "VPR routing",
      header: spec.header || ["$Cost_n = (b_n + h_n) \\times p_n$", "$p_n$ grows with $pres\\_fac$ each iteration"],
      vpr: v,
      colors,
      tileColors: spec.tileColors,
      steps,
      playDelay: spec.playDelay || 1800,
      codeTitle: "Negotiated congestion algorithm",
      code: [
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
      ],
    };
  };

  /*
   * Timing view: one critical path, hop by hop, on the chip.
   * vpr.timing: [{name, start, end, arrival, required, slack, met,
   *               steps: [{kind: "logic", at: [x, y], delay, label, cells: [...]},
   *                       {kind: "route", from: [x, y], to: [x, y], delay, label, net, wires: [...]},
   *                       {kind: "dedicated", from, to, delay, label}]}]
   * Everything is plain data, so it can be edited or written by hand; "wires" is optional
   * (without it a connection is drawn straight from tile to tile).
   */
  function timingView(spec, v) {
    // "analysis": "setup" (default) or "hold"; "path" counts within that analysis
    const analysis = spec.analysis || "setup";
    const paths = (v.timing || []).filter(x => (x.type || "setup") === analysis);
    const p = paths[spec.path || 0];
    if (!p) throw new Error(`vpr timing: no ${analysis} path ${(spec.path || 0) + 1} in vpr.timing`);
    const hold = analysis === "hold";
    const groups = groupSteps(p.steps, spec.groupChains !== false);
    const total = groups.reduce((a, g) => a + g.delay, 0);
    const routeDelay = groups.filter(g => g.kind === "route" || g.kind === "dedicated").reduce((a, g) => a + g.delay, 0);
    const ns = x => `${(Math.round(x * 1000) / 1000).toFixed(3)} ns`;
    const tile = t => t ? `(${t[0]}, ${t[1]})` : "?";

    // Timeline: one bar per hop, width by delay; done hops solid, current outlined
    function timeline(upto) {
      return `<div class="sv-timeline">` + groups.map((g, i) => {
        const w = Math.max(0.4, 100 * g.delay / (total || 1));
        const cls = `sv-tl-${g.kind}` + (i < upto ? " sv-tl-done" : i === upto ? " sv-tl-now" : "");
        return `<span class="${cls}" style="width:${w}%" title="${escape(g.title || "")}: ${ns(g.delay)}"></span>`;
      }).join("") + `</div><div class="sv-muted-text"><span class="sv-tl-key sv-tl-logic"></span> logic ` +
        `<span class="sv-tl-key sv-tl-route"></span> routing <span class="sv-tl-key sv-tl-chain"></span> carry chain</div>`;
    }

    const steps = [{
      heading: hold ? `Fastest path (${escape(p.name || "hold path 1")})` : `Critical path (${escape(p.name || "path 1")})`,
      sub: p.slack !== null && p.slack !== undefined ? `slack ${p.slack} ns${p.met === false ? " (violated)" : ""}` : "",
      panel: [
        `From <code>${escape(p.start || "?")}</code> to <code>${escape(p.end || "?")}</code>.`,
        hold
          ? `Hold check: after the clock edge, the old value must stay for <b>${ns(Math.abs(p.required ?? 0))}</b>, ` +
            `but the new value already arrives after <b>${ns(p.arrival ?? total)}</b>` +
            (p.met === false ? ": it is <b class=\"sv-bad\">too fast</b>. Fixes add delay to this path, not remove it." : ".")
          : `The signal needs <b>${ns(p.arrival ?? total)}</b> to arrive` +
            (p.required !== undefined && p.required !== null ? `; it is required at ${ns(p.required)}` : "") + ".",
        `<b>${Math.round(100 * routeDelay / (total || 1))}%</b> of that is routing between blocks (${ns(routeDelay)}), ` +
          `the rest is logic inside blocks (${ns(total - routeDelay)}).`,
        timeline(-1),
      ],
      vpr: {timing: {upto: -1}},
    }];
    let t = 0;
    groups.forEach((g, i) => {
      t += g.delay;
      const line = g.kind === "logic"
        ? `Logic in the block at ${tile(g.at)}` + (g.cells && g.cells.length ? `: <code>${g.cells.map(escape).join("</code>, <code>")}</code>` : "") + "."
        : g.kind === "chain"
        ? `Carry chain through <b>${g.tiles.length}</b> blocks, ${tile(g.tiles[0])} to ${tile(g.tiles[g.tiles.length - 1])}, on dedicated links.`
        : g.kind === "route"
        ? `Routing from ${tile(g.from)} to ${tile(g.to)}` + (g.net ? ` on net <code>${escape(g.net)}</code>` : "") +
          (g.wires ? `: <b>${g.wires.filter(w => w[0] === "X" || w[0] === "Y").length}</b> wire segments.` : ".")
        : `Dedicated link from ${tile(g.from)} to ${tile(g.to)}.`;
      steps.push({
        heading: `${i + 1}. ${g.kind === "logic" ? "Logic" : g.kind === "chain" ? "Carry chain" : "Routing"}`,
        sub: `+${ns(g.delay)} → ${ns(t)}`,
        panel: [line, g.label && g.kind !== "logic" && g.kind !== "chain" ? "" : "", timeline(i)].filter(Boolean),
        vpr: {timing: {upto: i}},
      });
    });
    steps.push({
      heading: "The whole path",
      sub: `${ns(total)}`,
      panel: [
        `${plural(groups.length, "hop")}: ${plural(groups.filter(g => g.kind === "route").length, "routed connection")}, ` +
          `${plural(groups.filter(g => g.kind === "logic").length, "logic block")}` +
          (groups.some(g => g.kind === "chain") ? `, ${groups.filter(g => g.kind === "chain").length} carry chain(s)` : "") + ".",
        `Routing: <b>${ns(routeDelay)}</b> (${Math.round(100 * routeDelay / (total || 1))}%). ` +
          (hold ? "For a hold violation the path is too short: the fix is extra delay (a longer route or a delay element), not a shorter one."
            : "Placing the connected blocks closer together, or giving these nets more weight, is where the time can be won."),
        timeline(groups.length),
      ],
      vpr: {timing: {upto: groups.length}},
    });

    return {
      kind: "vpr",
      // The timing view has its own title, so one file can be shown both ways
      title: spec.timingTitle || (spec.title ? `${spec.title}: ${hold ? "fastest (hold) path" : "critical path"}` : hold ? "Hold path" : "Critical path"),
      tileColors: spec.tileColors,
      header: spec.header || [`Path delay ${ns(total)}`, p.slack !== undefined && p.slack !== null ? `slack ${p.slack} ns` : ""].filter(Boolean),
      vpr: v,
      timingGroups: groups,
      colors: {},
      steps,
      playDelay: spec.playDelay || 1500,
    };
  }

  // Runs of blocks joined by zero-delay links between neighbouring tiles become one carry-chain hop
  function groupSteps(steps, chains) {
    const out = [];
    const adjacent = (a, b) => a && b && Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) === 1;
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      const link = chains && (s.kind === "route" || s.kind === "dedicated") && s.delay === 0 && adjacent(s.from, s.to);
      const last = out[out.length - 1];
      if (link && last && (last.kind === "logic" || last.kind === "chain")) {
        if (last.kind === "logic") Object.assign(last, {kind: "chain", tiles: [last.at], cells: last.cells || []});
        const next = steps[i + 1];
        if (next && next.kind === "logic") {
          last.tiles.push(next.at);
          last.delay += next.delay;
          last.cells = (last.cells || []).concat(next.cells || []);
          i++;
        }
        continue;
      }
      out.push({...s, title: s.label});
    }
    for (const g of out) if (g.kind === "chain" && g.cells.length > 4) g.cells = [...g.cells.slice(0, 3), "…"];
    return out;
  }

  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

  function escape(s) {
    return String(s).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c])).replace(/\$/g, "&#36;");
  }
})();
