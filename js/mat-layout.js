/* Раскладка сетки шириной 50 см. Соседние полосы одного рулона
   соединяются на общей кромке, где можно повернуть сетку. */
(function (root) {
  const WF = root.WF = root.WF || {};
  const EPS = 1e-7;
  const MIN_RUN = 0.18;

  function layouts(zone, width) {
    const out = [];
    for (const along of ["x", "y"]) {
      const section = along === "x" ? zone.horizontal : zone.vertical;
      const box = section.box;
      const phases = [0, box.h % width, width / 4, width / 2, width * 0.75];
      zone.obstacles.forEach(function (o) {
        const ys = WF.itemOutline(o).map(function (p) { return along === "x" ? p.y : p.x; });
        phases.push(Math.min(...ys) - o.gap - box.y, Math.max(...ys) + o.gap - box.y);
      });
      const offsets = new Set(phases.map(function (p) { return Math.round(((p % width + width) % width) * 10000) / 10000; }));
      for (const offset of offsets) {
        const rows = [];
        let capacity = 0;
        for (let y = box.y + offset; y + width <= box.y + box.h + EPS; y += width) {
          const row = rows.length;
          rows.push(section.spans(y, y + width).flatMap(function ([lo, hi]) {
            if (hi - lo < MIN_RUN) return [];
            capacity += hi - lo;
            return [{ lo: lo, hi: hi, y: y, row: row }];
          }));
        }
        if (capacity > 0) out.push({ rows: rows, along: along, capacity: capacity });
      }
    }
    return out.sort(function (a, b) { return b.capacity - a.capacity; });
  }

  function trace(lane, side, delta, rows, used) {
    const runs = [];
    let from = side === 1 ? lane.lo : lane.hi;
    let length = 0;
    while (lane) {
      const far = side === 1 ? lane.hi : lane.lo;
      let next = null;
      let to = far;
      let reach = 0;
      for (const candidate of rows[lane.row + delta] || []) {
        if (used.has(candidate)) continue;
        const edge = side === 1 ? Math.min(far, candidate.hi) : Math.max(far, candidate.lo);
        const run = (edge - from) * side;
        const back = side === 1 ? edge - candidate.lo : candidate.hi - edge;
        if (run < MIN_RUN - EPS || back < MIN_RUN - EPS || edge < candidate.lo - EPS || edge > candidate.hi + EPS) continue;
        if (run + back > reach) { next = candidate; to = edge; reach = run + back; }
      }
      runs.push({ lane: lane, from: from, to: to });
      length += Math.abs(to - from);
      lane = next;
      from = to;
      side = -side;
    }
    return { runs: runs, length: length };
  }

  function trim(run, length) {
    const result = [];
    for (const part of run.runs) {
      if (length <= EPS) break;
      const distance = Math.min(length, Math.abs(part.to - part.from));
      result.push({ lane: part.lane, from: part.from, to: part.from + Math.sign(part.to - part.from) * distance });
      length -= distance;
    }
    return result;
  }

  function choose(layout, products, width, target, maxRolls) {
    const used = new Set();
    const packs = [];
    let covered = 0;
    for (let count = 0; count < maxRolls; count++) {
      let best = null;
      for (const row of layout.rows) for (const lane of row) {
        if (used.has(lane)) continue;
        for (const side of [1, -1]) for (const delta of [1, -1]) {
          const run = trace(lane, side, delta, layout.rows, used);
          const product = products.find(function (p) { return p.area <= run.length * width + EPS; });
          if (!product) continue;
          const startU = run.runs[0].from;
          const startV = lane.y + width / 2;
          const start = layout.along === "x" ? { x: startU, y: startV } : { x: startV, y: startU };
          const distance = Math.hypot(start.x - target.x, start.y - target.y);
          if (!best || product.area > best.product.area + EPS ||
              (Math.abs(product.area - best.product.area) < EPS && distance < best.distance)) {
            best = { product: product, runs: run, start: start, distance: distance };
          }
        }
      }
      if (!best) break;
      const runs = trim(best.runs, best.product.area / width);
      runs.forEach(function (part) { used.add(part.lane); });
      covered += best.product.area;
      packs.push({ product: best.product, runs: runs, start: best.start, distance: best.distance });
    }
    if (!packs.length) return null;
    const bands = packs.flatMap(function (pack, i) {
      return pack.runs.map(function (r) {
        const lo = Math.min(r.from, r.to);
        const len = Math.abs(r.to - r.from);
        return layout.along === "x" ? { x: lo, y: r.lane.y, w: len, h: width, circuit: i + 1 }
          : { x: r.lane.y, y: lo, w: width, h: len, circuit: i + 1 };
      });
    });
    return { bands: bands, products: packs.map(function (p) { return p.product; }), area: covered,
      along: layout.along, starts: packs.map(function (pack) { return pack.start; }), distance: packs[0].distance };
  }

  function fitMat(candidates, inventory, width, target, maxRolls = 1) {
    const products = inventory.slice().sort(function (a, b) { return b.area - a.area || a.price - b.price; });
    let best = null;
    let bestScore = -Infinity;
    for (const layout of candidates) {
      if (layout.capacity * width < bestScore - EPS) break;
      const fit = choose(layout, products, width, target, maxRolls);
      if (!fit) continue;
      const score = fit.area - (fit.products.length - 1) * 0.35;
      if (score > bestScore + EPS || (Math.abs(score - bestScore) < EPS && fit.distance < best.distance)) {
        best = fit;
        bestScore = score;
      }
    }
    return best;
  }

  WF.matLayouts = layouts;
  WF.fitMat = fitMat;
})(typeof window !== "undefined" ? window : globalThis);
