/*
 * Sequence alignment for stepviz: Needleman–Wunsch (global) and Smith–Waterman (local).
 *
 *   {generator: "alignment", mode: "global" | "local", a: "GATTACA", b: "GCATGCU",
 *    scores: {match: 1, mismatch: -1, gap: -1}, step: "cell" | "row"}
 *
 * The score table fills one cell (or one row) per step, with arrows from the three neighbours and
 * the chosen one in orange; the last step traces the alignment back and prints it.
 */
(function () {
  "use strict";

  window.StepViz.generators.alignment = function (spec) {
    const a = String(spec.a || "").toUpperCase(), b = String(spec.b || "").toUpperCase();
    if (!a || !b) throw new Error('alignment: give two sequences as "a" and "b"');
    const local = spec.mode === "local";
    const sc = Object.assign({match: 1, mismatch: -1, gap: -1}, spec.scores || {});
    const byRow = spec.step === "row";
    const n = a.length, m = b.length;
    const S = Array.from({length: n + 1}, () => Array(m + 1).fill(0));
    const from = Array.from({length: n + 1}, () => Array(m + 1).fill(null));
    const name = local ? "Smith–Waterman (local alignment)" : "Needleman–Wunsch (global alignment)";
    const steps = [];

    // Row 0 and column 0: gaps all the way (global), or zeros (local)
    const base = {};
    for (let i = 0; i <= n; i++) { S[i][0] = local ? 0 : i * sc.gap; base[`${i},0`] = S[i][0]; if (i) from[i][0] = "up"; }
    for (let j = 0; j <= m; j++) { S[0][j] = local ? 0 : j * sc.gap; base[`0,${j}`] = S[0][j]; if (j) from[0][j] = "left"; }
    steps.push({
      heading: local ? "Local alignment: start at zero" : "Global alignment: gaps along the edges",
      panel: [
        `Align <b>${a}</b> (rows) with <b>${b}</b> (columns). Scores: match $${sc.match}$, mismatch $${sc.mismatch}$, gap $${sc.gap}$.`,
        local
          ? "Row 0 and column 0 are 0: a local alignment may start anywhere. A cell never goes below 0."
          : `Row 0 and column 0 line a prefix up against nothing, so they cost one gap per letter.`,
        "Each other cell takes the best of three: diagonal (match or mismatch), from above (gap in the column sequence), from the left (gap in the row sequence).",
      ],
      set: {S: base},
      lines: [1],
    });

    let best = {v: 0, i: 0, j: 0};
    const cellStep = (i, j) => {
      const same = a[i - 1] === b[j - 1];
      const diag = S[i - 1][j - 1] + (same ? sc.match : sc.mismatch);
      const up = S[i - 1][j] + sc.gap, left = S[i][j - 1] + sc.gap;
      let v = diag, src = "diag";
      if (up > v) { v = up; src = "up"; }
      if (left > v) { v = left; src = "left"; }
      if (local && v <= 0) { v = 0; src = null; }
      S[i][j] = v;
      from[i][j] = src;
      if (local && v > best.v) best = {v, i, j};
      return {same, diag, up, left, v, src};
    };

    const arrowsFor = (i, j, src) => {
      const nb = {diag: [i - 1, j - 1], up: [i - 1, j], left: [i, j - 1]};
      return Object.entries(nb).map(([k, [r, c]]) => ({
        from: ["S", r, c], to: ["S", i, j], color: k === src ? "orange" : "grey", style: k === src ? "solid" : "dashed",
      }));
    };

    for (let i = 1; i <= n; i++) {
      if (byRow) {
        const set = {}, cells = {};
        for (let j = 1; j <= m; j++) { const r = cellStep(i, j); set[`${i},${j}`] = r.v; cells[`${i},${j}`] = "good"; }
        steps.push({
          heading: `Row ${i}: ${a[i - 1]}`,
          sub: `<b>${a.slice(0, i)}</b> against every prefix of <b>${b}</b>`,
          panel: [`Filled ${m} cells; row maximum $${Math.max(...S[i].slice(1))}$.`],
          set: {S: set}, cells: {S: cells}, rows: {S: [i]}, lines: [2, 3, 4, 5, 6],
        });
        continue;
      }
      for (let j = 1; j <= m; j++) {
        const r = cellStep(i, j);
        const choices = `\\max(${r.diag},\\ ${r.up},\\ ${r.left}${local ? ",\\ 0" : ""})`;
        const cells = {[`${i},${j}`]: "current", [`${i - 1},${j - 1}`]: "dep", [`${i - 1},${j}`]: "dep", [`${i},${j - 1}`]: "dep"};
        if (r.src) cells[{diag: `${i - 1},${j - 1}`, up: `${i - 1},${j}`, left: `${i},${j - 1}`}[r.src]] = "chosen";
        steps.push({
          heading: `Cell $(${i}, ${j})$`,
          sub: `${a[i - 1]} vs ${b[j - 1]}: ${r.same ? "match" : "mismatch"}`,
          panel: [
            `Diagonal $${S[i - 1][j - 1]} + (${r.same ? sc.match : sc.mismatch}) = ${r.diag}$, ` +
              `from above $${S[i - 1][j]} + (${sc.gap}) = ${r.up}$, from the left $${S[i][j - 1]} + (${sc.gap}) = ${r.left}$.`,
            `$S_{${i},${j}} = ${choices} = ${r.v}$` + (local && r.v === 0 ? " (a local alignment can restart here)" : ""),
          ],
          set: {S: {[`${i},${j}`]: r.v}},
          cells: {S: cells},
          arrows: arrowsFor(i, j, r.src),
          lines: local ? [2, 3, 4, 5, 6, 7] : [2, 3, 4, 5, 6],
        });
      }
    }

    // Trace back: global from the corner to (0,0); local from the best cell until a 0
    let i = local ? best.i : n, j = local ? best.j : m;
    const top = [], mid = [], bottom = [], path = {[`${i},${j}`]: "path"}, arrows = [];
    while (local ? (i > 0 && j > 0 && S[i][j] > 0) : (i > 0 || j > 0)) {
      const src = i === 0 ? "left" : j === 0 ? "up" : from[i][j];
      let pi = i, pj = j;
      if (src === "diag") {
        top.unshift(a[i - 1]); bottom.unshift(b[j - 1]); mid.unshift(a[i - 1] === b[j - 1] ? "|" : "·"); pi--; pj--;
      } else if (src === "up") {
        top.unshift(a[i - 1]); bottom.unshift("-"); mid.unshift(" "); pi--;
      } else {
        top.unshift("-"); bottom.unshift(b[j - 1]); mid.unshift(" "); pj--;
      }
      arrows.push({from: ["S", pi, pj], to: ["S", i, j], color: "red"});
      i = pi; j = pj;
      path[`${i},${j}`] = "path";
    }
    const score = local ? best.v : S[n][m];
    const matches = mid.filter(c => c === "|").length;
    steps.push({
      heading: local ? `Best local alignment: score ${score}` : `Alignment score ${score}`,
      panel: [
        local
          ? `Start at the highest cell (${score}) and follow the arrows back until a 0.`
          : "Follow the chosen arrows back from the bottom-right corner to the top-left.",
        `<pre class="sv-alignment">${top.join("")}\n${mid.join("")}\n${bottom.join("")}</pre>`,
        `${matches} matches over ${top.length} columns` + (top.length ? ` (${Math.round(100 * matches / top.length)}% identity).` : "."),
      ],
      cells: {S: path},
      arrows,
      lines: local ? [8] : [7],
    });

    return {
      kind: "matrix",
      title: spec.title || `${name}: ${a} / ${b}`,
      header: spec.header || [`match $${sc.match}$`, `mismatch $${sc.mismatch}$`, `gap $${sc.gap}$`],
      matrices: [{id: "S", rowLabels: ["–", ...a], colLabels: ["–", ...b], values: Array.from({length: n + 1}, () => Array(m + 1).fill(""))}],
      steps,
      playDelay: spec.playDelay || (byRow ? 1400 : 700),
      codeTitle: local ? "Smith–Waterman" : "Needleman–Wunsch",
      code: local ? [
        "S[i][0] = 0;  S[0][j] = 0",
        "for i in 1..n:",
        "    for j in 1..m:",
        "        diag = S[i-1][j-1] + (a[i] == b[j] ? match : mismatch)",
        "        up = S[i-1][j] + gap;  left = S[i][j-1] + gap",
        "        S[i][j] = max(diag, up, left, 0)",
        "        remember the highest cell",
        "trace back from the highest cell until a 0",
      ] : [
        "S[i][0] = i * gap;  S[0][j] = j * gap",
        "for i in 1..n:",
        "    for j in 1..m:",
        "        diag = S[i-1][j-1] + (a[i] == b[j] ? match : mismatch)",
        "        up = S[i-1][j] + gap;  left = S[i][j-1] + gap",
        "        S[i][j] = max(diag, up, left)",
        "trace back from S[n][m] to S[0][0]",
      ],
    };
  };
})();
