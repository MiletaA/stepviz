/*
 * Export for stepviz: PNG / SVG of the current step, a GIF of all steps, a PDF of all steps
 * (through the browser's print dialog) and the JSON spec.
 * renderPages() is also used by export.mjs to make the PDF that Beamer / LaTeX output includes.
 */
(function () {
  "use strict";

  // Bundled libraries live next to this script (see vendor/README.md)
  const BASE = (document.currentScript && document.currentScript.src) || document.baseURI;

  const STYLE_PROPS = [
    "fill", "fill-opacity", "stroke", "stroke-width", "stroke-opacity", "stroke-dasharray", "stroke-dashoffset",
    "stroke-linecap", "stroke-linejoin", "opacity", "font-family", "font-size", "font-weight", "paint-order",
    "transform", "transform-origin", "transform-box", "visibility",
  ];

  // Turn off transitions so every computed style is the final one for the step
  function settle(viz) {
    viz.container.classList.add("sv-exporting");
    void viz.container.offsetWidth;
  }
  function unsettle(viz) {
    viz.container.classList.remove("sv-exporting");
  }

  // Copy computed styles into a clone so the SVG looks the same outside the page
  function inlineStyles(original, copy) {
    const src = [original, ...original.querySelectorAll("*")];
    const dst = [copy, ...copy.querySelectorAll("*")];
    src.forEach((node, i) => {
      const cs = getComputedStyle(node);
      dst[i].setAttribute("style", STYLE_PROPS.map(p => `${p}:${cs.getPropertyValue(p)}`).join(";"));
    });
  }

  const plain = text => String(text || "")
    .replace(/<[^>]+>/g, "")
    .replace(/\$/g, "")
    .replace(/\\to/g, "→").replace(/\\times/g, "×").replace(/\\infty/g, "∞").replace(/\\[a-z]+/gi, "")
    .replace(/[{}]/g, "")
    .replace(/&[a-z]+;/g, " ");

  // One standalone SVG of the current step: title line + graph and/or matrix drawings
  function snapshot(viz) {
    settle(viz);
    const svgs = [viz.svg, viz.matrixSvg].filter(Boolean);
    const scale = 1.4, gap = 24, titleH = 34, pad = 12;
    const bg = getComputedStyle(viz.container).getPropertyValue("--sv-bg").trim() || "#ffffff";
    const ink = getComputedStyle(viz.container).getPropertyValue("--sv-ink").trim() || "#23373b";
    const parts = svgs.map(svg => {
      const vb = svg.viewBox.baseVal;
      const copy = svg.cloneNode(true);
      inlineStyles(svg, copy);
      return {copy, w: vb.width * scale, h: vb.height * scale, vb};
    });
    unsettle(viz);
    const width = Math.ceil(parts.reduce((a, p) => a + p.w, 0) + gap * (parts.length - 1) + pad * 2);
    const height = Math.ceil(Math.max(...parts.map(p => p.h)) + titleH + pad * 2);
    const step = viz.data.steps[viz.index];
    const ns = "http://www.w3.org/2000/svg";
    const out = document.createElementNS(ns, "svg");
    out.setAttribute("xmlns", ns);
    out.setAttribute("width", width);
    out.setAttribute("height", height);
    out.setAttribute("viewBox", `0 0 ${width} ${height}`);
    const rect = document.createElementNS(ns, "rect");
    Object.entries({width, height, fill: bg}).forEach(([k, v]) => rect.setAttribute(k, v));
    out.appendChild(rect);
    const title = document.createElementNS(ns, "text");
    Object.entries({x: pad, y: pad + 20, fill: ink, "font-family": "system-ui, sans-serif", "font-size": 18, "font-weight": 700})
      .forEach(([k, v]) => title.setAttribute(k, v));
    title.textContent = `${viz.index + 1}/${viz.data.steps.length}  ${plain(step.heading)}  ${plain(step.sub)}`;
    out.appendChild(title);
    let x = pad;
    for (const p of parts) {
      p.copy.setAttribute("x", x);
      p.copy.setAttribute("y", pad + titleH);
      p.copy.setAttribute("width", p.w);
      p.copy.setAttribute("height", p.h);
      p.copy.removeAttribute("style");
      out.appendChild(p.copy);
      x += p.w + gap;
    }
    return {text: new XMLSerializer().serializeToString(out), width, height, bg};
  }

  function download(blob, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  const baseName = viz => (viz.data.title || viz.spec.generator || "stepviz")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "stepviz";

  function rasterize(snap, scale = 2) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = snap.width * scale;
        canvas.height = snap.height * scale;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = snap.bg;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas);
      };
      img.onerror = reject;
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(snap.text);
    });
  }

  // The whole box as an image: drawing, text on the right and code (controls left out).
  // Uses html-to-image so KaTeX and fonts come out right; falls back to the drawing only.
  async function capture(viz, scale = 2) {
    const bg = getComputedStyle(viz.container).getPropertyValue("--sv-bg").trim() || "#ffffff";
    try {
      const lib = window.htmlToImage;
      if (!lib) throw new Error("html-to-image is not loaded");
      settle(viz);
      // Embedding the fonts (KaTeX) is the slow part: do it once per box and reuse it
      if (!viz.fontEmbedCSS) viz.fontEmbedCSS = await lib.getFontEmbedCSS(viz.container);
      return await lib.toCanvas(viz.container, {
        pixelRatio: scale,
        backgroundColor: bg,
        fontEmbedCSS: viz.fontEmbedCSS,
        style: {margin: "0"},
        filter: node => !(node.classList &&
          ["sv-controls", "sv-try", "stepviz-spec", "stepviz-frag"].some(c => node.classList.contains(c))),
      });
    } catch (err) {
      console.warn("stepviz: full capture failed, exporting the drawing only", err);
      return rasterize(snapshot(viz), scale);
    } finally {
      unsettle(viz);
    }
  }

  const canvasBytes = canvas => new Promise(resolve =>
    canvas.toBlob(blob => blob.arrayBuffer().then(b => resolve(new Uint8Array(b))), "image/png"));

  // Run fn for every step (showing each one first), then go back to where the reader was
  async function eachStep(viz, fn) {
    const start = viz.index;
    viz.pause();
    viz.container.classList.add("sv-busy");
    try {
      for (let i = 0; i < viz.data.steps.length; i++) {
        viz.show(i);
        await fn(i);
      }
    } finally {
      viz.container.classList.remove("sv-busy");
      viz.show(start);
    }
  }

  const stepName = (viz, i, ext) => `${baseName(viz)}-step-${String(i + 1).padStart(2, "0")}.${ext}`;

  async function png(viz) {
    const canvas = await capture(viz);
    download(new Blob([await canvasBytes(canvas)], {type: "image/png"}), stepName(viz, viz.index, "png"));
  }

  async function pngAll(viz) {
    const files = [];
    await eachStep(viz, async i => files.push({name: stepName(viz, i, "png"), data: await canvasBytes(await capture(viz))}));
    download(zip(files), `${baseName(viz)}-png.zip`);
  }

  function svg(viz) {
    const snap = snapshot(viz);
    download(new Blob([snap.text], {type: "image/svg+xml"}), stepName(viz, viz.index, "svg"));
  }

  async function svgAll(viz) {
    const files = [];
    const enc = new TextEncoder();
    await eachStep(viz, async i => files.push({name: stepName(viz, i, "svg"), data: enc.encode(snapshot(viz).text)}));
    download(zip(files), `${baseName(viz)}-svg.zip`);
  }

  // Minimal ZIP writer (files stored uncompressed; PNGs are already compressed)
  const CRC_TABLE = Array.from({length: 256}, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  function crc32(bytes) {
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }
  function zip(files) {
    const enc = new TextEncoder();
    const parts = [], central = [];
    let offset = 0;
    for (const f of files) {
      const name = enc.encode(f.name), crc = crc32(f.data), size = f.data.length;
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(12, 0x21, true);
      local.setUint32(14, crc, true); local.setUint32(18, size, true); local.setUint32(22, size, true);
      local.setUint16(26, name.length, true);
      parts.push(new Uint8Array(local.buffer), name, f.data);
      const entry = new DataView(new ArrayBuffer(46));
      entry.setUint32(0, 0x02014b50, true); entry.setUint16(4, 20, true); entry.setUint16(6, 20, true);
      entry.setUint16(14, 0x21, true); entry.setUint32(16, crc, true); entry.setUint32(20, size, true);
      entry.setUint32(24, size, true); entry.setUint16(28, name.length, true); entry.setUint32(42, offset, true);
      central.push(new Uint8Array(entry.buffer), name);
      offset += 30 + name.length + size;
    }
    const centralSize = central.reduce((a, c) => a + c.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, centralSize, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, new Uint8Array(end.buffer)], {type: "application/zip"});
  }

  function json(viz) {
    download(new Blob([JSON.stringify(viz.spec, null, 2)], {type: "application/json"}), `${baseName(viz)}.json`);
  }

  async function gif(viz) {
    const {GIFEncoder, quantize, applyPalette} = await import(new URL("gifenc.esm.js", BASE).href);
    const delay = viz.data.playDelay || 1600;
    const frames = [];
    await eachStep(viz, async () => frames.push(await capture(viz, 1)));
    // Steps can differ in height (more text); every frame gets the size of the largest one
    const w = Math.max(...frames.map(f => f.width)), h = Math.max(...frames.map(f => f.height));
    const bg = getComputedStyle(viz.container).getPropertyValue("--sv-bg").trim() || "#ffffff";
    const encoder = GIFEncoder();
    frames.forEach((frame, i) => {
      const canvas = document.createElement("canvas");
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
      ctx.drawImage(frame, 0, 0);
      const {data} = ctx.getImageData(0, 0, w, h);
      const palette = quantize(data, 256);
      encoder.writeFrame(applyPalette(data, palette), w, h, {palette, delay: i === frames.length - 1 ? delay * 2 : delay});
    });
    encoder.finish();
    download(new Blob([encoder.bytes()], {type: "image/gif"}), `${baseName(viz)}.gif`);
  }

  // Static copies of every step (drawing + text + code), one per printed page
  function renderPages(viz) {
    const start = viz.index;
    const pages = [];
    for (let i = 0; i < viz.data.steps.length; i++) {
      viz.show(i);
      settle(viz);
      const page = document.createElement("div");
      page.className = "stepviz sv-page sv-exporting";
      page.setAttribute("style", viz.container.getAttribute("style") || "");
      for (const part of viz.container.querySelectorAll(":scope > .sv-title, :scope > .sv-header, :scope > .sv-body")) {
        page.appendChild(part.cloneNode(true));
      }
      const no = document.createElement("div");
      no.className = "sv-page-no";
      no.textContent = `${i + 1} / ${viz.data.steps.length}`;
      page.appendChild(no);
      pages.push(page);
      unsettle(viz);
    }
    viz.show(start);
    return pages;
  }

  function pdf(viz) {
    const pages = renderPages(viz);
    const w = window.open("", "_blank");
    if (!w) { alert("Allow pop-ups for this page to export a PDF."); return; }
    const css = [...document.querySelectorAll('link[rel="stylesheet"]')]
      .filter(l => /stepviz\.css|katex/.test(l.href)).map(l => `<link rel="stylesheet" href="${l.href}">`).join("");
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${baseName(viz)}</title>${css}
      <style>body{margin:0;font-family:system-ui,sans-serif;color:#23373b;background:#fff}
      .sv-page{break-after:page;margin:0 auto;max-width:1000px;border:none}
      @page{size:A4 landscape;margin:12mm}</style></head><body></body></html>`);
    w.document.close();
    for (const p of pages) w.document.body.appendChild(w.document.importNode(p, true));
    setTimeout(() => { w.focus(); w.print(); }, 800);
  }

  window.StepViz = Object.assign(window.StepViz || {}, {Export: {png, pngAll, svg, svgAll, gif, pdf, json, snapshot, capture, renderPages, zip}});
})();
