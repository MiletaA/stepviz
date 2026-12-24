#!/usr/bin/env node
// Make the README images from the rendered docs site (run `npm run docs` first):
//   node tools/screenshots.mjs            all images
//   node tools/screenshots.mjs fattree    only images whose name contains "fattree"
// Each image opens a docs page in headless Chrome, keeps one figure and shows one step (PNG) or
// a series of steps (GIF). Needs Chrome/Chromium (STEPVIZ_CHROME) and ImageMagick (`magick`).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";

const title = t => `(b.querySelector(".sv-title") || {}).textContent?.startsWith(${JSON.stringify(t)})`;
const spec = t => `b.querySelector(".stepviz-spec").textContent.includes(${JSON.stringify(t)})`;
const hideCode = `const c = b.querySelector(".sv-code-box"); if (c) c.style.display = "none";`;
const range = (a, b, step = 1) => Array.from({length: Math.floor((b - a) / step) + 1}, (_, i) => a + i * step);

// name, page, which figure, steps (a number = PNG; a list = GIF), extra JS, ms per frame, GIF width
const images = [
  ["pathfinder.gif", "index.html", "true", range(0, 9), "", 1600],
  ["fpga-grid.gif", "gallery.html", `b.querySelector(".sv-fpga")`, range(0, 15), hideCode, 1100],
  ["vpr-routing.gif", "fpga.html", `b.querySelector(".sv-vpr") && !b.dataset.view`, range(1, 10), hideCode, 1300, 680],
  ["vpr-critical-path.gif", "fpga.html", `b.dataset.view === "timing" && !b.dataset.analysis`, range(0, 16), hideCode, 1000, 680],
  ["floyd-warshall.gif", "gallery.html", title("Floyd"), range(0, 5), "", 1800],
  ["edit-distance.gif", "gallery.html", title("Edit distance"), [...range(0, 42, 3), 43], hideCode, 450],
  ["quicksort.gif", "gallery.html", `${title("Quicksort")} && b.querySelector(".sv-bar")`, range(0, 30), "", 550],
  ["alignment.gif", "gallery.html", spec("GCATGCU"), [...range(0, 48, 3), 49, 50], hideCode, 450],
  ["fattree.gif", "gallery.html", spec("fattree"), range(0, 18), hideCode, 900],
  ["max-flow.gif", "gallery.html", spec("maxflow"), range(0, 6), "", 1500, 760],
  ["noc-deadlock.gif", "gallery.html", spec("deadlock"), range(0, 6), "", 1600, 760],
  ["edit-mode.png", "gallery.html", title("Dijkstra's shortest path"), 3,
    `b.classList.remove("sv-exporting"); v.toggleTry(); b.querySelector(".sv-step-title").click();`],
];

const chrome = process.env.STEPVIZ_CHROME ||
  ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"].find(c => {
    try { execFileSync(c, ["--version"], {stdio: "ignore"}); return true; } catch { return false; }
  });
const magick = (...a) => execFileSync("magick", a, {encoding: "utf8"});
const only = process.argv[2];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "stepviz-shots-"));
fs.mkdirSync("images", {recursive: true});

function capture(page, find, step, extra, out) {
  const html = fs.readFileSync(path.join("_site", page), "utf8");
  const script = `<script>window.addEventListener("load", () => setTimeout(() => {
    const b = [...document.querySelectorAll(".stepviz")].find(b => ${find});
    document.body.replaceChildren(b);
    document.body.style.cssText = "margin:0;padding:12px;width:976px;background:#fff";
    b.classList.add("sv-exporting");
    const v = b._stepviz;
    v.show(${step});
    ${extra}
  }, 800));</script></body>`;
  const file = path.join("_site", "_shot.html");
  fs.writeFileSync(file, html.replace("</body>", script));
  execFileSync(chrome, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--allow-file-access-from-files",
    "--window-size=1000,1600", "--virtual-time-budget=8000", `--screenshot=${path.resolve(out)}`,
    pathToFileURL(path.resolve(file)).href], {stdio: "ignore"});
  fs.rmSync(file);
}

for (const [name, page, find, steps, extra, delay, width = 820] of images) {
  if (only && !name.includes(only)) continue;
  const out = path.join("images", name);
  if (!Array.isArray(steps)) {
    capture(page, find, steps, extra, out);
    magick(out, "-trim", "-bordercolor", "white", "-border", "12", "-strip", out);
  } else {
    const frames = steps.map((s, i) => {
      const f = path.join(tmp, `${name}-${String(i).padStart(3, "0")}.png`);
      capture(page, find, s, extra, f);
      return f;
    });
    // One crop for all frames: the area any frame uses, plus a margin
    const box = magick(...frames, "-evaluate-sequence", "min", "-trim", "-format", "%wx%h%O", "info:").trim();
    const [, w, h, x, y] = box.match(/(\d+)x(\d+)([+-]\d+)([+-]\d+)/);
    const crop = `${Number(w) + 24}x${Number(h) + 24}+${Math.max(0, Number(x) - 12)}+${Math.max(0, Number(y) - 12)}`;
    const ticks = Math.round(delay / 10);
    magick("-delay", String(ticks), ...frames.slice(0, -1), "-delay", String(ticks * 3), frames.at(-1),
      "-crop", crop, "+repage", "-resize", `${width}x>`, "-colors", width < 800 ? "96" : "160", "-layers", "Optimize", "-loop", "0", out);
  }
  console.log(`${out}: ${(fs.statSync(out).size / 1024).toFixed(0)} KB`);
}
fs.rmSync(tmp, {recursive: true});
