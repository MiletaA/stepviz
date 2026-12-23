/*
 * Array generators for stepviz: sorting and binary search.
 * Arrays are drawn as a one-row matrix with bars above the cells ("bars": true).
 *
 *   {generator: "sort", algorithm: "bubble" | "insertion" | "selection" | "quick", values: [5, 2, 9, ...]}
 *   {generator: "binarysearch", values: [sorted numbers], target: 23}
 */
(function () {
  "use strict";

  const G = window.StepViz.generators;
  const key = i => `0,${i}`;
  const cellsOf = map => ({A: Object.fromEntries(Object.entries(map).map(([i, st]) => [key(i), st]))});

  const CODE = {
    bubble: [
      "for end in n-1 down to 1:",
      "    for i in 0 .. end-1:",
      "        if a[i] > a[i+1]:",
      "            swap(a[i], a[i+1])",
      "    a[end] is now in place",
    ],
    insertion: [
      "for i in 1 .. n-1:",
      "    j = i",
      "    while j > 0 and a[j-1] > a[j]:",
      "        swap(a[j-1], a[j])",
      "        j = j - 1",
    ],
    selection: [
      "for i in 0 .. n-2:",
      "    m = index of the smallest of a[i..n-1]",
      "    if a[j] < a[m]: m = j      (scanning j)",
      "    swap(a[i], a[m])",
      "    a[i] is now in place",
    ],
    quick: [
      "quicksort(lo, hi):",
      "    if lo >= hi: return",
      "    pivot = a[hi]; p = lo",
      "    for j in lo .. hi-1:",
      "        if a[j] < pivot: swap(a[p], a[j]); p = p + 1",
      "    swap(a[p], a[hi])        (pivot in place)",
      "    quicksort(lo, p-1); quicksort(p+1, hi)",
    ],
  };

  G.sort = function (spec) {
    const algorithm = spec.algorithm || "bubble";
    if (!CODE[algorithm]) throw new Error(`sort: unknown algorithm "${algorithm}" (bubble, insertion, selection, quick)`);
    const a = spec.values.slice(), n = a.length;
    const sorted = new Set();
    let comparisons = 0, swaps = 0;
    const steps = [{
      heading: "Unsorted",
      panel: [`${n} values. Orange = being compared or moved, green = in its final place.`],
      lines: [],
    }];
    const counts = () => `<span class="sv-muted-text">${comparisons} comparisons, ${swaps} swaps</span>`;
    const withSorted = map => { for (const i of sorted) if (!(i in map)) map[i] = "good"; return map; };

    const compare = (i, j, text, lines, extra = {}) => {
      comparisons++;
      steps.push({
        heading: `Compare $a[${i}]$ and $a[${j}]$`,
        panel: [text, counts()],
        cells: cellsOf(withSorted({...extra, [i]: "current", [j]: "current"})),
        lines,
      });
    };
    const swap = (i, j, text, lines, extra = {}) => {
      if (i === j) return;
      swaps++;
      [a[i], a[j]] = [a[j], a[i]];
      steps.push({
        heading: `Swap $a[${i}]$ and $a[${j}]$`,
        panel: [text, counts()],
        set: {A: {[key(i)]: a[i], [key(j)]: a[j]}},
        cells: cellsOf(withSorted({...extra, [i]: "chosen", [j]: "chosen"})),
        arrows: [{from: ["A", 0, i], to: ["A", 0, j], color: "orange"}, {from: ["A", 0, j], to: ["A", 0, i], color: "orange"}],
        lines,
      });
    };
    const place = (i, text, lines) => {
      sorted.add(i);
      steps.push({heading: `$a[${i}]$ is in place`, panel: [text, counts()], cells: cellsOf(withSorted({})), lines});
    };

    if (algorithm === "bubble") {
      for (let end = n - 1; end > 0; end--) {
        for (let i = 0; i < end; i++) {
          compare(i, i + 1, `$${a[i]} > ${a[i + 1]}$? ${a[i] > a[i + 1] ? "Yes, swap." : "No."}`, [2, 3]);
          if (a[i] > a[i + 1]) swap(i, i + 1, "The larger value bubbles to the right.", [4]);
        }
        place(end, `The largest remaining value, ${a[end]}, has reached the end.`, [5]);
      }
      sorted.add(0);
    } else if (algorithm === "insertion") {
      sorted.add(0);
      for (let i = 1; i < n; i++) {
        let j = i;
        while (j > 0) {
          compare(j - 1, j, `$${a[j - 1]} > ${a[j]}$? ${a[j - 1] > a[j] ? "Yes, move left." : "No, stop."}`, [3]);
          if (a[j - 1] <= a[j]) break;
          swap(j - 1, j, `${a[j]} moves one place left.`, [4, 5]);
          j--;
        }
        for (let k = 0; k <= i; k++) sorted.add(k);
        steps.push({heading: `First ${i + 1} values sorted`, panel: ["The left part is sorted (among itself).", counts()],
          cells: cellsOf(withSorted({})), lines: [1]});
      }
    } else if (algorithm === "selection") {
      for (let i = 0; i < n - 1; i++) {
        let m = i;
        for (let j = i + 1; j < n; j++) {
          compare(m, j, `Is $${a[j]} < ${a[m]}$ (smallest so far)? ${a[j] < a[m] ? "Yes, new smallest." : "No."}`, [2, 3]);
          if (a[j] < a[m]) m = j;
        }
        swap(i, m, `Move the smallest, ${a[m]}, to position ${i}.`, [4]);
        place(i, `${a[i]} is in place.`, [5]);
      }
      sorted.add(n - 1);
    } else {
      const quick = (lo, hi) => {
        if (lo > hi) return;
        if (lo === hi) { place(lo, `A single value is always in place.`, [2]); return; }
        const pivot = a[hi];
        let p = lo;
        const range = {};
        for (let k = lo; k <= hi; k++) range[k] = "dep";
        range[hi] = "path";
        steps.push({heading: `Partition $a[${lo}..${hi}]$`, sub: `pivot = ${pivot}`,
          panel: [`Values smaller than the pivot ${pivot} go to its left.`, counts()],
          cells: cellsOf(withSorted({...range})), lines: [3]});
        for (let j = lo; j < hi; j++) {
          compare(j, hi, `$${a[j]} < ${pivot}$? ${a[j] < pivot ? "Yes, move it to the left part." : "No."}`, [4, 5], {...range});
          if (a[j] < pivot) { swap(p, j, `${a[p]} joins the small side.`, [5], {...range}); p++; }
        }
        swap(p, hi, `The pivot ${pivot} goes between the two parts.`, [6], {...range});
        place(p, `Pivot ${a[p]} is in its final place.`, [6]);
        quick(lo, p - 1);
        quick(p + 1, hi);
      };
      quick(0, n - 1);
    }
    for (let i = 0; i < n; i++) sorted.add(i);
    steps.push({heading: "Sorted", panel: [`Done: ${comparisons} comparisons and ${swaps} swaps.`],
      cells: cellsOf(withSorted({})), lines: []});

    const name = {bubble: "Bubble sort", insertion: "Insertion sort", selection: "Selection sort", quick: "Quicksort"}[algorithm];
    return {
      kind: "matrix", title: spec.title || name, header: spec.header,
      matrices: [{id: "A", values: [spec.values.slice()], colLabels: spec.values.map((_, i) => String(i)), bars: true}],
      steps, playDelay: spec.playDelay || 900,
      codeTitle: name, code: CODE[algorithm],
    };
  };

  G.binarysearch = function (spec) {
    const a = spec.values, t = spec.target, n = a.length;
    for (let i = 1; i < n; i++) if (a[i - 1] > a[i]) throw new Error("binarysearch: values must be sorted");
    const steps = [{
      heading: `Find ${t}`,
      panel: ["The array is sorted, so each look at the middle rules out half of what is left."],
      lines: [1],
    }];
    let lo = 0, hi = n - 1, found = -1;
    while (lo <= hi) {
      const mid = Math.floor((lo + hi) / 2);
      const map = {};
      for (let i = 0; i < n; i++) map[i] = i < lo || i > hi ? "muted" : "dep";
      map[mid] = "current";
      const verdict = a[mid] === t ? "Found it." : a[mid] < t ? `${a[mid]} < ${t}: search the right half.` : `${a[mid]} > ${t}: search the left half.`;
      steps.push({
        heading: `Look at $a[${mid}] = ${a[mid]}$`,
        sub: `lo = ${lo}, hi = ${hi}`,
        panel: [`$mid = \\lfloor (${lo} + ${hi}) / 2 \\rfloor = ${mid}$`, verdict],
        cells: cellsOf(map), lines: a[mid] === t ? [2, 3, 4] : a[mid] < t ? [2, 3, 5] : [2, 3, 6],
      });
      if (a[mid] === t) { found = mid; break; }
      if (a[mid] < t) lo = mid + 1; else hi = mid - 1;
    }
    const map = {};
    for (let i = 0; i < n; i++) map[i] = i === found ? "good" : "muted";
    steps.push({
      heading: found >= 0 ? `Found at index ${found}` : "Not found",
      panel: [found >= 0 ? `${steps.length - 1} looks for ${n} values; a linear scan could need ${n}.` : `${t} is not in the array.`],
      cells: cellsOf(map), lines: found >= 0 ? [4] : [7],
    });
    return {
      kind: "matrix", title: spec.title || "Binary search", header: spec.header,
      matrices: [{id: "A", values: [a.slice()], colLabels: a.map((_, i) => String(i)), bars: spec.bars ?? true}],
      steps,
      codeTitle: "Binary search",
      code: [
        "lo = 0; hi = n - 1",
        "while lo <= hi:",
        "    mid = (lo + hi) // 2",
        "    if a[mid] == target: return mid",
        "    elif a[mid] < target: lo = mid + 1",
        "    else: hi = mid - 1",
        "return not found",
      ],
    };
  };
})();
