#!/usr/bin/env node
// Open every page of the rendered docs site in headless Chrome and check that each stepviz figure
// was built (it gets a data-steps attribute) and none shows an error.
// Run after `quarto render`:  node tests/browser-smoke.mjs [_site]
import fs from "node:fs";
import path from "node:path";
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";

const site = process.argv[2] || "_site";
const chrome = process.env.STEPVIZ_CHROME ||
  ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"].find(c => {
    try { execFileSync(c, ["--version"], {stdio: "ignore"}); return true; } catch { return false; }
  });
if (!chrome) {
  console.error("no Chrome found (set STEPVIZ_CHROME)");
  process.exit(2);
}

let failed = false;
for (const page of fs.readdirSync(site).filter(f => f.endsWith(".html"))) {
  const dom = execFileSync(chrome, [
    "--headless=new", "--disable-gpu", "--no-sandbox", "--allow-file-access-from-files",
    "--virtual-time-budget=8000", "--dump-dom", pathToFileURL(path.resolve(site, page)).href,
  ], {encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"]});
  const figures = (dom.match(/<div class="stepviz[ "]/g) || []).length;
  const built = (dom.match(/<div class="stepviz[^"]*"[^>]*data-steps="\d+"/g) || []).length;
  const errors = dom.match(/stepviz error:[^<]*/g) || [];
  const ok = built === figures && !errors.length;
  console.log(`${ok ? "✓" : "✗"} ${page}: ${built}/${figures} figures built${errors.length ? `, ${errors.join("; ")}` : ""}`);
  if (!ok) failed = true;
}
process.exit(failed ? 1 : 0);
