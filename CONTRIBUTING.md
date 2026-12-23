# Contributing

Thanks for helping. Bug reports with the JSON file that shows the problem are the most useful.

## Layout

```
_extensions/stepviz/       the extension (this is what `quarto add` installs)
  stepviz.js               core: controls, layouts, editing, graph view
  matrix.js fpga.js vpr.js views for matrices/arrays, the FPGA grid and VPR runs
  export.js                PNG / SVG / GIF / PDF export in the browser
  generators/*.js          one file per family of generators (file names must be unique:
                           Quarto copies all extension files into one folder)
  stepviz.lua              the shortcode
  export.mjs               steps -> PDF for Beamer/LaTeX output (Node + headless Chrome)
  vpr-import.mjs           VPR run folder -> figure JSON
  check.mjs                spec checker
  AUTHORING.md             the format reference (also the docs site's Guide page)
examples/                  one JSON file per feature; all are tested
tests/                     known-answer tests and the browser smoke test
*.qmd, _quarto.yml         the documentation site
```

## Adding a generator

1. Add `_extensions/stepviz/generators/<name>.js` that registers
   `window.StepViz.generators.<name> = spec => ({graph | matrices | ..., steps, code})`.
2. List the file in `stepviz.lua` (`scripts = {...}`).
3. Add an example to `examples/`, a known-answer test to `tests/generators.test.mjs`, a row to the
   generator table in `AUTHORING.md`, and a figure to `gallery.qmd`.
4. `npm test && npm run docs && npm run smoke`.

## Style

Plain JavaScript, no build step, no runtime dependencies beyond the CDN libraries listed in the
README. Keep specs readable: everything a figure shows should be editable from its JSON.
