/*
 * Matrix step generators for stepviz: edit distance, matrix multiplication, Floyd–Warshall.
 * Each returns {kind: "matrix", matrices, steps} for the matrix view.
 */
(function () {
  "use strict";

  const G = window.StepViz.generators;
  const ORANGE = "#eb811b", GREY = "#8a979b", BLUE = "#1e88e5";
  const empty = (rows, cols) => Array.from({length: rows}, () => Array(cols).fill(""));

  /*
   * Edit (Levenshtein) distance DP table.
   * Spec: {generator: "editdistance", a: "kitten", b: "sitting"}
   */
  G.editdistance = function (spec) {
    const a = spec.a, b = spec.b, n = a.length, m = b.length;
    const D = Array.from({length: n + 1}, (_, i) => Array.from({length: m + 1}, (_, j) => i === 0 ? j : j === 0 ? i : 0));
    const choice = empty(n + 1, m + 1);
    const steps = [];

    const base = {};
    for (let i = 0; i <= n; i++) base[`${i},0`] = i;
    for (let j = 0; j <= m; j++) base[`0,${j}`] = j;
    steps.push({
      heading: "Base cases",
      panel: [
        `$D_{i,j}$ = the cheapest way to turn the first $i$ letters of <b>${a}</b> into the first $j$ letters of <b>${b}</b>.`,
        "Row 0 and column 0: turning a word into the empty word (or back) takes one deletion (or insertion) per letter.",
        "Each other cell looks at three neighbours: diagonal (substitute or match), above (delete), left (insert).",
      ],
      set: {D: base},
      lines: [1],
    });

    for (let i = 1; i <= n; i++) {
      for (let j = 1; j <= m; j++) {
        const same = a[i - 1] === b[j - 1];
        const diag = D[i - 1][j - 1] + (same ? 0 : 1), up = D[i - 1][j] + 1, left = D[i][j - 1] + 1;
        let best = "diag", val = diag;
        if (up < val) { best = "up"; val = up; }
        if (left < val) { best = "left"; val = left; }
        D[i][j] = val;
        choice[i][j] = best;

        const from = {diag: [i - 1, j - 1], up: [i - 1, j], left: [i, j - 1]};
        const arrows = Object.entries(from).map(([k, [r, c]]) => ({
          from: ["D", r, c], to: ["D", i, j], color: k === best ? ORANGE : GREY, style: k === best ? "solid" : "dashed",
        }));
        const cells = {[`${i},${j}`]: "current"};
        for (const [k, [r, c]] of Object.entries(from)) cells[`${r},${c}`] = k === best ? "chosen" : "dep";
        const formula = same
          ? `$D_{${i},${j}} = D_{${i - 1},${j - 1}} = ${val}$`
          : `$D_{${i},${j}} = 1 + \\min(D_{${i - 1},${j - 1}}, D_{${i - 1},${j}}, D_{${i},${j - 1}}) = 1 + \\min(${D[i - 1][j - 1]}, ${D[i - 1][j]}, ${D[i][j - 1]}) = ${val}$`;
        steps.push({
          heading: `Cell $(${i}, ${j})$`,
          sub: `<b>${a.slice(0, i)}</b> → <b>${b.slice(0, j)}</b>`,
          panel: [
            same
              ? `Letters match: "<b>${a[i - 1]}</b>" = "<b>${b[j - 1]}</b>". Copy the diagonal, no extra cost.`
              : `Letters differ: "<b>${a[i - 1]}</b>" ≠ "<b>${b[j - 1]}</b>". Take the cheapest neighbour and add 1.`,
            formula,
            `Chosen: <b>${same ? "match" : {diag: "substitute", up: "delete", left: "insert"}[best]}</b> (orange arrow).`,
          ],
          set: {D: {[`${i},${j}`]: val}},
          cells: {D: cells},
          rows: {D: [i]}, cols: {D: [j]},
          arrows,
          lines: same ? [2, 3, 4] : [2, 3, 5],
        });
      }
    }

    // Walk back from the bottom-right corner to recover the edits
    const pathCells = {}, ops = [], arrows = [];
    let i = n, j = m;
    pathCells[`${i},${j}`] = "path";
    while (i > 0 || j > 0) {
      let pi = i, pj = j, op;
      const c = i === 0 ? "left" : j === 0 ? "up" : choice[i][j];
      if (c === "diag") {
        pi--; pj--;
        op = a[i - 1] === b[j - 1] ? null : `substitute <b>${a[i - 1]}</b> → <b>${b[j - 1]}</b>`;
      } else if (c === "up") {
        pi--; op = `delete <b>${a[i - 1]}</b>`;
      } else {
        pj--; op = `insert <b>${b[j - 1]}</b>`;
      }
      if (op) ops.unshift(op);
      arrows.push({from: ["D", pi, pj], to: ["D", i, j], color: "#c0392b"});
      i = pi; j = pj;
      pathCells[`${i},${j}`] = "path";
    }
    steps.push({
      heading: `Edit distance = ${D[n][m]}`,
      panel: [
        `Following the chosen arrows back from the corner gives the ${ops.length} edits:`,
        ops.map((o, k) => `${k + 1}. ${o}`).join("<br>"),
      ],
      cells: {D: pathCells},
      arrows,
      lines: [6],
    });

    return {
      kind: "matrix",
      title: spec.title || `Edit distance: ${a} → ${b}`,
      header: spec.header,
      matrices: [{
        id: "D",
        rowLabels: ["ε", ...a], colLabels: ["ε", ...b],
        values: empty(n + 1, m + 1),
      }],
      steps,
      codeTitle: "Edit distance",
      code: [
        "D[i][0] = i;  D[0][j] = j",
        "for i in 1..n:",
        "    for j in 1..m:",
        "        if a[i] == b[j]: D[i][j] = D[i-1][j-1]",
        "        else: D[i][j] = 1 + min(D[i-1][j-1], D[i-1][j], D[i][j-1])",
        "walk back from D[n][m] to read the edits",
      ],
    };
  };

  /*
   * Matrix multiplication C = A × B, one output cell per step.
   * Spec: {generator: "matmul", A: [[...]], B: [[...]]}
   */
  G.matmul = function (spec) {
    const A = spec.A, B = spec.B, n = A.length, k = B.length, p = B[0].length;
    if (A[0].length !== k) throw new Error("matmul: A's columns must equal B's rows");
    const steps = [{
      heading: "C = A × B",
      panel: [
        `$A$ is $${n} \\times ${k}$ and $B$ is $${k} \\times ${p}$, so $C$ is $${n} \\times ${p}$.`,
        "$C_{i,j} = \\sum_k A_{i,k} B_{k,j}$: row $i$ of $A$ times column $j$ of $B$.",
      ],
    }];
    const C = empty(n, p);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < p; j++) {
        let sum = 0;
        const terms = [];
        const cellsA = {}, cellsB = {};
        for (let t = 0; t < k; t++) {
          sum += A[i][t] * B[t][j];
          terms.push(`${A[i][t]} \\cdot ${B[t][j]}`);
          cellsA[`${i},${t}`] = "dep";
          cellsB[`${t},${j}`] = "dep";
        }
        C[i][j] = sum;
        steps.push({
          heading: `$C_{${i + 1},${j + 1}}$`,
          sub: `row ${i + 1} of $A$ · column ${j + 1} of $B$`,
          panel: [`$C_{${i + 1},${j + 1}} = ${terms.join(" + ")} = ${sum}$`],
          set: {C: {[`${i},${j}`]: sum}},
          cells: {A: cellsA, B: cellsB, C: {[`${i},${j}`]: "current"}},
          rows: {A: [i]}, cols: {B: [j]},
          lines: [1, 2, 3],
        });
      }
    }
    const all = {};
    for (let i = 0; i < n; i++) for (let j = 0; j < p; j++) all[`${i},${j}`] = "good";
    steps.push({heading: "Done", panel: [`All ${n * p} entries computed with ${n * p * k} multiplications.`], cells: {C: all}});

    return {
      kind: "matrix",
      title: spec.title || "Matrix multiplication",
      header: spec.header,
      matrices: [
        {id: "A", title: "A", values: A, op: "×"},
        {id: "B", title: "B", values: B, op: "="},
        {id: "C", title: "C", values: C.map(r => r.map(() => ""))},
      ],
      steps,
      codeTitle: "Matrix multiplication",
      code: [
        "for i in rows(A):",
        "    for j in columns(B):",
        "        C[i][j] = sum(A[i][k] * B[k][j] for k)",
      ],
    };
  };

  /*
   * Floyd–Warshall all-pairs shortest paths, one intermediate node per step.
   * Spec: {generator: "floydwarshall", nodes: ["A", ...], edges: [[from, to, w], ...], directed,
   *        positions: {A: [x, y], ...}}
   * With "positions" the graph is drawn next to the matrix: the two distances being added in a
   * round light up in the graph in the same colours as the matrix arrows, and hovering a cell
   * shows its current shortest path.
   */
  G.floydwarshall = function (spec) {
    const V = spec.nodes, n = V.length, idx = Object.fromEntries(V.map((v, i) => [v, i]));
    const INF = Infinity, show = d => d === INF ? "∞" : d, tex = d => d === INF ? "\\infty" : d;
    const D = Array.from({length: n}, (_, i) => Array.from({length: n}, (_, j) => i === j ? 0 : INF));
    const next = Array.from({length: n}, () => Array(n).fill(null));
    for (const [u, v, w] of spec.edges) {
      const pairs = spec.directed === false ? [[u, v], [v, u]] : [[u, v]];
      for (const [a, b] of pairs) {
        if (w < D[idx[a]][idx[b]]) { D[idx[a]][idx[b]] = w; next[idx[a]][idx[b]] = idx[b]; }
      }
    }
    const withGraph = !!spec.positions;

    // Current shortest path i -> j as node names, from the "next hop" table
    const pathOf = (i, j) => {
      if (D[i][j] === INF || i === j) return null;
      const path = [V[i]];
      let u = i, guard = 0;
      while (u !== j && guard++ < n) { u = next[u][j]; path.push(V[u]); }
      return path;
    };
    const hoverAll = () => {
      if (!withGraph) return undefined;
      const map = {};
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const path = pathOf(i, j);
        if (path) map[`${i},${j}`] = {path, label: `$d_{${V[i]},${V[j]}} = ${D[i][j]}$: $${path.join(" \\to ")}$`};
      }
      return {D: map};
    };

    const start = {};
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) start[`${i},${j}`] = show(D[i][j]);
    const steps = [{
      heading: "Start: direct edges",
      panel: [
        "$d_{i,j}$ starts as the weight of the edge $i \\to j$ ($\\infty$ if there is none, $0$ on the diagonal).",
        "Step $k$ asks for every pair: is it shorter to go through node $k$? " +
          "$d_{i,j} \\leftarrow \\min(d_{i,j},\\ d_{i,k} + d_{k,j})$",
      ],
      set: {D: start},
      hover: hoverAll(),
      lines: [1],
    }];

    for (let k = 0; k < n; k++) {
      const set = {}, cells = {}, arrows = [], lines = [], routes = [];
      for (let t = 0; t < n; t++) { cells[`${k},${t}`] = "dep"; cells[`${t},${k}`] = "dep"; }
      // Decide all updates of this round against the values at its start
      const updates = [];
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          if (i === k || j === k || i === j) continue;
          const via = D[i][k] + D[k][j];
          if (via < D[i][j]) updates.push({i, j, via, old: D[i][j], left: pathOf(i, k), right: pathOf(k, j)});
        }
      }
      for (const {i, j, via, old, left, right} of updates) {
        lines.push(`<div class="sv-candidate sv-chosen">$d_{${V[i]},${V[j]}} = \\min(${tex(old)},\\ ${D[i][k]} + ${D[k][j]}) = ${via}$</div>`);
        set[`${i},${j}`] = via;
        cells[`${i},${j}`] = "good";
        arrows.push({from: ["D", i, k], to: ["D", i, j], color: BLUE}, {from: ["D", k, j], to: ["D", i, j], color: ORANGE});
        if (left) routes.push({path: left, color: BLUE});
        if (right) routes.push({path: right, color: ORANGE});
      }
      for (const {i, j, via} of updates) { D[i][j] = via; next[i][j] = next[i][k]; }

      steps.push({
        heading: `Through node $${V[k]}$`,
        sub: `$k = ${k + 1}$ of $${n}$`,
        panel: [`Row and column $${V[k]}$ are the routes into and out of $${V[k]}$.` +
          (withGraph && updates.length ? " In the graph: <span style=\"color:#1e88e5\">blue</span> = $i \\to k$, <span style=\"color:#eb811b\">orange</span> = $k \\to j$." : "")].concat(
          lines.length ? lines : [`No pair gets shorter by going through $${V[k]}$.`]),
        set: {D: set},
        cells: {D: cells},
        rows: {D: [k]}, cols: {D: [k]},
        arrows,
        routes,
        nodes: {[V[k]]: {state: "current", badge: "k"}},
        hover: hoverAll(),
        lines: updates.length ? [2, 3, 4, 5, 6, 7] : [2, 3, 4, 5],
      });
    }
    steps.push({
      heading: "All shortest distances",
      panel: [`After ${n} rounds, $d_{i,j}$ is the length of the shortest path from $i$ to $j$.`].concat(
        withGraph ? ["<b>Hover over any cell</b> to see that path in the graph."] : []),
      hover: hoverAll(),
    });

    const result = {
      kind: "matrix",
      title: spec.title || "Floyd–Warshall",
      header: spec.header,
      matrices: [{id: "D", rowLabels: V, colLabels: V, values: empty(n, n)}],
      steps,
      codeTitle: "Floyd–Warshall",
      code: [
        "d = edge weights (∞ if no edge, 0 on the diagonal)",
        "for k in V:",
        "    for i in V:",
        "        for j in V:",
        "            if d[i][k] + d[k][j] < d[i][j]:",
        "                d[i][j] = d[i][k] + d[k][j]",
        "                next[i][j] = next[i][k]",
      ],
    };
    if (withGraph) {
      const nodes = {};
      for (const v of V) nodes[v] = {x: spec.positions[v][0], y: spec.positions[v][1]};
      result.graph = {nodes, edges: spec.edges, directed: spec.directed !== false};
    }
    return result;
  };
})();
