#!/usr/bin/env node
// Render every step of a stepviz spec into one PDF, one page per step, with headless Chrome.
// Used automatically by the shortcode for PDF and Beamer output; can also be run by hand:
//
//   node _extensions/stepviz/export.mjs path/to/spec.json out/dir [--no-code] [--data layout=stacked] [--data text=false]
//
// Writes out/dir/steps.pdf, out/dir/steps.txt (number of steps) and out/dir/spec.json (cache key).
// Set STEPVIZ_CHROME to the browser binary if it is not found automatically.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import {execFileSync} from "node:child_process";
import {fileURLToPath, pathToFileURL} from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const [specPath, outDir, ...flags] = process.argv.slice(2);
if (!specPath || !outDir) {
  console.error("usage: node export.mjs <spec.json> <out-dir> [--no-code]");
  process.exit(2);
}
const specText = fs.readFileSync(specPath, "utf8");
const spec = JSON.parse(specText);
fs.mkdirSync(outDir, {recursive: true});

function findChrome() {
  if (process.env.STEPVIZ_CHROME) return process.env.STEPVIZ_CHROME;
  const candidates = [
    "google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "brave-browser", "microsoft-edge",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  ];
  for (const c of candidates) {
    try {
      execFileSync(c, ["--version"], {stdio: "ignore"});
      return c;
    } catch { /* try the next one */ }
  }
  throw new Error("no Chrome/Chromium found; set STEPVIZ_CHROME");
}

// Count the steps by running the generator here, the same way the browser does
const context = {window: {StepViz: {generators: {}}}, console};
vm.createContext(context);
const generatorFiles = fs.readdirSync(path.join(here, "generators")).map(f => path.join(here, "generators", f));
for (const file of generatorFiles) vm.runInContext(fs.readFileSync(file, "utf8"), context, {filename: file});
const generators = context.window.StepViz.generators;
// The same view options the browser takes from the shortcode (view, path, analysis)
const dataOpt = key => (flags.map((f, i) => f === "--data" ? flags[i + 1] : null).filter(Boolean)
  .map(kv => kv.split("=")).find(([k]) => k === key) || [])[1];
const counted = JSON.parse(specText);
if (dataOpt("view") && counted.view === undefined) counted.view = dataOpt("view");
if (dataOpt("path") && counted.path === undefined) counted.path = Number(dataOpt("path")) - 1;
if (dataOpt("analysis") && counted.analysis === undefined) counted.analysis = dataOpt("analysis");
const data = spec.generator ? generators[spec.generator](counted) : spec;
const steps = data.steps.length;

// Layout options as data attributes: --no-code, --data layout=stacked, --data text=false, ...
const dataAttrs = (flags.includes("--no-code") ? ' data-code="false"' : "") + flags
  .map((f, i) => f === "--data" ? flags[i + 1] : null).filter(Boolean)
  .map(kv => kv.split("=")).filter(([k, v]) => /^[a-z-]+$/.test(k) && /^[\w-]+$/.test(v || ""))
  .map(([k, v]) => ` data-${k}="${v}"`).join("");
const url = f => pathToFileURL(f).href;
const scripts = ["stepviz.js", "matrix.js", "fpga.js", "vpr.js", "export.js"].map(f => path.join(here, f)).concat(generatorFiles);
const html = `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="${url(path.join(here, "vendor", "katex", "katex.min.css"))}">
<script src="${url(path.join(here, "vendor", "katex", "katex.min.js"))}"></script>
<link rel="stylesheet" href="${url(path.join(here, "stepviz.css"))}">
${scripts.map(s => `<script src="${url(s)}"></script>`).join("\n")}
<style>
  body { margin: 0; background: #fff; color: #23373b; font-family: system-ui, sans-serif; }
  .stepviz { width: 960px; box-sizing: border-box; }
  .sv-page { width: 960px; box-sizing: border-box; border: none; margin: 0; }
</style></head><body>
<div class="stepviz"${dataAttrs}><script type="application/json" class="stepviz-spec">${specText.replace(/<\//g, "<\\/")}</script></div>
<script>
window.addEventListener("load", () => setTimeout(() => {
  const viz = document.querySelector(".stepviz")._stepviz;
  const pages = StepViz.Export.renderPages(viz);
  document.body.replaceChildren(...pages);
  const h = Math.ceil(Math.max(...pages.map(p => p.getBoundingClientRect().height)));
  const style = document.createElement("style");
  style.textContent = "@page { size: 960px " + (h + 4) + "px; margin: 0 } .sv-page { height: " + h + "px; break-after: page; overflow: hidden }";
  document.head.appendChild(style);
}, 400));
</script></body></html>`;
const htmlPath = path.join(outDir, "render.html");
fs.writeFileSync(htmlPath, html);

const pdfPath = path.join(outDir, "steps.pdf");
execFileSync(findChrome(), [
  "--headless=new", "--disable-gpu", "--no-pdf-header-footer", "--allow-file-access-from-files",
  "--virtual-time-budget=15000", `--print-to-pdf=${pdfPath}`, url(htmlPath),
], {stdio: "ignore"});
if (!fs.existsSync(pdfPath)) throw new Error("Chrome did not write the PDF");
fs.writeFileSync(path.join(outDir, "steps.txt"), String(steps));
fs.writeFileSync(path.join(outDir, "spec.json"), specText);
fs.rmSync(htmlPath);
console.log(`stepviz: ${steps} steps -> ${pdfPath}`);
