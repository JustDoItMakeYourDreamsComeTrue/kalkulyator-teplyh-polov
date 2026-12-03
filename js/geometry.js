/* Геометрия плана в метрах. Полосы и кабель используют одну область укладки. */
(function (root) {
  const WF = root.WF = root.WF || {};
  const EPS = 1e-7;

  function ellipse(cx, cy, rx, ry, from, sweep, count) {
    return Array.from({ length: count }, function (_, i) {
      const angle = from + sweep * i / (Math.abs(sweep) < 2 * Math.PI ? count - 1 : count);
      return { x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle) };
    });
  }

  function rotate(p, cx, cy, degrees) {
    const a = degrees * Math.PI / 180;
    const x = p.x - cx;
    const y = p.y - cy;
    return { x: cx + x * Math.cos(a) - y * Math.sin(a), y: cy + x * Math.sin(a) + y * Math.cos(a) };
  }

  function itemOutline(o) {
    const cx = o.x + o.w / 2;
    const cy = o.y + o.h / 2;
    let points;
    if (o.kind === "circle") points = ellipse(cx, cy, o.w / 2, o.h / 2, 0, 2 * Math.PI, 48);
    else if (o.kind === "semicircle") points = ellipse(cx, o.y, o.w / 2, o.h, 0, Math.PI, 25);
    else points = WF.rectShape(o.w, o.h).map(function (p) { return { x: o.x + p.x, y: o.y + p.y }; });
    return points.map(function (p) { return rotate(p, cx, cy, o.angle || 0); });
  }

  function project(p, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    return { x: a.x + t * dx, y: a.y + t * dy };
  }

  function nearestEdge(p, points) {
    let best;
    let min = Infinity;
    points.forEach(function (a, i) {
      const b = points[(i + 1) % points.length];
      const q = project(p, a, b);
      const d = (p.x - q.x) ** 2 + (p.y - q.y) ** 2;
      if (d < min) { best = { point: q, a: a, b: b, index: i }; min = d; }
    });
    return best;
  }

  function edges(points, pad) {
    return points.map(function (p, i) {
      const q = points[(i + 1) % points.length];
      return { a: p, b: q, pad: pad, lo: Math.min(p.y, q.y), hi: Math.max(p.y, q.y) };
    });
  }

  function scan(list, y) {
    const xs = [];
    list.forEach(function (e) {
      if (e.lo <= y && y < e.hi) xs.push(e.a.x + (e.b.x - e.a.x) * (y - e.a.y) / (e.b.y - e.a.y));
    });
    xs.sort(function (a, b) { return a - b; });
    const spans = [];
    for (let i = 0; i + 1 < xs.length; i += 2) spans.push([xs[i], xs[i + 1]]);
    return spans;
  }

  // Проекция капсулы вокруг ребра на горизонтальную полосу.
  function edgeRange(e, y0, y1) {
    const r = e.pad;
    if (y1 < e.lo - r + EPS || y0 > e.hi + r - EPS) return null;
    const samples = [e.a.y, e.b.y, y0, y1, y0 - r, y1 + r];
    const dy = e.b.y - e.a.y;
    const dx = e.b.x - e.a.x;
    const n = r * dx * Math.sign(dy) / (Math.hypot(dx, dy) || 1);
    samples.push(y0 + n, y0 - n, y1 + n, y1 - n);
    let lo = Infinity;
    let hi = -Infinity;
    samples.forEach(function (y) {
      if (y < e.lo - EPS || y > e.hi + EPS) return;
      const d = Math.max(y0 - y, y - y1, 0);
      if (d > r + EPS) return;
      const x = dy ? e.a.x + dx * (y - e.a.y) / dy : e.a.x;
      const extra = Math.sqrt(Math.max(0, r * r - d * d));
      lo = Math.min(lo, x - extra, dy ? Infinity : e.b.x - extra);
      hi = Math.max(hi, x + extra, dy ? -Infinity : e.b.x + extra);
    });
    return hi > lo + EPS ? [lo, hi] : null;
  }

  function subtract(spans, blocked) {
    blocked.sort(function (a, b) { return a[0] - b[0]; });
    const out = [];
    spans.forEach(function (span) {
      let x = span[0];
      for (const hole of blocked) {
        if (hole[1] <= x) continue;
        if (hole[0] >= span[1]) break;
        if (hole[0] > x + EPS) out.push([x, hole[0]]);
        x = Math.max(x, hole[1]);
        if (x >= span[1]) break;
      }
      if (x < span[1] - EPS) out.push([x, span[1]]);
    });
    return out;
  }

  function makeZone(input) {
    const scale = input.areaMode === "percent" ? Math.sqrt(input.percent / 100) : 1;
    const room = input.shape;
    const rect = { x: input.length * (1 - scale) / 2, y: input.width * (1 - scale) / 2, w: input.length * scale, h: input.width * scale };
    const items = input.obstacles.filter(function (o) { return input.areaMode !== "percent" || o.kind !== "furniture"; });
    const outlines = items.map(itemOutline);

    function section(transposed) {
      const flip = function (p) { return { x: p.y, y: p.x }; };
      const walls = edges(transposed ? room.map(flip) : room, input.wallGap);
      const holes = outlines.map(function (outline, i) {
        return edges(transposed ? outline.map(flip) : outline, items[i].gap);
      });
      const boundaries = walls.concat(...holes);
      const box = transposed ? { x: rect.y, y: rect.x, w: rect.h, h: rect.w } : rect;

      function spans(y0, y1) {
        if (y0 < box.y - EPS || y1 > box.y + box.h + EPS) return [];
        const y = (y0 + y1) / 2;
        const inside = scan(walls, y).map(function (span) {
          return [Math.max(span[0], box.x), Math.min(span[1], box.x + box.w)];
        }).filter(function (span) { return span[1] > span[0]; });
        if (!inside.length) return inside;
        const blocked = holes.flatMap(function (hole) { return scan(hole, y); });
        boundaries.forEach(function (e) {
          const range = edgeRange(e, y0, y1);
          if (range) blocked.push(range);
        });
        return subtract(inside, blocked);
      }
      return { box: box, spans: spans };
    }

    const horizontal = section(false);
    const vertical = section(true);
    function measure(y0, height, getSpans) {
      const rows = Math.max(1, Math.ceil(height / Math.max(0.012, height / 700)));
      const dy = height / rows;
      let area = 0;
      for (let i = 0; i < rows; i++) {
        getSpans(y0 + (i + 0.5) * dy).forEach(function ([a, b]) { area += (b - a) * dy; });
      }
      return area;
    }
    const area = measure(rect.y, rect.h, function (y) { return horizontal.spans(y, y); });
    const floorEdges = edges(room, 0);
    const cutouts = outlines.flatMap(function (outline, i) {
      return ["circle", "semicircle", "cutout"].includes(items[i].kind) ? [edges(outline, 0)] : [];
    });
    const floorArea = cutouts.length ? measure(0, input.width, function (y) {
      return subtract(scan(floorEdges, y), cutouts.flatMap(function (hole) { return scan(hole, y); }));
    }) : Math.abs(WF.polygonArea(room));
    function contains(p) {
      return horizontal.spans(p.y, p.y).some(function (span) { return p.x >= span[0] && p.x <= span[1]; });
    }
    return { rect: rect, obstacles: items, area: area, floorArea: floorArea, horizontal: horizontal, vertical: vertical, contains: contains };
  }

  function segmentsCross(a, b, c, d) {
    function cross(p, q, r) {
      return (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    }
    const c1 = cross(a, b, c);
    const c2 = cross(a, b, d);
    const c3 = cross(c, d, a);
    const c4 = cross(c, d, b);
    function touches(side, p, q, r) {
      return Math.abs(side) < 1e-8 && r.x >= Math.min(p.x, q.x) - 1e-8 && r.x <= Math.max(p.x, q.x) + 1e-8 &&
        r.y >= Math.min(p.y, q.y) - 1e-8 && r.y <= Math.max(p.y, q.y) + 1e-8;
    }
    if (touches(c1, a, b, c) || touches(c2, a, b, d) || touches(c3, c, d, a) || touches(c4, c, d, b)) return true;
    return (c1 > 0) !== (c2 > 0) && (c3 > 0) !== (c4 > 0);
  }

  function selfCross(pts) {
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const adjacent = Math.abs(i - j) <= 1 || (i === 0 && j === n - 1);
        if (adjacent) continue;
        if (segmentsCross(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) return true;
      }
    }
    return false;
  }

  function minEdge(pts) {
    let m = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      m = Math.min(m, Math.hypot(a.x - b.x, a.y - b.y));
    }
    return m;
  }

  function shapeOk(pts) {
    if (!pts || pts.length < 3 || pts.length > 128 || pts.some(function (p) { return !Number.isFinite(p.x) || !Number.isFinite(p.y); })) return false;
    if (Math.abs(WF.polygonArea(pts)) < 0.35 || minEdge(pts) < 0.015) return false;
    const xs = pts.map(function (p) { return p.x; });
    const ys = pts.map(function (p) { return p.y; });
    const extents = [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
    if (extents.some(function (size) { return size < 0.8 - 1e-7 || size > 40 + 1e-7; })) return false;
    if (selfCross(pts)) return false;
    return true;
  }

  WF.validShape = shapeOk;
  WF.ellipse = ellipse;
  WF.rotate = rotate;
  WF.itemOutline = itemOutline;
  WF.project = project;
  WF.nearestEdge = nearestEdge;
  WF.makeZone = makeZone;
})(typeof window !== "undefined" ? window : globalThis);
