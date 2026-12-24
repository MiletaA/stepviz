/*
 * stepviz: click-through, animated visualizations for computer-science explanations.
 *
 * A visualization is a graph plus a list of steps. Each step says which routes to draw,
 * which nodes to mark and what to show in the side panel (text with $LaTeX$).
 * Steps are either written by hand in the JSON spec ("steps": [...]) or produced by a
 * generator that runs a real algorithm ("generator": "pathfinder").
 *
 * Works in normal pages (Back/Next buttons, arrow keys, click on the graph) and in
 * Quarto revealjs slides (every slide click advances one step).
 */
(function () {
  "use strict";

  const SVG = "http://www.w3.org/2000/svg";
  const NODE_R = 17;
  const generators = {};

  function el(tag, attrs, parent) {
    const node = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined) node.setAttribute(k, v);
    if (parent) parent.appendChild(node);
    return node;
  }

  function html(tag, className, parent) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (parent) parent.appendChild(node);
    return node;
  }

  // "$...$" inline and "$$...$$" display math through KaTeX; everything else is trusted HTML
  // from the author's own spec.
  function renderMath(text) {
    if (!window.katex) return text;
    const render = (tex, display) => {
      try {
        return window.katex.renderToString(tex, {displayMode: display, throwOnError: false});
      } catch (e) {
        return tex;
      }
    };
    return text
      .replace(/\$\$([\s\S]+?)\$\$/g, (_, tex) => render(tex, true))
      .replace(/\$([^$]+?)\$/g, (_, tex) => render(tex, false));
  }

  // Named colours resolve to CSS variables, so themes and dark mode can change them.
  // The default hex values map to the same names, so older specs follow the theme too.
  const PALETTE = {
    red: "#c0392b", blue: "#1e88e5", green: "#16a05d", orange: "#eb811b", grey: "#8a979b",
    purple: "#8e44ad", teal: "#0f9b8e", pink: "#d81b60", yellow: "#f2b705",
  };
  const HEX_TO_NAME = Object.fromEntries(Object.entries(PALETTE).map(([k, v]) => [v, k]));
  function paint(color) {
    if (!color) return "var(--sv-c-blue)";
    const c = String(color).toLowerCase().replace("gray", "grey");
    const name = PALETTE[c] ? c : HEX_TO_NAME[c];
    return name ? `var(--sv-c-${name})` : color;
  }
  const colorKey = color => String(color || "blue").replace(/[^a-z0-9]/gi, "");

  // spec.theme: {palette: {red: "#..."}, accent, good, bad, ink, background, font}
  function applyTheme(container, theme) {
    if (!theme) return;
    const set = (name, value) => value && container.style.setProperty(name, value);
    for (const [name, value] of Object.entries(theme.palette || {})) set(`--sv-c-${name}`, value);
    set("--sv-accent", theme.accent);
    set("--sv-good", theme.good);
    set("--sv-bad", theme.bad);
    set("--sv-ink", theme.ink);
    set("--sv-bg", theme.background);
    if (theme.font) container.style.fontFamily = theme.font;
  }

  // "S_1" -> S with subscript 1
  function nodeLabel(textEl, label) {
    const [base, sub] = String(label).split("_");
    textEl.appendChild(document.createTextNode(base));
    if (sub) {
      const t = el("tspan", {"baseline-shift": "sub", "font-size": "70%"}, textEl);
      t.textContent = sub;
    }
  }

  class StepViz {
    constructor(container, spec, options = {}) {
      this.container = container;
      container._stepviz = this;
      this.spec = spec;
      this.original = options.original || spec;
      this.tryOpen = !!options.tryOpen;
      this.data = buildData(spec);
      applyTheme(container, spec.theme || this.data.theme);
      this.index = 0;
      this.prevRouteKeys = new Set();
      this.inSlides = !!container.closest(".reveal .slides");
      // A spec can have a graph, matrices, or both (drawn side by side and kept in sync)
      this.hasGraph = !!this.data.graph;
      this.hasMatrix = !!this.data.matrices;
      this.hasFpga = !!this.data.fpga;
      this.hasVpr = !!this.data.vpr;
      // Layout: the shortcode's attributes win, then the spec, then the defaults
      const opt = (attr, key, fallback) => container.dataset[attr] ?? (spec[key] === undefined ? fallback : String(spec[key]));
      this.layoutMode = opt("layout", "layout", "side");                  // side | stacked | drawing
      this.codePosition = opt("codePosition", "codePosition", "text"); // text | right | below
      this.showText = this.layoutMode !== "drawing" && opt("text", "showText", "true") !== "false";
      // The side panel holds either code (numbered, highlighted lines) or free text (data.aside)
      this.hasAside = !!this.data.code || !!this.data.aside;
      this.showCode = this.layoutMode !== "drawing" && this.hasAside && opt("code", "showCode", "true") !== "false";
      this.build();
      if (this.hasFpga) this.fpgaView = new window.StepViz.FpgaView(this.svg, this.data);
      if (this.hasVpr) this.vprView = new window.StepViz.VprView(this.svg, this.data);
      if (this.hasMatrix) {
        this.matrixView = new window.StepViz.MatrixView(this.matrixSvg, this.data, {
          onHover: (id, rc) => this.cellHover(id, rc),
          onClick: (id, r, c, e) => { if (this.trying()) { e.stopPropagation(); this.editCell(id, r, c); } },
        });
      }
      if (this.hasGraph) {
        // Edges may be written as {from, to, label} or as [from, to, label]
        this.data.graph.edges = this.data.graph.edges.map(e =>
          Array.isArray(e) ? {from: e[0], to: e[1], label: e[2]} : e);
        this.directed = this.data.graph.directed !== false;
        this.layout();
        this.drawGraph();
      }
      this.show(Math.min(options.startIndex || 0, this.data.steps.length - 1));
      container.dataset.steps = this.data.steps.length;
      if (this.inSlides) this.attachToReveal();
    }

    build() {
      const c = this.container;
      c.classList.toggle("stepviz-slides", this.inSlides);
      if (!this.inSlides) {
        const t = html("div", "sv-title", c);
        t.innerHTML = renderMath(this.data.title || "");
        t.dataset.edit = "title";
        if (!this.data.title) t.classList.add("sv-empty-edit");
      }
      const header = html("div", "sv-header", c);
      (this.data.header || []).forEach(item => {
        const h = html("span", "sv-header-item", header);
        h.innerHTML = renderMath(item);
        h.dataset.edit = "header";
      });
      if (!(this.data.header || []).length) {
        // Hidden until edit mode, where it offers to add a header
        header.classList.add("sv-empty-edit");
        const h = html("span", "sv-header-item", header);
        h.textContent = "+ add formulas or text above the drawing";
        h.dataset.edit = "header";
      }
      const combo = this.hasGraph && this.hasMatrix;
      const kind = combo ? " sv-body-combo" : this.hasMatrix ? " sv-body-matrix" : this.hasFpga || this.hasVpr ? " sv-body-fpga" : "";
      // Columns: drawing | text (| code). "stacked" puts everything under the drawing,
      // "drawing" shows the drawing alone; the code can sit under the text, in its own column, or below.
      const codeCol = this.showCode && this.codePosition === "right" && this.layoutMode === "side";
      const cols = this.layoutMode !== "side" || combo ? "" : codeCol ? (this.showText ? " sv-cols-3" : "") :
        (this.showText || this.showCode ? "" : " sv-cols-1");
      const body = html("div", "sv-body" + kind + cols + (this.layoutMode !== "side" ? " sv-body-stacked" : ""), c);
      const drawings = combo ? html("div", "sv-drawings", body) : body;
      if (this.hasGraph || this.hasFpga || this.hasVpr) this.svg = el("svg", {class: "sv-graph", role: "img"}, drawings);
      if (this.hasMatrix) this.matrixSvg = el("svg", {class: "sv-graph sv-matrix", role: "img"}, drawings);
      if (combo) this.hoverInfo = html("div", "sv-hover-info", body);
      const split = this.showCode && this.showText && combo && this.codePosition === "text";
      const side = html("div", "sv-side" + (split ? " sv-side-split" : ""), body);
      const textCol = split ? html("div", "sv-side-text", side) : side;
      this.stepHeading = html("div", "sv-step-heading", textCol);
      this.panel = html("div", "sv-panel", textCol);
      this.panel.setAttribute("aria-live", "polite");
      if (!this.showText) { this.stepHeading.classList.add("sv-hidden"); this.panel.classList.add("sv-hidden"); }
      if (!this.showText && !(this.showCode && this.codePosition === "text")) side.classList.add("sv-hidden");
      if (this.showCode) {
        const host = this.codePosition === "right" && this.layoutMode === "side" && !combo ? html("div", "sv-side sv-code-col", body)
          : this.codePosition === "below" ? html("div", "sv-code-below", c) : side;
        const box = html("div", "sv-code-box", host);
        const title = this.data.aside ? this.data.aside.title : this.data.codeTitle;
        const titleEl = html("div", "sv-code-title", box);
        titleEl.innerHTML = renderMath(title || "");
        titleEl.dataset.edit = this.data.aside ? "asideTitle" : "codeTitle";
        if (!title) titleEl.classList.add("sv-empty-edit");
        if (this.data.aside) {
          this.asideEl = html("div", "sv-aside-text", box);
          this.asideEl.dataset.edit = "aside";
        } else {
          this.codeEl = html("pre", "sv-code", box);
          this.codeEl.dataset.edit = "code";
          this.codeLines = this.data.code.map((line, k) => {
            const row = html("div", "sv-code-line", this.codeEl);
            html("span", "sv-code-no", row).textContent = k + 1;
            html("span", "sv-code-text", row).textContent = line;
            return row;
          });
        }
      }

      if (!this.inSlides) {
        const controls = html("div", "sv-controls", c);
        this.backButton = html("button", "sv-btn", controls);
        this.backButton.textContent = "◀ Back";
        this.nextButton = html("button", "sv-btn sv-btn-primary", controls);
        this.nextButton.textContent = "Next ▶";
        this.playButton = html("button", "sv-btn sv-btn-play", controls);
        this.speedSelect = html("select", "sv-speed", controls);
        this.speedSelect.innerHTML = '<option value="0.5">0.5×</option><option value="1" selected>1×</option><option value="2">2×</option><option value="4">4×</option>';
        this.speedSelect.title = "Playback speed";
        this.slider = html("input", "sv-slider", controls);
        Object.assign(this.slider, {type: "range", min: 0, max: this.data.steps.length - 1, value: 0});
        this.counter = html("span", "sv-counter", controls);
        const restart = html("button", "sv-btn sv-btn-ghost", controls);
        restart.textContent = "↺ Restart";
        const tryButton = html("button", "sv-btn sv-btn-ghost", controls);
        tryButton.textContent = "✎ Edit";
        tryButton.title = "Edit any text (click it), the layout, the side panel and the input";
        tryButton.onclick = () => this.toggleTry();
        const exportWrap = html("span", "sv-export", controls);
        const exportButton = html("button", "sv-btn sv-btn-ghost", exportWrap);
        exportButton.textContent = "⤓ Export";
        const menu = html("div", "sv-menu", exportWrap);
        const X = () => window.StepViz.Export;
        const items = [
          ["PNG, this step (with text)", () => X().png(this)],
          ["PNG, all steps (.zip)", () => X().pngAll(this)],
          ["SVG, this step (drawing only)", () => X().svg(this)],
          ["SVG, all steps (.zip)", () => X().svgAll(this)],
          ["GIF animation, all steps", () => X().gif(this)],
          ["PDF, all steps (print dialog)", () => X().pdf(this)],
          ["JSON spec (with your edits and notes)", () => X().json(this)],
        ];
        for (const [text, action] of items) {
          const item = html("button", "sv-menu-item", menu);
          item.textContent = text;
          item.onclick = () => { menu.classList.remove("sv-open"); action(); };
        }
        exportButton.onclick = (e) => { e.stopPropagation(); menu.classList.toggle("sv-open"); };
        if (!c._svMenuClose) {
          c._svMenuClose = true;
          document.addEventListener("click", () => c.querySelectorAll(".sv-menu").forEach(m => m.classList.remove("sv-open")));
        }
        this.buildTryPanel(c);

        this.backButton.onclick = () => this.show(this.index - 1);
        this.nextButton.onclick = () => this.show(this.index + 1);
        this.playButton.onclick = () => this.timer ? this.pause() : this.play();
        this.speedSelect.onchange = () => { if (this.timer) { this.pause(); this.play(); } };
        restart.onclick = () => this.show(0);
        this.slider.oninput = () => this.show(+this.slider.value);
        for (const svg of [this.svg, this.matrixSvg]) {
          if (svg) svg.addEventListener("click", () => { if (!this.trying()) this.show(this.index + 1); });
        }
        // Box-level handlers are attached once and always act on the current instance
        // (the box is rebuilt in place after every edit)
        if (!c._svHandlers) {
          c._svHandlers = true;
          c.addEventListener("keydown", (e) => {
            const v = c._stepviz;
            if (!v || e.target.closest("textarea, input, select")) return;
            if (e.key === "ArrowRight" || e.key === " ") { v.show(v.index + 1); e.preventDefault(); }
            if (e.key === "ArrowLeft") { v.show(v.index - 1); e.preventDefault(); }
            if (e.key === "p" || e.key === "P") { v.timer ? v.pause() : v.play(); e.preventDefault(); }
          });
          c.addEventListener("click", (e) => {
            const v = c._stepviz;
            if (!v || !v.trying()) return;
            const target = e.target.closest("[data-edit]");
            if (!target || !c.contains(target)) return;
            e.preventDefault();
            e.stopPropagation();
            v.editText(target.dataset.edit);
          }, true);
        }
      }
    }

    // Map node grid coordinates onto the SVG viewBox
    layout() {
      const nodes = Object.values(this.data.graph.nodes);
      const xs = nodes.map(n => n.x), ys = nodes.map(n => n.y);
      const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
      // A graph can ask for a bigger canvas and smaller nodes: "graph": {"width": 760, "nodeRadius": 9}
      const g = this.data.graph;
      const W = g.width || 480, H = g.height || 380;
      this.R = g.nodeRadius || NODE_R;
      // Room around the drawing for labels and badges (badges sit to the upper right of a node)
      const pad = Math.max(30, this.R * 2.6) + 14;
      if (this.R < 13) this.svg.classList.add("sv-small-nodes");
      const sx = (W - 2 * pad) / Math.max(1e-9, maxX - minX);
      const sy = (H - 2 * pad) / Math.max(1e-9, maxY - minY);
      this.pos = {};
      // A single row or column is centred instead of stuck to an edge
      const flatX = maxX - minX < 1e-9, flatY = maxY - minY < 1e-9;
      for (const [id, n] of Object.entries(this.data.graph.nodes)) {
        this.pos[id] = {x: flatX ? W / 2 : pad + (n.x - minX) * sx, y: flatY ? H / 2 : pad + (n.y - minY) * sy};
      }
      this.svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    }

    // Segment between two nodes, shortened so it starts and ends at the circle edges
    segment(a, b, endGap = this.R + 3) {
      const p = this.pos[a], q = this.pos[b];
      const dx = q.x - p.x, dy = q.y - p.y, len = Math.hypot(dx, dy);
      const ux = dx / len, uy = dy / len;
      return {
        x1: p.x + ux * this.R, y1: p.y + uy * this.R,
        x2: q.x - ux * endGap, y2: q.y - uy * endGap,
        ux, uy, len,
      };
    }

    drawGraph() {
      const defs = el("defs", {}, this.svg);
      this.markerId = "sv-arrow-" + Math.random().toString(36).slice(2, 8);
      const marker = el("marker", {
        id: this.markerId, viewBox: "0 0 10 10", refX: 9, refY: 5,
        markerWidth: 7, markerHeight: 7, orient: "auto-start-reverse",
      }, defs);
      el("path", {d: "M0,0 L10,5 L0,10 z", class: "sv-arrowhead"}, marker);

      const gEdges = el("g", {class: "sv-edges"}, this.svg);
      this.gRoutes = el("g", {class: "sv-routes"}, this.svg);
      const gLabels = el("g", {class: "sv-edge-labels"}, this.svg);
      const gNodes = el("g", {class: "sv-nodes"}, this.svg);

      // Edges are kept by "from>to" so a step can change their label or look (step.edges)
      this.edgeEls = {};
      for (const e of this.data.graph.edges) {
        const s = this.segment(e.from, e.to);
        const s2 = this.directed ? s : this.segment(e.from, e.to, this.R);
        const line = el("line", {...s2, class: "sv-edge", "marker-end": this.directed ? `url(#${this.markerId})` : null}, gEdges);
        const entry = {line, label: null, text: e.label === undefined ? "" : `(${e.label})`};
        this.edgeEls[`${e.from}>${e.to}`] = entry;
        {
          // Label sits 30% along the edge, pushed to the left of the direction of travel
          const t = 0.3, off = 12;
          const x = s.x1 + (s.x2 - s.x1) * t - s.uy * off;
          const y = s.y1 + (s.y2 - s.y1) * t + s.ux * off;
          const text = el("text", {x, y, class: "sv-edge-label", "text-anchor": "middle", dy: "0.35em"}, gLabels);
          const edgeIndex = this.data.graph.edges.indexOf(e);
          text.addEventListener("click", (ev) => {
            if (!this.trying()) return;
            ev.stopPropagation();
            this.editEdge(edgeIndex);
          });
          text.textContent = entry.text;
          entry.label = text;
        }
      }

      this.nodeEls = {};
      for (const [id, n] of Object.entries(this.data.graph.nodes)) {
        const p = this.pos[id];
        const g = el("g", {class: "sv-node", transform: `translate(${p.x},${p.y})`}, gNodes);
        el("circle", {r: this.R}, g);
        nodeLabel(el("text", {"text-anchor": "middle", dy: "0.35em"}, g), n.label ?? id);
        const badge = el("g", {class: "sv-badge", transform: `translate(${this.R * 0.9},${-this.R * 0.9})`}, g);
        el("rect", {x: -2, y: -9, rx: 8, height: 18, width: 30}, badge);
        el("text", {x: 13, dy: "0.35em", "text-anchor": "middle"}, badge);
        this.nodeEls[id] = g;
      }
    }

    routeKey(r) {
      return `${r.path.join(">")}|${r.color}|${r.style || "solid"}`;
    }

    drawRoutes(step) {
      this.gRoutes.replaceChildren();
      const keys = new Set();
      for (const r of step.routes || []) {
        const key = this.routeKey(r);
        keys.add(key);
        const points = [];
        for (let i = 0; i < r.path.length - 1; i++) {
          const s = this.segment(r.path[i], r.path[i + 1], this.R + 6);
          if (i === 0) points.push([s.x1, s.y1]);
          // Run through the centre of intermediate nodes so the route reads as one stroke
          const q = this.pos[r.path[i + 1]];
          points.push(i === r.path.length - 2 ? [s.x2, s.y2] : [q.x, q.y]);
        }
        const d = "M" + points.map(p => p.join(",")).join(" L");
        const path = el("path", {
          d, class: `sv-route sv-route-${r.style || "solid"}`,
          "marker-end": r.style === "dashed" || r.style === "halo" ? null : `url(#${this.markerId}-${colorKey(r.color)})`,
        }, this.gRoutes);
        path.style.stroke = paint(r.color);
        if (r.style !== "dashed" && r.style !== "halo") this.ensureColoredMarker(r.color);
        if (!r.style || r.style === "solid") {
          if (!this.prevRouteKeys.has(key)) {
            const len = path.getTotalLength();
            path.style.strokeDasharray = `${len}`;
            path.style.strokeDashoffset = `${len}`;
            path.getBoundingClientRect();
            path.style.transition = "stroke-dashoffset 0.8s ease-in-out";
            path.style.strokeDashoffset = "0";
          }
        }
      }
      this.prevRouteKeys = keys;
    }

    ensureColoredMarker(color) {
      const id = `${this.markerId}-${colorKey(color)}`;
      if (this.svg.querySelector(`#${CSS.escape(id)}`)) return;
      const defs = this.svg.querySelector("defs");
      const marker = el("marker", {
        id, viewBox: "0 0 10 10", refX: 7, refY: 5,
        markerWidth: 4, markerHeight: 4, orient: "auto-start-reverse",
      }, defs);
      el("path", {d: "M0,0 L10,5 L0,10 z"}, marker).style.fill = paint(color);
    }

    // step.edges: {"A>B": {"label": "3/5", "state": "full" | "cut" | "down" | "blocked" | "active"}}
    // (for undirected graphs "B>A" works too). Edges not listed keep their normal look.
    drawEdges(step) {
      const changes = step.edges || {};
      for (const [key, entry] of Object.entries(this.edgeEls)) {
        const [a, b] = key.split(">");
        const st = changes[key] || (!this.directed ? changes[`${b}>${a}`] : undefined) || {};
        entry.line.setAttribute("class", "sv-edge" + (st.state ? ` sv-edge-${st.state}` : ""));
        if (entry.label) {
          entry.label.textContent = st.label !== undefined ? String(st.label) : entry.text;
          entry.label.classList.toggle("sv-edge-label-changed", st.label !== undefined);
        }
      }
    }

    drawNodes(step) {
      for (const [id, g] of Object.entries(this.nodeEls)) {
        const state = (step.nodes || {})[id] || {};
        g.classList.toggle("sv-congested", state.state === "congested");
        for (const name of ["active", "current", "visited", "target"]) {
          g.classList.toggle(`sv-${name}`, state.state === name);
        }
        const badge = g.querySelector(".sv-badge");
        badge.classList.toggle("sv-visible", !!state.badge);
        if (state.badge) {
          badge.querySelector("text").textContent = state.badge;
          const w = Math.max(30, String(state.badge).length * 7 + 10);
          badge.querySelector("rect").setAttribute("width", w);
          badge.querySelector("text").setAttribute("x", w / 2 - 2);
        }
      }
    }

    // Autoplay: one step every playDelay ms (spec "playDelay", default 1600), divided by the speed
    play() {
      if (this.index >= this.data.steps.length - 1) this.show(0);
      const delay = (this.data.playDelay || 1600) / +this.speedSelect.value;
      this.timer = setInterval(() => {
        if (this.index >= this.data.steps.length - 1) this.pause();
        else this.show(this.index + 1, true);
      }, delay);
      this.updatePlayButton();
    }

    pause() {
      clearInterval(this.timer);
      this.timer = null;
      this.updatePlayButton();
    }

    updatePlayButton() {
      if (!this.playButton) return;
      this.playButton.textContent = this.timer ? "❚❚ Pause" : "▶ Play";
      this.playButton.classList.toggle("sv-playing", !!this.timer);
    }

    show(i, fromPlayer = false) {
      // Any manual move stops autoplay
      if (!fromPlayer && this.timer) this.pause();
      const steps = this.data.steps;
      i = Math.max(0, Math.min(steps.length - 1, i));
      this.index = i;
      const step = steps[i];
      if (this.matrixView) this.matrixView.draw(i);
      if (this.fpgaView) this.fpgaView.draw(i);
      if (this.vprView) this.vprView.draw(i);
      if (this.hasGraph) {
        this.drawRoutes(step);
        this.drawNodes(step);
        this.drawEdges(step);
      }
      if (this.codeLines) this.highlightCode(step);
      if (this.asideEl) {
        const a = this.data.aside;
        const own = a.steps && (a.steps[String(i + 1)] ?? (i === steps.length - 1 ? a.steps.last : undefined));
        const html2 = renderMarkdown(own ?? a.content ?? "");
        if (this.asideEl.dataset.shown !== html2) {
          this.asideEl.innerHTML = html2;
          this.asideEl.dataset.shown = html2;
          this.asideEl.classList.remove("sv-fade");
          void this.asideEl.offsetWidth;
          this.asideEl.classList.add("sv-fade");
        }
      }
      if (this.refreshAsideEditor) this.refreshAsideEditor();
      if (this.noteText) {
        const notes = this.spec.notes || {};
        const current = notes[String(i + 1)];
        this.noteLabel.textContent = `Note for step ${i + 1}:`;
        this.noteText.value = current === undefined ? "" : [].concat(current).join("\n");
      }
      if (this.hoverInfo) this.hoverInfo.innerHTML = this.hoverHint(step);
      this.stepHeading.innerHTML = renderMath(
        `<span class="sv-step-title" data-edit="heading">${step.heading || ""}</span>` +
        ` <span class="sv-step-sub" data-edit="sub">${step.sub || ""}</span>`);
      const base = step._panelBase ? step._panelBase.length : (step.panel || []).length;
      this.panel.innerHTML = (step.panel || []).map((line, k) =>
        `<div class="sv-line" data-edit="${k < base ? "panel" : "note"}">${renderMath(line)}</div>`).join("") +
        `<div class="sv-line sv-add-line" data-edit="note">+ add your own text to this step</div>`;
      this.panel.classList.remove("sv-fade");
      void this.panel.offsetWidth;
      this.panel.classList.add("sv-fade");
      if (this.counter) {
        this.counter.textContent = `${i + 1} / ${steps.length}`;
        this.slider.value = i;
        this.backButton.disabled = i === 0;
        this.nextButton.disabled = i === steps.length - 1;
        this.updatePlayButton();
      }
    }

    // ---- Try it: edit the input, regenerate --------------------------------------------------

    trying() {
      return this.container.classList.contains("sv-trying");
    }

    buildTryPanel(c) {
      const box = html("div", "sv-try", c);
      html("div", "sv-try-hint", box).innerHTML =
        "Choose the layout, edit the algorithm text, add a note to this step, or change the input below and press <b>Run</b>. " +
        (this.hasGraph ? "You can also click an edge weight in the drawing. " : "") +
        (this.hasMatrix ? "You can also click a value in the drawing. " : "");
      this.tryText = html("textarea", "sv-try-text", box);
      this.tryText.spellcheck = false;
      // Imported VPR data is large: show a placeholder and put the real data back on Run
      const VPR_PLACEHOLDER = "(imported VPR data: not shown here, kept as it is)";
      this.tryText.value = prettyJSON(this.spec.vpr ? {...this.spec, vpr: VPR_PLACEHOLDER} : this.spec);
      this.tryText.rows = Math.min(16, this.tryText.value.split("\n").length + 1);
      // Layout: what to show and where
      const lay = html("div", "sv-try-layout", box);
      const select = (label, key, options, value) => {
        const wrap = html("label", "sv-try-field", lay);
        wrap.append(label + " ");
        const sel = html("select", "sv-speed", wrap);
        for (const [v, text] of options) {
          const o = html("option", "", sel);
          o.value = v; o.textContent = text; o.selected = v === value;
        }
        sel.onchange = () => { const spec = clone(this.spec); spec[key] = sel.value; this.remount(spec); };
      };
      const check = (label, key, value, enabled = true) => {
        const wrap = html("label", "sv-try-field", lay);
        const box2 = html("input", "", wrap);
        box2.type = "checkbox"; box2.checked = value; box2.disabled = !enabled;
        wrap.append(" " + label);
        box2.onchange = () => { const spec = clone(this.spec); spec[key] = box2.checked; this.remount(spec); };
      };
      select("Layout", "layout", [["side", "Drawing + text beside"], ["stacked", "Text below drawing"], ["drawing", "Drawing only"]], this.layoutMode);
      check("Text", "showText", this.layoutMode === "drawing" ? false : this.showText, this.layoutMode !== "drawing");
      check("Side panel", "showCode", this.showCode, this.layoutMode !== "drawing");
      select("Side panel", "codePosition", [["text", "under the text"], ["right", "own column"], ["below", "below everything"]], this.codePosition);

      // The side panel: pseudocode or your own text, editable
      const algo = html("details", "sv-try-algo", box);
      html("summary", "", algo).textContent = "Side panel (code or your own text)";
      const kindRow = html("div", "sv-try-layout", algo);
      const kindWrap = html("label", "sv-try-field", kindRow);
      kindWrap.append("Content ");
      const kind = html("select", "sv-speed", kindWrap);
      kind.innerHTML = '<option value="text">Text (Markdown, $math$, images)</option><option value="code">Code (numbered, highlighted lines)</option>';
      kind.value = this.data.aside ? "text" : (this.data.code ? "code" : "text");
      const onlyWrap = html("label", "sv-try-field", kindRow);
      const only = html("input", "", onlyWrap);
      only.type = "checkbox";
      onlyWrap.append(" only for this step");
      const algoTitle = html("input", "sv-try-title", algo);
      algoTitle.placeholder = "Title above the panel (optional)";
      const algoText = html("textarea", "sv-try-text", algo);
      algoText.spellcheck = false;
      const fill = () => {
        const a = this.data.aside;
        if (kind.value === "text") {
          const stepText = a && a.steps && a.steps[String(this.index + 1)];
          only.checked = stepText !== undefined;
          algoText.value = stepText ?? (a ? a.content : "");
          algoTitle.value = a ? a.title : "";
        } else {
          algoText.value = (this.data.code || []).join("\n");
          algoTitle.value = this.data.codeTitle || "";
        }
        onlyWrap.style.display = kind.value === "text" ? "" : "none";
        algoText.rows = Math.min(20, Math.max(5, algoText.value.split("\n").length + 1));
      };
      kind.onchange = fill;
      this.refreshAsideEditor = fill;
      html("div", "sv-try-hint sv-muted-text", algo).innerHTML =
        "Text: blank line = new paragraph, <code>- item</code> for lists, <code>**bold**</code>, <code>$math$</code>, " +
        "<code>![caption](image.png)</code>. Code: one line per row; use <code>\"lineMap\"</code> in the JSON to choose what lights up.";
      const algoRow = html("div", "sv-try-row", algo);
      const algoSave = html("button", "sv-btn sv-btn-primary", algoRow);
      algoSave.textContent = "Apply";
      algoSave.onclick = () => {
        const spec = clone(this.spec);
        spec.showCode = true;
        if (kind.value === "code") {
          delete spec.aside;
          spec.code = algoText.value;
          spec.codeTitle = algoTitle.value;
        } else {
          const a = spec.aside && spec.aside.type !== "code" ? spec.aside : {content: ""};
          a.title = algoTitle.value;
          if (only.checked) {
            a.steps = a.steps || {};
            a.steps[String(this.index + 1)] = algoText.value;
          } else {
            a.content = algoText.value;
            if (a.steps) delete a.steps[String(this.index + 1)];
          }
          spec.aside = a;
        }
        this.remount(spec);
      };
      const algoClear = html("button", "sv-btn", algoRow);
      algoClear.textContent = "Back to the generator's code";
      algoClear.onclick = () => {
        const spec = clone(this.spec);
        delete spec.aside; delete spec.code; delete spec.codeTitle; delete spec.lineMap;
        this.remount(spec);
      };
      fill();

      // Note for the current step, saved into spec.notes
      const noteRow = html("div", "sv-try-note", box);
      this.noteLabel = html("label", "sv-try-note-label", noteRow);
      this.noteText = html("textarea", "sv-try-text sv-try-note-text", noteRow);
      this.noteText.rows = 2;
      this.noteText.placeholder = "Your own text for this step ($math$ works). It appears in the panel on the right.";
      const noteSave = html("button", "sv-btn sv-btn-primary", noteRow);
      noteSave.textContent = "Save note";
      noteSave.onclick = () => {
        const spec = clone(this.spec);
        spec.notes = spec.notes || {};
        const key = String(this.index + 1);
        if (this.noteText.value.trim()) spec.notes[key] = this.noteText.value.trim();
        else delete spec.notes[key];
        if (!Object.keys(spec.notes).length) delete spec.notes;
        this.remount(spec);
      };
      html("div", "sv-try-hint sv-muted-text", box).textContent =
        "Notes and edits live in this page until you reload. Use Export → JSON to keep them, and put that file next to your page.";

      // The full JSON goes last, right above its Run button
      const jsonLabel = html("div", "sv-try-note-label", box);
      jsonLabel.textContent = "Full spec (JSON):";
      box.appendChild(this.tryText);
      const row = html("div", "sv-try-row", box);
      const run = html("button", "sv-btn sv-btn-primary", row);
      run.textContent = "Run";
      run.onclick = () => {
        let spec;
        try {
          spec = JSON.parse(this.tryText.value);
          if (spec.vpr === VPR_PLACEHOLDER) spec.vpr = this.spec.vpr;
        } catch (e) {
          this.tryError.textContent = "Not valid JSON: " + e.message;
          return;
        }
        this.remount(spec);
      };
      const reset = html("button", "sv-btn", row);
      reset.textContent = "Reset to original";
      reset.onclick = () => this.remount(this.original, 0);
      this.tryError = html("span", "sv-try-error", row);
      c.classList.toggle("sv-trying", this.tryOpen);
    }

    toggleTry() {
      this.container.classList.toggle("sv-trying");
    }

    // Rebuild the whole box from a new spec, keeping the original for "Reset"
    remount(spec, startIndex = this.index) {
      try {
        buildData(spec);
      } catch (e) {
        this.tryError.textContent = e.message;
        return;
      }
      this.pause();
      mount(this.container, spec, {original: this.original, tryOpen: true, startIndex});
    }

    // Click-to-edit: every piece of text in the figure, saved into the spec
    editText(what) {
      const step = this.data.steps[this.index];
      const n = String(this.index + 1);
      const spec = clone(this.spec);
      const override = () => {
        spec.overrides = spec.overrides || {};
        return (spec.overrides[n] = spec.overrides[n] || {});
      };
      const notes = (spec.notes || {})[n];
      const aside = this.data.aside;
      const fields = {
        title: ["Title of the figure", this.data.title || "", v => { if (spec.view === "timing" && spec.generator === "vpr") spec.timingTitle = v; else spec.title = v; }],
        header: ["Formulas and text above the drawing (one item per line)", (this.data.header || []).join("\n"),
          v => { spec.header = v.split("\n").map(x => x.trim()).filter(Boolean); }],
        heading: [`Heading of step ${n}`, step.heading || "", v => { override().heading = v; }],
        sub: [`Small text after the heading of step ${n}`, step.sub || "", v => { override().sub = v; }],
        panel: [`Text of step ${n} (one line per row; HTML and $math$ allowed)`, (step._panelBase || step.panel || []).join("\n"),
          v => { override().panel = v.split("\n").filter(x => x.trim() !== ""); }],
        note: [`Your own text on step ${n} (Markdown-style **bold**, $math$)`, notes === undefined ? "" : [].concat(notes).join("\n"),
          v => { spec.notes = spec.notes || {}; if (v.trim()) spec.notes[n] = v; else delete spec.notes[n]; }],
        codeTitle: ["Title above the code", this.data.codeTitle || "", v => { spec.codeTitle = v; }],
        code: ["Code (one line per row)", (this.data.code || []).join("\n"), v => { delete spec.aside; spec.code = v; }],
        asideTitle: ["Title above the side panel", aside ? aside.title : "", v => { spec.aside = {...(spec.aside || {content: ""}), title: v}; }],
        aside: [`Side panel text (step ${n} has ${aside && aside.steps && aside.steps[n] !== undefined ? "its own text" : "the shared text"})`,
          aside ? (aside.steps && aside.steps[n] !== undefined ? aside.steps[n] : aside.content) : "",
          v => {
            const a = spec.aside = {...(spec.aside || {content: ""})};
            if (aside && aside.steps && aside.steps[n] !== undefined) a.steps = {...a.steps, [n]: v}; else a.content = v;
          }],
      };
      const field = fields[what];
      if (!field) return;
      const [label, value, save] = field;
      const reset = {
        title: () => { delete spec.title; },
        header: () => { delete spec.header; },
        heading: () => { if (spec.overrides && spec.overrides[n]) delete spec.overrides[n].heading; },
        sub: () => { if (spec.overrides && spec.overrides[n]) delete spec.overrides[n].sub; },
        panel: () => { if (spec.overrides && spec.overrides[n]) delete spec.overrides[n].panel; },
      }[what];
      openEditor(label, value, {
        multiline: !["title", "heading", "sub", "codeTitle", "asideTitle"].includes(what),
        onSave: v => { save(v); this.remount(spec); },
        onReset: reset && (() => { reset(); this.remount(spec); }),
      });
    }

    editableEdges(spec) {
      return spec.edges || (spec.graph && spec.graph.edges);
    }

    editEdge(index) {
      const spec = clone(this.spec);
      const edges = this.editableEdges(spec);
      if (!edges || !edges[index]) return;
      const e = edges[index];
      const [from, to, current] = Array.isArray(e) ? e : [e.from, e.to, e.label];
      const answer = window.prompt(`New value for edge ${from} → ${to}:`, current);
      if (answer === null) return;
      const value = answer.trim() !== "" && !isNaN(Number(answer)) ? Number(answer) : answer;
      if (Array.isArray(e)) e[2] = value; else e.label = value;
      this.remount(spec);
    }

    editCell(id, r, c) {
      const spec = clone(this.spec);
      let target = null;
      if (Array.isArray(spec[id]) && Array.isArray(spec[id][r])) target = [spec[id][r], c];          // matmul A / B
      else if (Array.isArray(spec.values) && r === 0) target = [spec.values, c];                     // sort, binary search
      else if (spec.matrices) {
        const m = spec.matrices.find(x => x.id === id);
        if (m) target = [m.values[r], c];
      }
      if (!target) {
        this.tryError.textContent = "This value comes from the algorithm; change the input in the text box instead.";
        return;
      }
      const answer = window.prompt("New value:", target[0][target[1]]);
      if (answer === null) return;
      target[0][target[1]] = answer.trim() !== "" && !isNaN(Number(answer)) ? Number(answer) : answer;
      this.remount(spec);
    }

    // Pseudocode: step.lines (1-based line numbers, or one number) are highlighted
    highlightCode(step) {
      const on = new Set([].concat(step.lines || []));
      this.codeLines.forEach((row, k) => row.classList.toggle("sv-code-on", on.has(k + 1)));
      const first = this.codeLines[Math.min(...on) - 1];
      if (first) {
        // Scroll inside the code box only, never the page
        const box = this.codeEl;
        const top = first.offsetTop - box.offsetTop;
        if (top < box.scrollTop || top > box.scrollTop + box.clientHeight - first.offsetHeight) {
          box.scrollTo({top: Math.max(0, top - box.clientHeight / 3), behavior: "smooth"});
        }
      }
    }

    hoverHint(step) {
      return step.hover ? "Hover over a matrix cell to see its path in the graph." : "";
    }

    // Hovering a matrix cell can light up a route in the graph (step.hover[matrixId]["r,c"])
    cellHover(id, rc) {
      if (!this.hasGraph) return;
      this.gRoutes.querySelectorAll(".sv-route-hover").forEach(e => e.remove());
      const step = this.data.steps[this.index];
      const info = rc && step.hover && step.hover[id] && step.hover[id][rc];
      if (!info) {
        if (this.hoverInfo) this.hoverInfo.innerHTML = this.hoverHint(step);
        return;
      }
      const points = [];
      for (let k = 0; k < info.path.length - 1; k++) {
        const sgm = this.segment(info.path[k], info.path[k + 1], this.R + 6);
        if (k === 0) points.push([sgm.x1, sgm.y1]);
        const q = this.pos[info.path[k + 1]];
        points.push(k === info.path.length - 2 ? [sgm.x2, sgm.y2] : [q.x, q.y]);
      }
      const color = info.color || "red";
      this.ensureColoredMarker(color);
      el("path", {
        d: "M" + points.map(p => p.join(",")).join(" L"),
        class: "sv-route sv-route-solid sv-route-hover",
        "marker-end": `url(#${this.markerId}-${colorKey(color)})`,
      }, this.gRoutes).style.stroke = paint(color);
      if (this.hoverInfo) this.hoverInfo.innerHTML = renderMath(info.label || "");
    }

    // In revealjs, add one invisible fragment per step so slide clicks drive the steps
    attachToReveal() {
      for (let k = 1; k < this.data.steps.length; k++) {
        html("span", "fragment stepviz-frag", this.container);
      }
      const sync = () => {
        if (!this.container.closest("section.present")) return;
        this.show(this.container.querySelectorAll(".stepviz-frag.visible").length);
      };
      const hook = () => {
        window.Reveal.sync();
        for (const ev of ["fragmentshown", "fragmenthidden", "slidechanged", "ready"]) window.Reveal.on(ev, sync);
        sync();
      };
      if (window.Reveal && window.Reveal.isReady && window.Reveal.isReady()) hook();
      else if (window.Reveal) window.Reveal.on("ready", hook);
    }
  }

  const clone = x => JSON.parse(JSON.stringify(x));

  // JSON with short arrays and small objects kept on one line, so specs stay readable when edited
  function prettyJSON(value, indent = "") {
    const flat = JSON.stringify(value);
    if (flat === undefined) return "null";
    const isLeaf = v => v === null || typeof v !== "object";
    if (flat.length <= 72 && (isLeaf(value) || Array.isArray(value) ? true : Object.values(value).every(isLeaf))) {
      return flat.replace(/,(?=["\[{\d-])/g, ", ").replace(/":/g, '": ');
    }
    const next = indent + "  ";
    if (Array.isArray(value)) return "[\n" + value.map(v => next + prettyJSON(v, next)).join(",\n") + "\n" + indent + "]";
    return "{\n" + Object.entries(value).map(([k, v]) => `${next}${JSON.stringify(k)}: ${prettyJSON(v, next)}`).join(",\n") + "\n" + indent + "}";
  }

  // Spec -> drawable data. Generators get a copy, so editing never touches the original spec.
  function buildData(spec) {
    if (spec.generator && !generators[spec.generator]) throw new Error(`unknown generator "${spec.generator}"`);
    const data = spec.generator ? generators[spec.generator](clone(spec)) : clone(spec);
    applyOverrides(data, spec.overrides);
    for (const step of data.steps) step._panelBase = (step.panel || []).slice();
    applyNotes(data, spec.notes);
    applyCode(data, spec);
    applyAside(data, spec);
    return data;
  }

  // A side panel with your own content instead of pseudocode:
  //   "aside": {"title": "Why it matters", "content": "Shown on every step",
  //             "steps": {"3": "Only on step 3", "last": "On the last step"}}
  // Content is light Markdown (paragraphs, - lists, **bold**, *italic*, `code`, [links](url),
  // ![images](src)) with $math$. "type": "code" makes it numbered pseudocode instead.
  function applyAside(data, spec) {
    const a = spec.aside;
    if (!a) return;
    if (a.type === "code") {
      applyCode(data, {...spec, code: a.content ?? data.code, codeTitle: a.title ?? data.codeTitle, highlight: undefined});
      return;
    }
    data.aside = {title: a.title || "", content: a.content || "", steps: a.steps || {}};
  }

  // Light Markdown for side panels; $math$ is protected first so * and _ inside it survive
  function renderMarkdown(text) {
    const math = [];
    let t = String(text).replace(/\$\$[\s\S]+?\$\$|\$[^$\n]+?\$/g, m => { math.push(m); return `\u0000${math.length - 1}\u0000`; });
    const inline = s => s
      .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, '<img src="$2" alt="$1">')
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>')
      .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
      .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<i>$2</i>")
      .replace(/`([^`]+)`/g, "<code>$1</code>");
    t = t.split(/\n\s*\n/).map(block => {
      const lines = block.split("\n").filter(l => l.trim() !== "");
      if (!lines.length) return "";
      if (lines.every(l => /^\s*[-*] /.test(l))) return "<ul>" + lines.map(l => `<li>${inline(l.replace(/^\s*[-*] /, ""))}</li>`).join("") + "</ul>";
      if (lines.every(l => /^\s*\d+[.)] /.test(l))) return "<ol>" + lines.map(l => `<li>${inline(l.replace(/^\s*\d+[.)] /, ""))}</li>`).join("") + "</ol>";
      if (/^#{1,4} /.test(lines[0])) return `<div class="sv-aside-h">${inline(lines[0].replace(/^#+ /, ""))}</div>` + (lines.length > 1 ? `<p>${lines.slice(1).map(inline).join("<br>")}</p>` : "");
      return `<p>${lines.map(inline).join("<br>")}</p>`;
    }).join("");
    t = t.replace(/\u0000(\d+)\u0000/g, (_, k) => math[Number(k)]);
    return renderMath(t);
  }

  // Your own pseudocode instead of (or as well as) the generator's:
  //   "code": "line 1\nline 2" or ["line 1", "line 2"], "codeTitle": "...",
  //   "lineMap": {"8": [3, 4]}       generator line 8 lights up your lines 3 and 4 ([] = nothing)
  //   "highlight": {"5": [2, 3]}     on step 5, light up exactly these lines
  function applyCode(data, spec) {
    if (spec.code !== undefined) {
      data.code = Array.isArray(spec.code) ? spec.code.map(String) : String(spec.code).replace(/\n$/, "").split("\n");
      if (spec.lineMap) {
        for (const step of data.steps) {
          step.lines = [...new Set([].concat(step.lines || []).flatMap(n => spec.lineMap[String(n)] ?? []))];
        }
      } else if (spec.generator) {
        // A generator's line numbers refer to its own pseudocode; with different code and no
        // lineMap, only lines that still exist stay highlighted
        for (const step of data.steps) step.lines = [].concat(step.lines || []).filter(n => n <= data.code.length);
      }
    }
    if (spec.codeTitle !== undefined) data.codeTitle = spec.codeTitle;
    for (const [key, lines] of Object.entries(spec.highlight || {})) {
      const i = key === "last" ? data.steps.length - 1 : Number(key) - 1;
      if (data.steps[i]) data.steps[i].lines = [].concat(lines);
    }
  }

  // Your own text on top of what a generator writes:
  //   "notes": {"1": "Shown on step 1", "3": ["Two lines", "on step 3"], "last": "On the final step"}
  // Replace the text a generator wrote for a step:
  //   "overrides": {"3": {"heading": "...", "sub": "...", "panel": ["line 1", "line 2"]}, "last": {...}}
  function applyOverrides(data, overrides) {
    for (const [key, o] of Object.entries(overrides || {})) {
      const step = data.steps[key === "last" ? data.steps.length - 1 : Number(key) - 1];
      if (!step) continue;
      for (const field of ["heading", "sub", "panel"]) if (o[field] !== undefined) step[field] = o[field];
    }
  }

  // A small dialog for editing one piece of text
  function openEditor(label, value, {multiline, onSave, onReset}) {
    const dialog = document.createElement("dialog");
    dialog.className = "sv-editor";
    dialog.innerHTML = `<form method="dialog"><label class="sv-editor-label"></label></form>`;
    const form = dialog.querySelector("form");
    dialog.querySelector("label").textContent = label;
    const input = document.createElement(multiline ? "textarea" : "input");
    input.className = "sv-try-text";
    input.value = value;
    if (multiline) input.rows = Math.min(14, Math.max(4, value.split("\n").length + 1));
    form.appendChild(input);
    const row = html("div", "sv-try-row", form);
    const save = html("button", "sv-btn sv-btn-primary", row);
    save.textContent = "Save";
    save.type = "button";
    const cancel = html("button", "sv-btn", row);
    cancel.textContent = "Cancel";
    cancel.type = "button";
    if (onReset) {
      const r = html("button", "sv-btn sv-btn-ghost", row);
      r.textContent = "Back to the original";
      r.type = "button";
      r.onclick = () => { dialog.close(); dialog.remove(); onReset(); };
    }
    html("div", "sv-try-hint sv-muted-text", form).innerHTML = "Use $...$ for math. Ctrl+Enter saves.";
    const close = () => { dialog.close(); dialog.remove(); };
    save.onclick = () => { close(); onSave(input.value); };
    cancel.onclick = close;
    input.addEventListener("keydown", e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey || !multiline)) { e.preventDefault(); save.click(); } });
    dialog.addEventListener("close", () => dialog.remove());
    document.body.appendChild(dialog);
    dialog.showModal();
    input.focus();
  }

  function applyNotes(data, notes) {
    for (const [key, value] of Object.entries(notes || {})) {
      const i = key === "last" ? data.steps.length - 1 : Number(key) - 1;
      const step = data.steps[i];
      if (!step) continue;
      const lines = [].concat(value).filter(t => String(t).trim() !== "");
      step.panel = (step.panel || []).concat(lines.map(t => `<div class="sv-note">${t}</div>`));
    }
  }

  // Draw `spec` into a box, replacing whatever was drawn there (the inline JSON spec is kept)
  function mount(container, spec, options) {
    const keep = container.querySelector(".stepviz-spec");
    container.replaceChildren(...(keep ? [keep] : []));
    try {
      return new StepViz(container, spec, options);
    } catch (err) {
      html("div", "sv-error", container).textContent = "stepviz error: " + err.message;
      console.error(err);
      return null;
    }
  }

  function init() {
    document.querySelectorAll(".stepviz").forEach(container => {
      if (container.dataset.ready) return;
      container.dataset.ready = "1";
      const spec = JSON.parse(container.querySelector(".stepviz-spec").textContent);
      // Shortcode view="timing" / path="2" choose how the same data is shown (they stay editable in the JSON)
      if (container.dataset.view && spec.view === undefined) spec.view = container.dataset.view;
      if (container.dataset.path && spec.path === undefined) spec.path = Number(container.dataset.path) - 1;
      if (container.dataset.analysis && spec.analysis === undefined) spec.analysis = container.dataset.analysis;
      mount(container, spec);
    });
  }

  window.StepViz = Object.assign(window.StepViz || {}, {generators, init, mount, buildData, renderMath, svgEl: el, paint, colorKey, PALETTE});
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else setTimeout(init);
})();
