-- {{< stepviz src="path/to/spec.json" >}}
-- Inlines the JSON spec into the page and loads the stepviz runtime.

-- KaTeX, html-to-image and gifenc are bundled in vendor/ (see vendor/README.md), so figures work
-- offline and the page makes no third-party requests.
local function add_dependencies()
  local fonts = {}
  for _, f in ipairs(pandoc.system.list_directory(quarto.utils.resolve_path("vendor/katex/fonts"))) do
    if f:match("%.woff2$") then
      fonts[#fonts + 1] = { name = "fonts/" .. f, path = "vendor/katex/fonts/" .. f }
    end
  end
  quarto.doc.add_html_dependency({
    name = "katex",
    version = "0.16.11",
    scripts = { "vendor/katex/katex.min.js" },
    stylesheets = { "vendor/katex/katex.min.css" },
    resources = fonts,
  })
  quarto.doc.add_html_dependency({
    name = "stepviz",
    version = "0.1.0",
    scripts = {
      "stepviz.js", "matrix.js", "fpga.js", "vpr.js", "export.js", "vendor/html-to-image.js",
      "generators/pathfinder.js", "generators/dijkstra.js", "generators/matrix-algorithms.js",
      "generators/graph-search.js", "generators/arrays.js", "generators/fpgaroute.js",
      "generators/vpr-run.js", "generators/alignment.js", "generators/fattree.js",
      "generators/networks.js",
    },
    stylesheets = { "stepviz.css" },
    -- loaded on demand by export.js, from the folder export.js is served from
    resources = { { name = "gifenc.esm.js", path = "vendor/gifenc.esm.js" } },
  })
end

local function read_file(path)
  local f = io.open(path, "r")
  if not f then return nil end
  local content = f:read("a")
  f:close()
  return content
end

-- PDF / Beamer: render every step to one PDF (a page per step) with export.mjs, cached by spec text
local function static_pages(doc_dir, src, spec, code, options)
  local name = pandoc.path.split_extension(pandoc.path.filename(src))
  local suffix, extra = "", ""
  for _, kv in ipairs(options) do
    suffix = suffix .. "-" .. kv:gsub("=", "-")
    extra = extra .. ' --data "' .. kv .. '"'
  end
  local rel_dir = pandoc.path.join({ "_stepviz", name .. (code == "false" and "-nocode" or "") .. suffix })
  local out_dir = pandoc.path.join({ doc_dir, rel_dir })
  local pdf = pandoc.path.join({ rel_dir, "steps.pdf" })
  if read_file(pandoc.path.join({ out_dir, "spec.json" })) ~= spec
      or not read_file(pandoc.path.join({ doc_dir, pdf })) then
    local cmd = string.format('node "%s" "%s" "%s"%s',
      quarto.utils.resolve_path("export.mjs"), pandoc.path.join({ doc_dir, src }), out_dir,
      code == "false" and " --no-code" or "") .. extra
    if not os.execute(cmd) then
      quarto.log.warning("stepviz: could not export " .. src .. " (needs Node and Chrome)")
      return nil
    end
  end
  local count = tonumber(read_file(pandoc.path.join({ out_dir, "steps.txt" })) or "")
  if not count then return nil end
  return pdf, count
end

local function latex_image(pdf, page, height)
  return string.format("\\includegraphics[page=%d,width=\\linewidth,height=%s,keepaspectratio]{%s}",
    page, height, pdf)
end

return {
  ["stepviz"] = function(args, kwargs)
    local src = pandoc.utils.stringify(kwargs["src"])
    if src == "" then
      error("stepviz: missing src=\"...\"")
    end
    local doc_dir = pandoc.path.directory(quarto.doc.input_file)
    local spec = read_file(pandoc.path.join({ doc_dir, src }))
    if not spec then
      error("stepviz: cannot read " .. src)
    end
    local code = pandoc.utils.stringify(kwargs["code"] or "")

    if not quarto.doc.is_format("html:js") then
      if quarto.doc.is_format("latex") or quarto.doc.is_format("beamer") then
        local options = {}
        for _, key in ipairs({ "text", "layout", "code-position", "view", "path", "analysis" }) do
          local v = pandoc.utils.stringify(kwargs[key] or ""):gsub("[^%w-]", "")
          if v ~= "" then options[#options + 1] = key .. "=" .. v end
        end
        local pdf, count = static_pages(doc_dir, src, spec, code, options)
        if pdf then
          if quarto.doc.is_format("beamer") then
            -- One overlay per step: each click in the PDF viewer shows the next step
            local parts = {}
            for k = 1, count do
              parts[#parts + 1] = string.format("\\only<%d>{%s}", k, latex_image(pdf, k, "0.82\\textheight"))
            end
            return pandoc.RawBlock("latex", "\\begin{center}" .. table.concat(parts, "%\n") .. "\\end{center}")
          end
          -- Plain PDF: pdf="all" prints every step, otherwise the final state
          local which = pandoc.utils.stringify(kwargs["pdf"] or "last")
          local pages = {}
          if which == "all" then
            for k = 1, count do pages[#pages + 1] = latex_image(pdf, k, "0.4\\textheight") end
          else
            pages[1] = latex_image(pdf, which == "first" and 1 or count, "0.45\\textheight")
          end
          return pandoc.RawBlock("latex", "\\begin{center}" .. table.concat(pages, "\n\n\\medskip\n") .. "\\end{center}")
        end
      end
      return pandoc.Para({ pandoc.Emph({ pandoc.Str("[Interactive animation: see the web version]") }) })
    end

    add_dependencies()
    -- Keep "</script>" in the JSON from closing the tag early
    spec = spec:gsub("</", "<\\/")
    -- Layout from the shortcode: code="false", text="false", layout="side|stacked|drawing",
    -- code-position="text|right|below"
    local attrs = ""
    local function attr(name, value)
      if value ~= "" then attrs = attrs .. string.format(' data-%s="%s"', name, value) end
    end
    -- aside="false" / aside-position="..." are the same as code="false" / code-position="..."
    if pandoc.utils.stringify(kwargs["aside"] or "") == "false" then code = "false" end
    if pandoc.utils.stringify(kwargs["code-position"] or "") == "" and kwargs["aside-position"] then
      kwargs["code-position"] = kwargs["aside-position"]
    end
    attr("code", code == "false" and "false" or "")
    attr("text", pandoc.utils.stringify(kwargs["text"] or "") == "false" and "false" or "")
    attr("layout", pandoc.utils.stringify(kwargs["layout"] or ""):gsub("[^%w-]", ""))
    attr("code-position", pandoc.utils.stringify(kwargs["code-position"] or ""):gsub("[^%w-]", ""))
    attr("view", pandoc.utils.stringify(kwargs["view"] or ""):gsub("[^%w-]", ""))
    attr("path", pandoc.utils.stringify(kwargs["path"] or ""):gsub("[^%d]", ""))
    attr("analysis", pandoc.utils.stringify(kwargs["analysis"] or ""):gsub("[^%w]", ""))
    return pandoc.RawBlock("html",
      '<div class="stepviz" tabindex="0"' .. attrs .. '><script type="application/json" class="stepviz-spec">'
      .. spec .. '</script></div>')
  end,
}
