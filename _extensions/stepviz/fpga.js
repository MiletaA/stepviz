/*
 * FPGA view for stepviz: an island-style FPGA with logic blocks, routing channels, switch boxes
 * and the routes of each net drawn on the actual tracks.
 *
 * data.fpga: {grid, tracks, nets: [{name, source: [x, y], sink: [x, y], color}]}
 * step.fpga: {
 *   routes:    [{net, path: [routing-resource ids], current}]   // "X:x,j,t" / "Y:i,y,t" wires, "O:x,y" / "I:x,y" pins
 *   occupancy: {wireId: nets using it}                          // 2+ is drawn as congestion
 *   explored:  [wireIds], exploredNet                           // wires a search looked at
 * }
 */
(function () {
  "use strict";

  const P = 96, PAD = 30;

  class FpgaView {
    constructor(svg, data) {
      this.svg = svg;
      this.data = data;
      this.el = window.StepViz.svgEl;
      this.paint = window.StepViz.paint;
      const {grid: N, tracks: W} = data.fpga;
      this.N = N;
      this.W = W;
      this.gap = Math.min(9, 40 / W);
      this.sb = (W * this.gap) / 2 + 5;
      this.prevKeys = new Set();
      this.layout();
    }

    // Corner (i, j) of the channel grid in pixels; y grows upwards in FPGA coordinates
    corner(i, j) {
      return {x: PAD + i * P, y: PAD + (this.N - j) * P};
    }

    trackOffset(t) {
      return (t - (this.W - 1) / 2) * this.gap;
    }

    // Both ends of a wire segment in pixels
    wireEnds(id) {
      const [kind, rest] = id.split(":");
      const [a, b, t] = rest.split(",").map(Number);
      const o = this.trackOffset(t);
      if (kind === "X") {
        const p = this.corner(a - 1, b), q = this.corner(a, b);
        return [{x: p.x + this.sb, y: p.y + o}, {x: q.x - this.sb, y: q.y + o}];
      }
      const p = this.corner(a, b - 1), q = this.corner(a, b);
      return [{x: p.x + o, y: p.y - this.sb}, {x: q.x + o, y: q.y + this.sb}];
    }

    clbCenter(x, y) {
      return {x: PAD + (x - 0.5) * P, y: PAD + (this.N - y + 0.5) * P};
    }

    layout() {
      const el = this.el, svg = this.svg, N = this.N, W = this.W;
      const size = PAD * 2 + N * P;
      svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
      svg.classList.add("sv-fpga");
      this.defs = el("defs", {}, svg);
      this.markerId = "sv-fa-" + Math.random().toString(36).slice(2, 8);

      const gClb = el("g", {class: "sv-fpga-clbs"}, svg);
      const gTracks = el("g", {class: "sv-fpga-tracks"}, svg);
      const gSb = el("g", {class: "sv-fpga-sbs"}, svg);
      this.gExplored = el("g", {class: "sv-fpga-explored"}, svg);
      // Over-used wires: a red halo drawn just under the routes
      this.gOver = el("g", {class: "sv-fpga-over"}, svg);
      this.gRoutes = el("g", {class: "sv-fpga-routes"}, svg);
      const gPins = el("g", {class: "sv-fpga-pins"}, svg);

      const half = P * 0.27;
      for (let x = 1; x <= N; x++) {
        for (let y = 1; y <= N; y++) {
          const c = this.clbCenter(x, y);
          el("rect", {x: c.x - half, y: c.y - half, width: half * 2, height: half * 2, rx: 4, class: "sv-clb"}, gClb);
          el("text", {x: c.x, y: c.y + half - 6, "text-anchor": "middle", class: "sv-clb-label"}, gClb).textContent = `${x},${y}`;
        }
      }
      this.wireEls = {};
      for (let j = 0; j <= N; j++) for (let x = 1; x <= N; x++) for (let t = 0; t < W; t++) this.addWire(`X:${x},${j},${t}`, gTracks);
      for (let i = 0; i <= N; i++) for (let y = 1; y <= N; y++) for (let t = 0; t < W; t++) this.addWire(`Y:${i},${y},${t}`, gTracks);
      for (let i = 0; i <= N; i++) {
        for (let j = 0; j <= N; j++) {
          const c = this.corner(i, j);
          el("rect", {x: c.x - this.sb, y: c.y - this.sb, width: this.sb * 2, height: this.sb * 2, rx: 2, class: "sv-sb"}, gSb);
        }
      }
      // Net endpoints: a filled dot at the source CLB, a ring at the sink, with the net's name
      this.data.fpga.nets.forEach((n, k) => {
        const color = this.paint(n.color);
        const s = this.clbCenter(...n.source), d = this.clbCenter(...n.sink);
        const dx = (k % 3 - 1) * 12, dy = (Math.floor(k / 3) % 2) * 12 - 6;
        el("circle", {cx: s.x + dx, cy: s.y + dy - 6, r: 7, class: "sv-pin-src"}, gPins).style.fill = color;
        el("text", {x: s.x + dx, y: s.y + dy - 6, dy: "0.35em", "text-anchor": "middle", class: "sv-pin-label"}, gPins).textContent = n.name;
        el("circle", {cx: d.x + dx, cy: d.y + dy - 6, r: 7, class: "sv-pin-sink"}, gPins).style.stroke = color;
        el("text", {x: d.x + dx, y: d.y + dy - 6, dy: "0.35em", "text-anchor": "middle", class: "sv-pin-label sv-pin-label-sink"}, gPins).textContent = n.name;
        n._pinOffset = {dx, dy: dy - 6};
      });
    }

    addWire(id, parent) {
      const [p, q] = this.wireEnds(id);
      this.wireEls[id] = this.el("line", {x1: p.x, y1: p.y, x2: q.x, y2: q.y, class: "sv-wire"}, parent);
    }

    marker(color) {
      const id = `${this.markerId}-${window.StepViz.colorKey(color)}`;
      if (!this.svg.querySelector(`#${CSS.escape(id)}`)) {
        const m = this.el("marker", {id, viewBox: "0 0 10 10", refX: 7, refY: 5, markerWidth: 4, markerHeight: 4, orient: "auto"}, this.defs);
        this.el("path", {d: "M0,0 L10,5 L0,10 z"}, m).style.fill = this.paint(color);
      }
      return `url(#${id})`;
    }

    // Pixel polyline of a route: source pin -> wires (each entered at its nearer end) -> sink pin
    routePoints(netIndex, path) {
      const net = this.data.fpga.nets[netIndex];
      const off = net._pinOffset || {dx: 0, dy: 0};
      const s = this.clbCenter(...net.source), d = this.clbCenter(...net.sink);
      const pts = [{x: s.x + off.dx, y: s.y + off.dy}];
      // Each net sits slightly to one side of the wire, so nets sharing a wire are both visible
      const count = this.data.fpga.nets.length;
      const shift = (netIndex - (count - 1) / 2) * Math.min(1.6, this.gap / count);
      for (const id of path) {
        if (!(id[0] === "X" || id[0] === "Y")) continue;
        const [a, b] = this.wireEnds(id).map(p => id[0] === "X" ? {x: p.x, y: p.y + shift} : {x: p.x + shift, y: p.y});
        const last = pts[pts.length - 1];
        const da = Math.hypot(a.x - last.x, a.y - last.y), db = Math.hypot(b.x - last.x, b.y - last.y);
        pts.push(...(da <= db ? [a, b] : [b, a]));
      }
      pts.push({x: d.x + off.dx, y: d.y + off.dy});
      return pts;
    }

    draw(i) {
      const step = this.data.steps[i];
      const f = step.fpga || {};
      const occupancy = f.occupancy || {};

      for (const [id, line] of Object.entries(this.wireEls)) {
        const o = occupancy[id] || 0;
        line.setAttribute("class", "sv-wire" + (o > 1 ? " sv-wire-over" : o === 1 ? " sv-wire-used" : ""));
      }

      this.gExplored.replaceChildren();
      if (f.explored) {
        const color = this.paint(this.data.fpga.nets[f.exploredNet].color);
        for (const id of f.explored) {
          const [p, q] = this.wireEnds(id);
          this.el("line", {x1: p.x, y1: p.y, x2: q.x, y2: q.y, class: "sv-wire-explored"}, this.gExplored).style.stroke = color;
        }
      }

      this.gRoutes.replaceChildren();
      const keys = new Set();
      for (const r of f.routes || []) {
        const net = this.data.fpga.nets[r.net];
        const key = `${r.net}|${r.path.join(">")}`;
        keys.add(key);
        const pts = this.routePoints(r.net, r.path);
        const path = this.el("path", {
          d: "M" + pts.map(p => `${p.x},${p.y}`).join(" L"),
          class: "sv-fpga-route" + (r.current ? " sv-fpga-route-current" : ""),
          "marker-end": this.marker(net.color),
        }, this.gRoutes);
        path.style.stroke = this.paint(net.color);
        if (!this.prevKeys.has(key)) {
          const len = path.getTotalLength();
          path.style.strokeDasharray = `${len}`;
          path.style.strokeDashoffset = `${len}`;
          path.getBoundingClientRect();
          path.style.transition = "stroke-dashoffset 0.9s ease-in-out";
          path.style.strokeDashoffset = "0";
        }
      }
      this.prevKeys = keys;

      // Red halo behind over-used wires, so congestion shows around the overlapping nets
      this.gOver.replaceChildren();
      for (const [id, o] of Object.entries(occupancy)) {
        if (o < 2 || !this.wireEls[id]) continue;
        const [p, q] = this.wireEnds(id);
        this.el("line", {x1: p.x, y1: p.y, x2: q.x, y2: q.y, class: "sv-wire-over-top"}, this.gOver);
      }
    }
  }

  window.StepViz = Object.assign(window.StepViz || {}, {FpgaView});
})();
