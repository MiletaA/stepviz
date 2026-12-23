#!/usr/bin/env node
// Take the README screenshots from the rendered docs site (run `npm run docs` first):
//   node tools/screenshots.mjs
// Each shot opens a docs page in headless Chrome, keeps one figure, shows one step and saves a PNG
// into images/. Needs Chrome/Chromium (STEPVIZ_CHROME) and ImageMagick (`magick`) for trimming.
import fs from "node:fs";
import path from "node:path";
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";

const shots = [
  // [output, page, how to find the figure (JS expression on `b`), step, extra JS, width]
  ["fpga-grid.png", "gallery.html", `b.querySelector(".sv-fpga")`, 7, "", 1000],
  ["vpr-routing.png", "fpga.html", `b.querySelector(".sv-vpr") && !b.dataset.view`, 5,
    `b.querySelector(".sv-code-box").style.display = "none";`, 1000],
  ["vpr-critical-path.png", "fpga.html", `b.dataset.view === "timing" && !b.dataset.analysis`, 13, "", 1000],
  ["floyd-warshall.png", "gallery.html", `(b.querySelector(".sv-title") || {}).textContent?.startsWith("Floyd")`, 3, "", 1000],
  ["edit-distance.png", "gallery.html", `(b.querySelector(".sv-title") || {}).textContent?.startsWith("Edit distance")`, 43, "", 1000],
  ["quicksort.png", "gallery.html", `(b.querySelector(".sv-title") || {}).textContent === "Quicksort"`, 9, "", 1000],
  ["alignment.png", "gallery.html", `b.querySelector(".stepviz-spec").textContent.includes("GCATGCU")`, 57, "", 1000],
  ["fattree.png", "gallery.html", `b.querySelector(".stepviz-spec").textContent.includes("fattree")`, 9,
    `b.querySelector(".sv-code-box").style.display = "none";`, 1000],
  ["edit-mode.png", "gallery.html", `(b.querySelector(".sv-title") || {}).textContent === "Dijkstra's shortest path"`, 3,
    `b.classList.remove("sv-exporting"); v.toggleTry(); b.querySelector(".sv-step-title").click();`, 1000],
];

const chrome = process.env.STEPVIZ_CHROME ||
  ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"].find(c => {
    try { execFileSync(c, ["--version"], {stdio: "ignore"}); return true; } catch { return false; }
  });
fs.mkdirSync("images", {recursive: true});

for (const [out, page, find, step, extra, width] of shots) {
  const html = fs.readFileSync(path.join("_site", page), "utf8");
  const script = `<script>window.addEventListener("load", () => setTimeout(() => {
    const b = [...document.querySelectorAll(".stepviz")].find(b => ${find});
    document.body.replaceChildren(b);
    document.body.style.cssText = "margin:0;padding:12px;width:${width - 24}px;background:#fff";
    b.classList.add("sv-exporting");
    const v = b._stepviz;
    v.show(${step});
    ${extra}
  }, 800));</script></body>`;
  const tmp = path.join("_site", `_shot-${out}.html`);
  fs.writeFileSync(tmp, html.replace("</body>", script));
  const png = path.join("images", out);
  execFileSync(chrome, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--allow-file-access-from-files",
    `--window-size=${width},1500`, "--virtual-time-budget=8000", `--screenshot=${path.resolve(png)}`,
    pathToFileURL(path.resolve(tmp)).href], {stdio: "ignore"});
  fs.rmSync(tmp);
  // Trim the empty space under the figure, keep a small margin
  execFileSync("magick", [png, "-trim", "-bordercolor", "white", "-border", "12", "-strip", png]);
  console.log(`${png}: ${(fs.statSync(png).size / 1024).toFixed(0)} KB`);
}
