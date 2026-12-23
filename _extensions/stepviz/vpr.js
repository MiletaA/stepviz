/*
 * VPR view for stepviz: a real FPGA from a VPR run. Tiles (placed blocks darker), every channel
 * coloured by how full it is (red where wires are overused), and the routing trees of the
 * followed nets drawn on their actual tracks.
 *
 * data.vpr comes from vpr-import.mjs; step.vpr = {snap: index into data.vpr.snapshots, or null}.
 */
(function () {
  "use strict";

  const P = 22, PAD = 12;

  class VprView {
    constructor(svg, data) {
      this.svg = svg;
      this.data = data;
      this.v = data.vpr;
      this.el = window.StepViz.svgEl;
      this.paint = window.StepViz.paint;
      [this.nx, this.ny] = this.v.grid;
      this.m = P * 0.2;   // half the width of a channel band
      this.layout();
    }

    tileX(x) { return PAD + x * P; }
    tileY(y) { return PAD + (this.ny - 1 - y) * P; }

    // Pixel line of a wire: CHANX (x1..x2, y) runs above tile row y, CHANY (x, y1..y2) right of column x
    wire(w) {
      const [kind, x1, y1, x2, y2, t] = w;
      if (kind === "X") {
        const off = (t / Math.max(1, this.v.widths.x - 1) - 0.5) * this.m * 1.8;
        const y = this.tileY(y1) + off;
        return [{x: this.tileX(Math.min(x1, x2)) + 1, y}, {x: this.tileX(Math.max(x1, x2)) + P - 1, y}];
      }
      if (kind === "Y") {
        const off = (t / Math.max(1, this.v.widths.y - 1) - 0.5) * this.m * 1.8;
        const x = this.tileX(x1) + P + off;
        return [{x, y: this.tileY(Math.max(y1, y2)) + 1}, {x, y: this.tileY(Math.min(y1, y2)) + P - 1}];
      }
      const c = {x: this.tileX(x1) + P / 2, y: this.tileY(y1) + P / 2};   // pins sit in their tile
      return [c, c];
    }

    layout() {
      const el = this.el, svg = this.svg;
      const W = PAD * 2 + this.nx * P, H = PAD * 2 + this.ny * P;
      svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
      svg.classList.add("sv-vpr");
      this.defs = el("defs", {}, svg);
      const gTiles = el("g", {}, svg);
      this.gHeat = el("g", {class: "sv-vpr-heat"}, svg);
      this.gOver = el("g", {}, svg);
      this.gNets = el("g", {}, svg);
      const used = new Set((this.v.placement || []).map(([x, y]) => `${x},${y}`));
      const inset = this.m;
      const types = this.v.tileTypes;
      if (types) {
        // Coloured by block type; a block several tiles tall is one tall shape. Placed blocks are
        // solid, unused ones faint.
        for (const [x, y, t, w, h] of types.tiles) {
          const r = el("rect", {
            x: this.tileX(x) + inset, y: this.tileY(y + h - 1) + inset, width: w * P - 2 * inset, height: h * P - 2 * inset, rx: 1.5,
            class: "sv-vpr-tile sv-vpr-typed" + (used.has(`${x},${y}`) ? " sv-vpr-used" : ""),
          }, gTiles);
          r.style.fill = this.paint((this.data.tileColors || {})[types.names[t]] || typeColor(types.names[t], t));
          const title = el("title", {}, r);
          title.textContent = `${types.names[t]} (${x}, ${y})${used.has(`${x},${y}`) ? ", used" : ""}`;
        }
        // Legend under the chip
        const ly = PAD * 2 + this.ny * P + 4;
        let lx = PAD;
        types.names.forEach((name, t) => {
          const r = el("rect", {x: lx, y: ly, width: 11, height: 11, rx: 2, class: "sv-vpr-typed sv-vpr-used"}, svg);
          r.style.fill = this.paint((this.data.tileColors || {})[name] || typeColor(name, t));
          el("text", {x: lx + 15, y: ly + 9, class: "sv-vpr-legend"}, svg).textContent = name;
          lx += 26 + name.length * 6.5;
        });
        el("text", {x: lx + 6, y: ly + 9, class: "sv-vpr-legend sv-vpr-legend-note"}, svg).textContent = "(faint = unused)";
        svg.setAttribute("viewBox", `0 0 ${W} ${H + 20}`);
      } else {
        for (let x = 0; x < this.nx; x++) {
          for (let y = 0; y < this.ny; y++) {
            el("rect", {
              x: this.tileX(x) + inset, y: this.tileY(y) + inset, width: P - 2 * inset, height: P - 2 * inset, rx: 1.5,
              class: "sv-vpr-tile" + (used.has(`${x},${y}`) ? " sv-vpr-used" : ""),
            }, gTiles);
          }
        }
      }
      this.heatEls = new Map();
    }

    heatRect(kind, x, y) {
      const key = `${kind}${x},${y}`;
      let r = this.heatEls.get(key);
      if (!r) {
        const m = this.m;
        r = kind === "X"
          ? this.el("rect", {x: this.tileX(x), y: this.tileY(y) - m, width: P, height: 2 * m, class: "sv-vpr-chan"}, this.gHeat)
          : this.el("rect", {x: this.tileX(x) + P - m, y: this.tileY(y), width: 2 * m, height: P, class: "sv-vpr-chan"}, this.gHeat);
        this.heatEls.set(key, r);
      }
      return r;
    }

    draw(i) {
      const step = this.data.steps[i];
      if (step.vpr && step.vpr.timing) return this.drawTiming(step.vpr.timing.upto);
      const snap = step.vpr && step.vpr.snap !== null && step.vpr.snap !== undefined ? this.v.snapshots[step.vpr.snap] : null;

      // Heat: how many of a channel's tracks are taken; red where some wire carries 2+ nets
      const seen = new Set();
      this.gOver.replaceChildren();
      if (snap) {
        for (const kind of ["x", "y"]) {
          const width = this.v.widths[kind];
          for (const [x, y, n, over] of snap.heat[kind]) {
            const r = this.heatRect(kind.toUpperCase(), x, y);
            seen.add(r);
            // Fullness in a calm blue; channels with overused wires in red, stronger the more there are
            r.style.fillOpacity = over > 0 ? String(Math.min(0.85, 0.35 + 0.12 * over)) : String(Math.min(0.5, 0.05 + 0.5 * n / width));
            r.classList.toggle("sv-vpr-chan-over", over > 0);
          }
        }
      }
      for (const r of this.heatEls.values()) if (!seen.has(r)) r.style.fillOpacity = "0";

      // Routing trees of the followed nets
      this.gNets.replaceChildren();
      if (!snap) return;
      for (const name of this.v.follow) {
        const t = snap.trees[name];
        const color = this.paint(this.data.colors[name]);
        const segs = t.w.map(w => this.wire(w));
        let d = "";
        segs.forEach(([a, b], k) => { if (t.w[k][0] === "X" || t.w[k][0] === "Y") d += `M${a.x},${a.y} L${b.x},${b.y} `; });
        // Links between parent and child: from the closest point on the parent to the child's nearest end
        for (const [p, c] of t.l) {
          const [a, b] = segs[p], [c1, c2] = segs[c];
          const target = closest(a, b, c1) <= closest(a, b, c2) ? c1 : c2;
          const from = project(a, b, target);
          d += `M${from.x},${from.y} L${target.x},${target.y} `;
        }
        t.w.forEach((w, k) => {
          if (w[6] && (w[0] === "X" || w[0] === "Y")) {
            const [a, b] = segs[k];
            this.el("line", {x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: "sv-vpr-over"}, this.gOver);
          }
        });
        const g = this.el("g", {class: "sv-vpr-net"}, this.gNets);
        this.el("path", {d, class: "sv-vpr-casing"}, g);   // light outline so routes stand out on the heat map
        const path = this.el("path", {d, class: "sv-vpr-route"}, g);
        path.style.stroke = color;
        if (t.s) {
          const s = this.el("rect", {x: this.tileX(t.s[0]) + 4, y: this.tileY(t.s[1]) + 4, width: P - 8, height: P - 8, rx: 2, class: "sv-vpr-src"}, g);
          s.style.fill = color;
        }
        for (const [x, y] of t.t) {
          const c = this.el("circle", {cx: this.tileX(x) + P / 2, cy: this.tileY(y) + P / 2, r: P / 2 - 5, class: "sv-vpr-sink"}, g);
          c.style.stroke = color;
        }
        const title = this.el("title", {}, g);
        title.textContent = name;
      }
    }
  }

  // Timing view: the final routing's heat map faintly, then the critical path hop by hop
  VprView.prototype.drawTiming = function (upto) {
    if (!this.timingReady) {
      this.timingReady = true;
      this.svg.classList.add("sv-vpr-timing");
      const snaps = this.v.snapshots || [];
      const last = snaps[snaps.length - 1];
      if (last) {
        for (const kind of ["x", "y"]) {
          for (const [x, y, n] of last.heat[kind]) {
            this.heatRect(kind.toUpperCase(), x, y).style.fillOpacity = String(Math.min(0.35, 0.04 + 0.35 * n / this.v.widths[kind]));
          }
        }
      }
      this.gPath = this.el("g", {class: "sv-vpr-path"}, this.svg);
    }
    this.gPath.replaceChildren();
    this.gOver.replaceChildren();
    this.gNets.replaceChildren();
    const groups = this.data.timingGroups;
    const labels = [];
    const center = t => ({x: this.tileX(t[0]) + 11, y: this.tileY(t[1]) + 11});
    groups.forEach((g, k) => {
      if (k > upto) return;
      const state = k === upto ? " sv-tp-now" : "";
      const tiles = g.kind === "logic" ? [g.at] : g.kind === "chain" ? g.tiles : [];
      for (const t of tiles) {
        if (!t) continue;
        this.el("rect", {x: this.tileX(t[0]) + 2, y: this.tileY(t[1]) + 2, width: 18, height: 18, rx: 3, class: "sv-tp-block" + state}, this.gPath);
      }
      if (g.kind === "chain" && g.tiles.length > 1) {
        const a = center(g.tiles[0]), b = center(g.tiles[g.tiles.length - 1]);
        this.el("line", {x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: "sv-tp-chain" + state}, this.gPath);
      }
      if (g.kind === "route" || g.kind === "dedicated") {
        let d = "";
        if (g.wires && g.wires.length) {
          // Chain the wires in order: pin -> wire -> wire ... -> pin, each joined at the nearest points
          let prev = center(g.from);
          for (const w of g.wires) {
            const [a, b] = this.wire(w);
            const enter = Math.hypot(a.x - prev.x, a.y - prev.y) <= Math.hypot(b.x - prev.x, b.y - prev.y) ? [a, b] : [b, a];
            const near = w[0] === "X" || w[0] === "Y" ? project(a, b, prev) : enter[0];
            d += `M${prev.x},${prev.y} L${near.x},${near.y} `;
            if (w[0] === "X" || w[0] === "Y") { d += `L${enter[1].x},${enter[1].y} `; prev = enter[1]; } else prev = near;
          }
          const end = center(g.to);
          d += `M${prev.x},${prev.y} L${end.x},${end.y}`;
        } else {
          const a = center(g.from), b = center(g.to);
          d = `M${a.x},${a.y} L${b.x},${b.y}`;
        }
        this.el("path", {d, class: "sv-tp-casing"}, this.gPath);
        this.el("path", {d, class: "sv-tp-route" + (g.wires ? "" : " sv-tp-straight") + state}, this.gPath);
      }
      if (g.kind !== "route" && g.kind !== "dedicated") labels.push([center(tiles[0] || [0, 0]), k + 1, state]);
    });
    // Block numbers on top of every line, so they stay readable
    for (const [c, n, state] of labels) {
      this.el("circle", {cx: c.x, cy: c.y, r: 6.5, class: "sv-tp-dot" + state}, this.gPath);
      this.el("text", {x: c.x, y: c.y, dy: "0.35em", "text-anchor": "middle", class: "sv-tp-label" + state}, this.gPath).textContent = String(n);
    }
  };

  // Colours for common FPGA block types; anything else gets a palette colour.
  // A spec can override them: "tileColors": {"DSP": "#e67e22"}
  function typeColor(name, index) {
    const n = String(name).toLowerCase();
    if (n.includes("io") || n.includes("pad")) return "teal";
    if (n.includes("clb") || n.includes("lab") || n.includes("slice")) return "grey";
    if (n.includes("bram") || n.includes("ram") || n.includes("mem") || n.includes("m9k") || n.includes("m144k")) return "purple";
    if (n.includes("dsp") || n.includes("mult") || n.includes("mul")) return "orange";
    return ["blue", "pink", "green", "yellow"][index % 4];
  }

  function closest(a, b, p) {
    const q = project(a, b, p);
    return Math.hypot(q.x - p.x, q.y - p.y);
  }
  function project(a, b, p) {
    const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
    if (!len2) return {x: a.x, y: a.y};
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
    return {x: a.x + t * dx, y: a.y + t * dy};
  }

  window.StepViz = Object.assign(window.StepViz || {}, {VprView});
})();
