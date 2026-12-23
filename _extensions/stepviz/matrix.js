/*
 * Matrix view for stepviz: one or more matrices side by side, driven by steps.
 *
 * Spec ("kind": "matrix"):
 *   matrices: [{id, title, rowLabels, colLabels, values: [[...], ...], op}]
 *       values: starting contents ("" for an empty cell); op: text drawn after the matrix ("×", "=")
 *   steps: [{
 *     heading, sub, panel,
 *     set:    {A: {"r,c": value}},        // value changes, kept for later steps
 *     cells:  {A: {"r,c": "current"}},    // cell states for this step only:
 *                                          //   current, dep, chosen, path, good, bad, muted
 *     rows:   {A: [r]}, cols: {B: [c]},    // highlighted bands for this step only
 *     arrows: [{from: ["A", r, c], to: ["A", r, c], color, style: "solid" | "dashed"}]
 *   }]
 */
(function () {
  "use strict";

  const CELL = 46, LABEL = 26, TITLE = 26, GAP = 26, OP = 44, BAR_H = 120;

  class MatrixView {
    constructor(svg, data, options = {}) {
      this.svg = svg;
      this.data = data;
      this.onHover = options.onHover;
      this.onClick = options.onClick;
      this.el = window.StepViz.svgEl;
      this.precomputeValues();
      this.layout();
    }

    // Values at step i = starting values + every "set" up to and including step i
    precomputeValues() {
      const current = {};
      for (const m of this.data.matrices) current[m.id] = m.values.map(row => row.slice());
      this.valuesAt = this.data.steps.map(step => {
        for (const [id, changes] of Object.entries(step.set || {})) {
          for (const [key, v] of Object.entries(changes)) {
            const [r, c] = key.split(",").map(Number);
            current[id][r][c] = v;
          }
        }
        const snapshot = {};
        for (const [id, rows] of Object.entries(current)) snapshot[id] = rows.map(row => row.slice());
        return snapshot;
      });
    }

    layout() {
      const el = this.el, svg = this.svg;
      const defs = el("defs", {}, svg);
      this.defs = defs;
      this.markerId = "sv-marr-" + Math.random().toString(36).slice(2, 8);
      const gBands = el("g", {class: "sv-bands"}, svg);
      const gBars = el("g", {class: "sv-bars"}, svg);
      this.bars = {};
      const gCells = el("g", {class: "sv-cells"}, svg);
      this.gArrows = el("g", {class: "sv-arrows"}, svg);

      this.cells = {};
      this.bands = {};
      this.origin = {};
      let x = 4;
      let maxH = 0;
      for (const m of this.data.matrices) {
        const rows = m.values.length, cols = m.values[0].length;
        const hasRowLabels = !!m.rowLabels, hasColLabels = !!m.colLabels;
        const ox = x + (hasRowLabels ? LABEL : 0);
        // "bars": true draws a bar above each cell of the first row (arrays, sorting)
        const barSpace = m.bars ? BAR_H + 8 : 0;
        const oy = TITLE + barSpace + (hasColLabels ? LABEL : 0);
        if (m.bars) {
          const all = this.valuesAt.flatMap(v => v[m.id][0]).concat(m.values[0]).map(Number).filter(Number.isFinite);
          const max = Math.max(1, ...all);
          for (let c = 0; c < cols; c++) {
            const bar = el("rect", {
              x: ox + c * CELL + 7, y: TITLE, width: CELL - 14, height: BAR_H, rx: 3, class: "sv-bar",
            }, gBars);
            this.bars[`${m.id}:${c}`] = {bar, max};
          }
        }
        this.origin[m.id] = {x: ox, y: oy};

        if (m.title) {
          const t = el("text", {x: ox + cols * CELL / 2, y: 16, class: "sv-mtitle", "text-anchor": "middle"}, gCells);
          t.textContent = m.title;
        }
        this.bands[m.id] = {rows: [], cols: []};
        for (let r = 0; r < rows; r++) {
          this.bands[m.id].rows.push(el("rect", {
            x: ox - 3, y: oy + r * CELL - 3, width: cols * CELL + 6, height: CELL + 6, rx: 6, class: "sv-band",
          }, gBands));
          if (hasRowLabels) {
            el("text", {x: ox - 8, y: oy + r * CELL + CELL / 2, dy: "0.35em", "text-anchor": "end", class: "sv-mlabel"}, gCells)
              .textContent = m.rowLabels[r];
          }
        }
        for (let c = 0; c < cols; c++) {
          this.bands[m.id].cols.push(el("rect", {
            x: ox + c * CELL - 3, y: oy - 3, width: CELL + 6, height: rows * CELL + 6, rx: 6, class: "sv-band",
          }, gBands));
          if (hasColLabels) {
            el("text", {x: ox + c * CELL + CELL / 2, y: oy - 9, "text-anchor": "middle", class: "sv-mlabel"}, gCells)
              .textContent = m.colLabels[c];
          }
        }
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const g = el("g", {class: "sv-cell", transform: `translate(${ox + c * CELL},${oy + r * CELL})`}, gCells);
            el("rect", {x: 1, y: 1, width: CELL - 2, height: CELL - 2, rx: 4}, g);
            const text = el("text", {x: CELL / 2, y: CELL / 2, dy: "0.35em", "text-anchor": "middle"}, g);
            this.cells[`${m.id}:${r},${c}`] = {g, text, value: undefined};
            if (this.onClick) g.addEventListener("click", (e) => this.onClick(m.id, r, c, e));
            if (this.onHover) {
              g.addEventListener("mouseenter", () => { g.classList.add("sv-cell-hover"); this.onHover(m.id, `${r},${c}`); });
              g.addEventListener("mouseleave", () => { g.classList.remove("sv-cell-hover"); this.onHover(m.id, null); });
            }
          }
        }
        // Bracket lines on both sides, like a printed matrix
        const h = rows * CELL;
        for (const [bx, dir] of [[ox - 4, 1], [ox + cols * CELL + 4, -1]]) {
          el("path", {d: `M${bx + dir * 7},${oy - 2} h${-dir * 7} v${h + 4} h${dir * 7}`, class: "sv-bracket"}, gCells);
        }
        x = ox + cols * CELL + GAP;
        maxH = Math.max(maxH, oy + h);
        if (m.op) {
          el("text", {x: x + OP / 2 - GAP / 2, y: oy + h / 2, dy: "0.35em", "text-anchor": "middle", class: "sv-op"}, gCells)
            .textContent = m.op;
          x += OP;
        }
      }
      const W = x - GAP + 8;
      this.svg.setAttribute("viewBox", `0 0 ${W} ${maxH + 8}`);
      // Don't blow small matrices up to the full column width
      this.svg.style.maxWidth = `${Math.round(W * 1.15)}px`;
    }

    center(id, r, c) {
      const o = this.origin[id];
      return {x: o.x + c * CELL + CELL / 2, y: o.y + r * CELL + CELL / 2};
    }

    marker(color) {
      const id = `${this.markerId}-${window.StepViz.colorKey(color)}`;
      if (!this.svg.querySelector(`#${CSS.escape(id)}`)) {
        const m = this.el("marker", {
          id, viewBox: "0 0 10 10", refX: 8, refY: 5, markerWidth: 5, markerHeight: 5, orient: "auto-start-reverse",
        }, this.defs);
        this.el("path", {d: "M0,0 L10,5 L0,10 z"}, m).style.fill = window.StepViz.paint(color);
      }
      return `url(#${id})`;
    }

    draw(i) {
      const step = this.data.steps[i];
      const values = this.valuesAt[i];

      for (const [key, cell] of Object.entries(this.cells)) {
        const [id, rc] = key.split(":");
        const [r, c] = rc.split(",").map(Number);
        const v = values[id][r][c];
        const shown = v === null || v === undefined ? "" : String(v);
        if (cell.value !== shown) {
          const changed = cell.value !== undefined;
          cell.text.textContent = shown;
          cell.value = shown;
          if (changed) {
            cell.g.classList.remove("sv-pop");
            void cell.g.getBoundingClientRect();
            cell.g.classList.add("sv-pop");
          }
        }
        const state = ((step.cells || {})[id] || {})[rc];
        cell.g.setAttribute("class", "sv-cell" + (state ? ` sv-cell-${state}` : "") +
          (cell.g.classList.contains("sv-pop") ? " sv-pop" : "") +
          (cell.g.classList.contains("sv-cell-hover") ? " sv-cell-hover" : ""));
      }

      for (const [k, {bar, max}] of Object.entries(this.bars)) {
        const [id, c] = k.split(":");
        const v = Number(values[id][0][c]);
        bar.style.transform = `scaleY(${Number.isFinite(v) ? Math.max(0.02, v / max) : 0})`;
        const state = ((step.cells || {})[id] || {})[`0,${c}`];
        bar.setAttribute("class", "sv-bar" + (state ? ` sv-bar-${state}` : ""));
      }

      for (const [id, bands] of Object.entries(this.bands)) {
        const rows = new Set(((step.rows || {})[id]) || []);
        const cols = new Set(((step.cols || {})[id]) || []);
        bands.rows.forEach((b, r) => b.classList.toggle("sv-band-on", rows.has(r)));
        bands.cols.forEach((b, c) => b.classList.toggle("sv-band-on", cols.has(c)));
      }

      this.gArrows.replaceChildren();
      for (const a of step.arrows || []) {
        const p = this.center(...a.from), q = this.center(...a.to);
        const dx = q.x - p.x, dy = q.y - p.y, len = Math.hypot(dx, dy);
        const ux = dx / len, uy = dy / len, cut = 13;
        const color = a.color || "blue";
        // Arrows longer than one cell bend sideways so they don't run across the cells in between
        const x1 = p.x + ux * cut, y1 = p.y + uy * cut, x2 = q.x - ux * cut, y2 = q.y - uy * cut;
        const bend = len > CELL * 1.5 ? Math.min(len * 0.22, 40) : (Math.abs(dy) < 1 ? 16 : 0);
        const cx = (x1 + x2) / 2 + uy * bend, cy = (y1 + y2) / 2 - ux * bend;
        const line = this.el("path", {
          d: `M${x1},${y1} Q${cx},${cy} ${x2},${y2}`,
          class: `sv-marrow sv-marrow-${a.style || "solid"}`, "marker-end": this.marker(color),
        }, this.gArrows);
        line.style.stroke = window.StepViz.paint(color);
        if ((a.style || "solid") === "solid") {
          const L = line.getTotalLength();
          line.style.strokeDasharray = `${L}`;
          line.style.strokeDashoffset = `${L}`;
          line.getBoundingClientRect();
          line.style.transition = "stroke-dashoffset 0.45s ease-out";
          line.style.strokeDashoffset = "0";
        }
      }
    }
  }

  window.StepViz = Object.assign(window.StepViz || {}, {MatrixView});
})();
