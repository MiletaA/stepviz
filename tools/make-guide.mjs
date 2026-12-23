// Pre-render step for the docs site: copy the authoring guide into _guide.md with its shortcode
// examples escaped, so Quarto shows them instead of running them.
import fs from "node:fs";
const text = fs.readFileSync("_extensions/stepviz/AUTHORING.md", "utf8")
  .replace(/\{\{< /g, "{{</* ").replace(/ >\}\}/g, " */>}}")
  .replace(/^# Writing stepviz visualizations\n/, "");
fs.writeFileSync("_guide.md", text);
