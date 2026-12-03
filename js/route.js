/* Связная раскладка: замкнутые ячейки объединяются попарной заменой рёбер. */
(function (root) {
  const WF = root.WF = root.WF || {};

  function routes(section, step, offsetX, offsetY, transpose) {
    const { box, spans } = section;
    const size = 2 * step;
    const x0 = box.x + offsetX * size;
    const y0 = box.y + offsetY * size;
    const nx = Math.floor((box.x + box.w - x0 + 1e-7) / size);
    const ny = Math.floor((box.y + box.h - y0 + 1e-7) / size);
    if (nx <= 0 || ny <= 0) return [];
    const grid = new Int32Array(nx * ny).fill(-1);
    const cells = [];
    const links = [];
    const parents = [];
    for (let j = 0; j < ny; j++) {
      const y = y0 + j * size;
      spans(y, y + size).forEach(function ([left, right]) {
        const first = Math.max(0, Math.ceil((left - x0 - 1e-7) / size));
        const last = Math.min(nx - 1, Math.floor((right - x0 + 1e-7) / size) - 1);
        for (let i = first; i <= last; i++) {
          grid[j * nx + i] = cells.length;
          parents.push(cells.length);
          const k = links.length;
          links.push([k + 1, k + 3], [k, k + 2], [k + 1, k + 3], [k, k + 2]);
          cells.push({ x: x0 + (2 * i + 0.5) * step, y: y + step / 2 });
        }
      });
    }

    function find(k) {
      while (parents[k] !== k) { parents[k] = parents[parents[k]]; k = parents[k]; }
      return k;
    }

    function replace(a, old, next) { links[a][links[a][0] === old ? 0 : 1] = next; }

    function join(a, b, a0, a1, b0, b1) {
      if (a < 0 || b < 0 || find(a) === find(b)) return;
      parents[find(b)] = find(a);
      const p = 4 * a + a0;
      const q = 4 * a + a1;
      const r = 4 * b + b0;
      const s = 4 * b + b1;
      replace(p, q, r);
      replace(q, p, s);
      replace(r, s, p);
      replace(s, r, q);
    }

    for (let j = 0; j < ny; j++) {
      for (let i = 1; i < nx; i++) join(grid[j * nx + i - 1], grid[j * nx + i], 1, 2, 0, 3);
    }
    for (let j = 1; j < ny; j++) {
      for (let k = 0; k < nx; k++) {
        const i = j % 2 ? nx - 1 - k : k;
        join(grid[(j - 1) * nx + i], grid[j * nx + i], 3, 2, 0, 1);
      }
    }

    const visited = new Uint8Array(links.length);
    const loops = [];
    for (let first = 0; first < links.length; first++) {
      if (visited[first]) continue;
      const points = [];
      let k = first;
      let prev = -1;
      while (!visited[k]) {
        visited[k] = 1;
        const c = cells[Math.floor(k / 4)];
        const x = c.x + (k % 4 === 1 || k % 4 === 2 ? step : 0);
        const y = c.y + (k % 4 >= 2 ? step : 0);
        points.push(transpose ? { x: y, y: x } : { x: x, y: y });
        const next = links[k][links[k][0] === prev ? 1 : 0];
        prev = k;
        k = next;
      }
      loops.push(roundLoop(points, step * 0.42));
    }
    loops.sort(function (a, b) { return b.length - a.length; });
    loops.totalLength = loops.reduce(function (sum, loop) { return sum + loop.length; }, 0);
    return loops;
  }

  function distance(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

  function roundLoop(points, radius) {
    const corners = [];
    const n = points.length;
    points.forEach(function (p, i) {
      const a = points[(i + n - 1) % n];
      const b = points[(i + 1) % n];
      if (a.x === b.x || a.y === b.y || Math.abs(a.x - b.x) < 1e-7 || Math.abs(a.y - b.y) < 1e-7) return;
      const ux = (a.x - p.x) / distance(a, p);
      const uy = (a.y - p.y) / distance(a, p);
      const vx = (b.x - p.x) / distance(b, p);
      const vy = (b.y - p.y) / distance(b, p);
      for (let k = 0; k <= 6; k++) {
        const angle = k * Math.PI / 12;
        corners.push({ x: p.x + radius * (ux * (1 - Math.sin(angle)) + vx * (1 - Math.cos(angle))),
          y: p.y + radius * (uy * (1 - Math.sin(angle)) + vy * (1 - Math.cos(angle))) });
      }
    });
    const lengths = [0];
    corners.forEach(function (p, i) { lengths.push(lengths[i] + distance(p, corners[(i + 1) % corners.length])); });
    return { points: corners, lengths: lengths, length: lengths[lengths.length - 1] };
  }

  function at(loop, meters) {
    const d = (meters % loop.length + loop.length) % loop.length;
    let lo = 0;
    let hi = loop.points.length;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (loop.lengths[mid] <= d) lo = mid;
      else hi = mid;
    }
    const a = loop.points[lo];
    const b = loop.points[hi % loop.points.length];
    const t = (d - loop.lengths[lo]) / (loop.lengths[hi] - loop.lengths[lo]);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, next: hi, prev: lo, d: d };
  }

  function slice(loop, from, length, dir) {
    const start = at(loop, from);
    const end = at(loop, from + dir * length);
    const points = [{ x: start.x, y: start.y }];
    const n = loop.points.length;
    let i = dir === 1 ? start.next : start.prev;
    for (let j = 0; j < n; j++, i += dir) {
      const idx = (i + n) % n;
      let d = (loop.lengths[idx] - start.d) * dir;
      if (d < -1e-7) d += loop.length;
      if (d >= length - 1e-7) break;
      if (d > 1e-7) points.push(loop.points[idx]);
    }
    points.push({ x: end.x, y: end.y });
    return points;
  }

  function fit(loops, count, length, gap, target, stat) {
    if (loops.reduce(function (sum, loop) { return sum + Math.floor(loop.length / (length + gap)); }, 0) < count) return null;
    const paths = [];
    for (const loop of loops) {
      const n = Math.min(count - paths.length, Math.floor(loop.length / (length + gap)));
      if (!n) continue;
      const near = paths.length ? stat : target;
      let best = { score: Infinity };
      loop.points.forEach(function (a, i) {
        const b = loop.points[(i + 1) % loop.points.length];
        const p = WF.project(near, a, b);
        const from = loop.lengths[i] + distance(a, p);
        for (const dir of [1, -1]) {
          let score = 3 * distance(p, near);
          for (let j = 1; j < n && score < best.score; j++) score += distance(at(loop, from + dir * j * (length + gap)), stat);
          if (score < best.score) best = { score: score, from: from, dir: dir };
        }
      });
      for (let j = 0; j < n; j++) paths.push(slice(loop, best.from + best.dir * j * (length + gap), length, best.dir));
      if (paths.length === count) return paths;
    }
    return null;
  }

  WF.cableLoops = routes;
  WF.fitCable = fit;
})(typeof window !== "undefined" ? window : globalThis);
