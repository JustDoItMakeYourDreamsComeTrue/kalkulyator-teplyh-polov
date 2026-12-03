/* Предварительный расчёт электрического тёплого пола.
   Теплопотери — упрощённый баланс для выбора секции, не энергетический паспорт.
   Поток с поверхности — формула EN 1264: q = 8,92·(ΔT)^1,1.
   Шаг кабеля — как у производителей: h(см) = 100·S / L. */
(function (root) {
  const WF = root.WF = root.WF || {};
  const D = WF;

  function ru(n, digits) {
    const v = Number(n);
    if (!Number.isFinite(v)) return "—";
    const d = digits == null ? 0 : digits;
    const s = v.toFixed(d);
    const parts = s.split(".");
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, " ");
    return d ? parts[0] + "," + parts[1] : parts[0];
  }

  function num(v, fallback) {
    if (v == null || v === "") return fallback;
    const n = Number(String(v).replace(",", ".").replace(/\s/g, ""));
    return Number.isFinite(n) ? n : fallback;
  }

  function clamp(n, a, b) {
    return Math.min(b, Math.max(a, n));
  }

  function cityById(id) {
    for (let i = 0; i < D.CITIES.length; i++) if (D.CITIES[i].id === id) return D.CITIES[i];
    return D.CITIES[0];
  }

  function rectsOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  function overlaps(list) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) if (rectsOverlap(list[i], list[j])) return true;
    }
    return false;
  }

  function gridArea(L, W, obstacles) {
    const cell = 0.025;
    let free = 0;
    for (let x = 0; x < L; x += cell) {
      for (let y = 0; y < W; y += cell) {
        const cx = x + cell / 2;
        const cy = y + cell / 2;
        let hit = false;
        for (let i = 0; i < obstacles.length; i++) {
          const o = obstacles[i];
          if (cx >= o.x && cx <= o.x + o.w && cy >= o.y && cy <= o.y + o.h) { hit = true; break; }
        }
        if (!hit) free += Math.min(cell, L - x) * Math.min(cell, W - y);
      }
    }
    return free;
  }

  function freeArea(L, W, obstacles) {
    const list = obstacles || [];
    if (!list.length) return L * W;
    if (overlaps(list)) return gridArea(L, W, list);
    let occ = 0;
    for (let i = 0; i < list.length; i++) occ += list[i].w * list[i].h;
    return Math.max(0, L * W - occ);
  }

  function rectShape(L, W) {
    return [{ x: 0, y: 0 }, { x: L, y: 0 }, { x: L, y: W }, { x: 0, y: W }];
  }

  function polygonArea(pts) {
    let s = 0;
    if (!pts) return 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      s += a.x * b.y - b.x * a.y;
    }
    return s / 2;
  }

  function ensureCCW(pts) {
    return polygonArea(pts) < 0 ? pts.slice().reverse() : pts.slice();
  }

  function cleanShape(src, L, W) {
    if (!(L > 0) || !(W > 0)) return [];
    if (!Array.isArray(src) || src.length < 3) return rectShape(L, W);
    const pts = [];
    for (let i = 0; i < src.length && pts.length < 128; i++) {
      const x = num(src[i] && src[i].x, NaN);
      const y = num(src[i] && src[i].y, NaN);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const q = { x: clamp(x, -8, Math.max(L, 0) + 8), y: clamp(y, -8, Math.max(W, 0) + 8) };
      const prev = pts[pts.length - 1];
      if (prev && Math.hypot(prev.x - q.x, prev.y - q.y) < 0.005) continue;
      pts.push(q);
    }
    if (pts.length >= 2 && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < 0.005) pts.pop();
    if (pts.length < 3) return rectShape(L, W);
    return ensureCCW(pts);
  }

  function isRectangle(pts, L, W) {
    if (!pts || pts.length !== 4 || !(L > 0) || !(W > 0)) return !pts || pts.length === 0;
    const seen = {};
    for (let i = 0; i < 4; i++) {
      const px = Math.abs(pts[i].x) <= 0.045 ? 0 : (Math.abs(pts[i].x - L) <= 0.045 ? 1 : -1);
      const py = Math.abs(pts[i].y) <= 0.045 ? 0 : (Math.abs(pts[i].y - W) <= 0.045 ? 1 : -1);
      if (px < 0 || py < 0) return false;
      const key = px + "," + py;
      if (seen[key]) return false;
      seen[key] = 1;
    }
    return true;
  }

  function axisRect(pts) {
    if (!pts || pts.length !== 4) return false;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    pts.forEach(function (p) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    });
    return pts.every(function (p) {
      const onX = Math.abs(p.x - minX) <= 0.045 || Math.abs(p.x - maxX) <= 0.045;
      const onY = Math.abs(p.y - minY) <= 0.045 || Math.abs(p.y - maxY) <= 0.045;
      return onX && onY;
    });
  }

  function pointInPoly(x, y, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const yi = pts[i].y;
      const yj = pts[j].y;
      if ((yi > y) === (yj > y)) continue;
      const xCross = (pts[j].x - pts[i].x) * (y - yi) / ((yj - yi) || 1e-12) + pts[i].x;
      if (x < xCross) inside = !inside;
    }
    return inside;
  }

  function scaleShape(pts, L, W) {
    if (!pts || pts.length < 3) return rectShape(L, W);
    let maxX = 0;
    let maxY = 0;
    pts.forEach(function (p) {
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    });
    if (!(maxX > 0) || !(maxY > 0)) return rectShape(L, W);
    return pts.map(function (p) { return { x: p.x / maxX * L, y: p.y / maxY * W }; });
  }

  function surfaceFlux(delta) {
    if (!(delta > 0)) return 0;
    return 8.92 * Math.pow(delta, 1.1);
  }

  function etaOf(underlay, below) {
    if (underlay === "xps50") return 0.92;
    if (underlay === "xps20") return 0.86;
    if (underlay === "foil") return 0.75;
    if (underlay === "none") return below === "heated" ? 0.68 : 0.55;
    return below === "heated" ? 0.72 : 0.6;
  }

  function voltageFactor(voltage, selfReg) {
    const k = clamp(voltage, 200, 240) / 230;
    return selfReg ? (0.55 + 0.45 * k) : (k * k);
  }

  function normalize(raw) {
    const src = raw || {};
    const city = cityById(src.cityId || "moscow");
    const room = D.ROOMS[src.roomType] ? src.roomType : "living";
    const covering = D.COVERINGS[src.covering] ? src.covering : "tile";
    const length = num(src.length, 0);
    const width = num(src.width, 0);
    const obstacles = (Array.isArray(src.obstacles) ? src.obstacles : []).filter(function (o) { return o && num(o.w, 0) >= 0.15 && num(o.h, 0) >= 0.15; }).map(function (o) {
      const kind = ["radiator", "circle", "semicircle", "cutout"].includes(o.kind) ? o.kind : "furniture";
      const defaultGap = kind === "radiator" ? 20 : 10;
      return { name: String(o.name || "Предмет"), kind: kind, x: num(o.x, 0), y: num(o.y, 0),
        w: clamp(num(o.w, 0), 0.15, 40), h: clamp(num(o.h, 0), 0.15, 40),
        angle: num(o.angle, 0) % 360, gap: clamp(num(o.gapCm, defaultGap), 0, 100) / 100 };
    });
    function point(p) {
      const x = p && num(p.x, NaN);
      const y = p && num(p.y, NaN);
      return Number.isFinite(x) && Number.isFinite(y) ? { x: x, y: y } : null;
    }
    const outdoor = src.outdoor === "" || src.outdoor == null ? city.outdoor : num(src.outdoor, city.outdoor);
    return {
      roomType: room,
      cityId: city.id,
      cityName: city.name,
      outdoor: outdoor,
      hdd: city.hdd,
      length: length,
      width: width,
      height: clamp(num(src.height, 2.7), 2.2, 6),
      above: src.above || (room === "balcony" ? "cold" : "heated"),
      below: src.below || (room === "balcony" ? "outdoor" : "heated"),
      insulation: D.U[src.insulation] ? src.insulation : "unknown",
      underlay: src.underlay || "unknown",
      windows: src.windows === "" || src.windows == null ? null : Math.max(0, num(src.windows, 0)),
      goal: src.goal === "main" ? "main" : "comfort",
      covering: covering,
      system: ["mat", "cable", "film"].indexOf(src.system) >= 0 ? src.system : "auto",
      allowMultipleCable: src.allowMultipleCable === true,
      brand: src.brand === "grandmeyer" || src.brand === "either" ? src.brand : "warmehaus",
      screed: src.screed === "yes" || src.screed === "no" ? src.screed : "unknown",
      exposure: ["two", "all", "none"].indexOf(src.exposure) >= 0 ? src.exposure : (room === "balcony" ? "all" : "one"),
      areaMode: src.areaMode === "percent" ? "percent" : "obstacles",
      percent: clamp(num(src.percent, 80), 10, 100),
      obstacles: obstacles,
      wallGap: clamp(num(src.wallGapCm, 10), 0, 100) / 100,
      thermostat: point(src.thermostat),
      sensor: point(src.sensor),
      start: point(src.start),
      voltage: Math.abs(num(src.voltage, 230) - 220) < Math.abs(num(src.voltage, 230) - 230) ? 220 : 230,
      tariff: src.tariff === "" || src.tariff == null ? null : Math.max(0, num(src.tariff, 0)),
      statWall: ["top", "left", "right"].indexOf(src.statWall) >= 0 ? src.statWall : "bottom",
      shape: cleanShape(src.shape, length, width),
      filmWidth: Number(src.filmWidth) === 1 ? 1 : 0.5,
      indoor: src.indoor === "" || src.indoor == null ? null : clamp(num(src.indoor, 20), 10, 30),
      forceLine: src.forceLine || null
    };
  }

  function heatLoss(input, area) {
    const room = D.ROOMS[input.roomType];
    const U = D.U[input.insulation];
    const air = input.indoor == null ? room.air : input.indoor;
    const outdoor = input.outdoor;
    const dT = Math.max(0, air - outdoor);
    const L = input.length;
    const W = input.width;
    const H = input.height;
    const rectRoom = isRectangle(input.shape, L, W);
    const A = area;
    const V = A * H;
    let peri = 2 * (L + W);
    if (!rectRoom && input.shape && input.shape.length) {
      peri = 0;
      for (let i = 0; i < input.shape.length; i++) {
        const a = input.shape[i];
        const b = input.shape[(i + 1) % input.shape.length];
        peri += Math.hypot(a.x - b.x, a.y - b.y);
      }
    }
    const wallGross = peri * H;
    const exposure = input.exposure;
    let externalGross;
    if (exposure === "all" || input.roomType === "balcony") externalGross = wallGross;
    else if (exposure === "two") externalGross = (L + W) * H;
    else if (exposure === "none") externalGross = 0;
    else externalGross = (rectRoom ? Math.max(L, W) : peri / 4) * H;
    const winDefault = externalGross > 0 ? Math.max(0.15, Math.min(externalGross * 0.55, A * room.win)) : 0;
    const windows = input.windows == null ? winDefault : input.windows;
    const win = clamp(windows, 0, externalGross * 0.85);
    const wall = Math.max(0, externalGross - win);
    const aboveCold = input.above === "cold" || input.roomType === "balcony";
    const aboveUnknown = input.above === "unknown";
    const qAbove = aboveCold ? U.ceiling * dT : U.ceiling * (aboveUnknown ? dT * 0.35 : 3);
    let qBelow;
    if (input.below === "ground" || input.below === "outdoor" || input.roomType === "balcony") qBelow = U.floor * dT;
    else if (input.below === "unheated") qBelow = U.floor * dT * 0.6;
    else if (input.below === "unknown") qBelow = U.floor * 4;
    else qBelow = U.floor * 3;
    const trans = U.wall * wall * dT + U.window * win * dT + qAbove * A + qBelow * A;
    const n = (exposure === "all" || input.roomType === "balcony") ? room.n : Math.min(room.n, 0.4);
    const vent = 0.34 * n * V * dT;
    const watts = (trans + vent) * 1.1;
    let hdd = input.hdd;
    let hddEstimated = false;
    if (hdd == null) {
      hdd = Math.max(600, Math.round((18 - outdoor) * 190));
      hddEstimated = true;
    }
    return {
      watts: watts,
      transmission: trans,
      ventilation: vent,
      delta: dT,
      volume: V,
      windows: win,
      windowsAssumed: input.windows == null,
      airChange: n,
      exposure: exposure,
      air: air,
      outdoor: outdoor,
      hdd: hdd,
      hddEstimated: hddEstimated,
      wall: wall,
      uName: U.name
    };
  }

  function targetDensity(input, loss, area, eta, covering) {
    const table = input.goal === "main" ? D.MAIN_Q : D.COMFORT_Q;
    let q = table[input.roomType] || 140;
    if (input.insulation === "poor") q += 15;
    if (input.insulation === "excellent" || input.insulation === "good") q -= 10;
    if (input.below === "ground" || input.below === "outdoor" || input.below === "unheated") q += 15;
    if (input.goal === "main" && area > 0) {
      const need = loss.watts / (area * Math.max(eta, 0.55));
      q = Math.max(q, need);
    }
    const floorMin = input.goal === "main" ? 110 : 90;
    return clamp(q, floorMin, covering.hardMaxQ);
  }

  function bandsFor(zone, width, gap, cut, maxLength, target) {
    let best = { bands: [], area: 0, distance: Infinity };
    for (const along of ["x", "y"]) {
      const section = along === "x" ? zone.horizontal : zone.vertical;
      const box = section.box;
      const pitch = width + gap;
      const inset = Math.min(width, Math.max(0, box.h - width));
      const phases = [0, box.h % pitch, inset / 8, inset / 4, inset / 2, inset * 0.75, inset];
      const marks = zone.obstacles.flatMap(function (o) {
        const ys = WF.itemOutline(o).map(function (p) { return along === "x" ? p.y : p.x; });
        return [Math.min(...ys) - o.gap, Math.max(...ys) + o.gap];
      });
      marks.forEach(function (y) { phases.push(((y - box.y) % pitch + pitch) % pitch); });
      for (const phase of new Set(phases.map(function (v) { return Math.round(v * 10000) / 10000; }))) {
        const bands = [];
        let area = 0;
        let distance = Infinity;
        for (let y = box.y + phase; y + width <= box.y + box.h + 1e-7; y += pitch) {
          section.spans(y, y + width).forEach(function ([a, b]) {
            while (a < b - 1e-7) {
              let len = Math.min(b - a, maxLength);
              if (cut) len = Math.floor((len + 1e-7) / cut) * cut;
              if (len < (cut || 0.18)) break;
              const band = along === "x" ? { x: a, y: y, w: len, h: width } : { x: y, y: a, w: width, h: len };
              const dx = Math.max(band.x - target.x, target.x - band.x - band.w, 0);
              const dy = Math.max(band.y - target.y, target.y - band.y - band.h, 0);
              distance = Math.min(distance, Math.hypot(dx, dy));
              bands.push(band);
              area += len * width;
              a += len;
            }
          });
        }
        if (area > best.area + 0.005 || (area >= best.area - 0.005 && distance < best.distance)) {
          best = { bands: bands, area: area, along: along, distance: distance };
        }
      }
    }
    return best;
  }

  function statFor(input) {
    const aim = {
      bottom: { x: input.length / 2, y: 0 }, top: { x: input.length / 2, y: input.width },
      left: { x: 0, y: input.width / 2 }, right: { x: input.length, y: input.width / 2 }
    };
    const edge = WF.nearestEdge(input.thermostat || aim[input.statWall], input.shape);
    const dx = edge.b.x - edge.a.x;
    const dy = edge.b.y - edge.a.y;
    const len = Math.hypot(dx, dy);
    const inward = { x: -dy / len, y: dx / len };
    const wall = Math.abs(dx) >= Math.abs(dy) ? (inward.y > 0 ? "bottom" : "top") : (inward.x > 0 ? "left" : "right");
    return { x: edge.point.x, y: edge.point.y, wall: wall, inward: inward };
  }

  function cableSensor(paths, target, step, zone) {
    const straight = new Map();
    const segments = [];
    function key(axis, row) { return axis + ":" + Math.round(row * 1e5); }
    paths.forEach(function (path) {
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1];
        const b = path[i];
        segments.push([a, b]);
        if (Math.hypot(a.x - b.x, a.y - b.y) < step * 0.35) continue;
        const axis = Math.abs(a.y - b.y) < 1e-7 ? "x" : (Math.abs(a.x - b.x) < 1e-7 ? "y" : null);
        if (!axis) continue;
        const other = axis === "x" ? "y" : "x";
        const row = a[other];
        const k = key(axis, row);
        if (!straight.has(k)) straight.set(k, []);
        straight.get(k).push({ axis: axis, other: other, row: row, lo: Math.min(a[axis], b[axis]), hi: Math.max(a[axis], b[axis]) });
      }
    });
    const candidates = [];
    straight.forEach(function (lines) {
      lines.forEach(function (line) {
        const next = straight.get(key(line.axis, line.row + step)) || [];
        next.forEach(function (other) {
          const lo = Math.max(line.lo, other.lo) + step * 0.15;
          const hi = Math.min(line.hi, other.hi) - step * 0.15;
          if (hi < lo) return;
          const p = { [line.axis]: clamp(target[line.axis], lo, hi), [line.other]: line.row + step / 2 };
          candidates.push({ p: p, distance: Math.hypot(p.x - target.x, p.y - target.y) });
        });
      });
    });
    candidates.sort(function (a, b) { return a.distance - b.distance; });
    for (const candidate of candidates) {
      const p = candidate.p;
      if (!zone.contains(p)) continue;
      if (segments.every(function ([a, b]) {
        const q = WF.project(p, a, b);
        return Math.hypot(p.x - q.x, p.y - q.y) >= step * 0.38;
      })) return p;
    }
    return null;
  }

  function maxStripLen(specific, width) {
    const aPerM = specific * width / 230;
    const byCurrent = aPerM > 0 ? 8 / aPerM : 8;
    const cap = width >= 0.9 ? 8 : 10;
    return Math.max(1, Math.floor(Math.min(cap, byCurrent) / 0.25) * 0.25);
  }

  function matPacks(products, area) {
    const items = products.slice().sort(function (a, b) { return a.area - b.area; });
    const packs = [];
    function push(arr) {
      let covered = 0;
      let power = 0;
      for (let i = 0; i < arr.length; i++) { covered += arr[i].area; power += arr[i].power; }
      if (covered > area + 1e-7) return;
      if (covered < Math.min(area * 0.72, area - 0.05) && covered < area - 0.4) return;
      if (covered < 0.4) return;
      packs.push({ products: arr.slice(), covered: covered, power: power, n: arr.length });
    }
    for (let i = 0; i < items.length; i++) push([items[i]]);
    for (let i = 0; i < items.length; i++) {
      for (let j = i; j < items.length; j++) push([items[i], items[j]]);
    }
    const largest = items.length ? items[items.length - 1].area : 0;
    if (area > largest + 0.15) {
      for (let i = 0; i < items.length; i++) {
        for (let j = i; j < items.length; j++) {
          for (let k = j; k < items.length; k++) push([items[i], items[j], items[k]]);
        }
      }
    }
    packs.sort(function (a, b) { return (b.covered - 0.35 * b.n) - (a.covered - 0.35 * a.n) || a.n - b.n; });
    return packs[0] || null;
  }

  function collapsePieces(pieces) {
    const out = [];
    pieces.forEach(function (p) {
      const found = out.filter(function (x) { return x.sku === p.sku && x.power === p.power; })[0];
      if (found) found.qty += 1;
      else out.push({
        sku: p.sku,
        name: p.name,
        qty: 1,
        power: p.power,
        area: p.area,
        length: p.length
      });
    });
    return out;
  }

  function packCircuits(loads) {
    const items = loads.slice().sort(function (a, b) { return b - a; });
    const bins = [];
    items.forEach(function (w) {
      let bin = null;
      for (let i = 0; i < bins.length; i++) {
        if (bins[i].sum + w <= D.CIRCUIT_LIMIT_W + 0.1) { bin = bins[i]; break; }
      }
      if (!bin) {
        bin = { sum: 0, loads: [] };
        bins.push(bin);
      }
      bin.sum += w;
      bin.loads.push(w);
    });
    return bins;
  }

  function feederFor(watts) {
    const amps = watts / 230;
    if (watts <= 2000) return { mm2: 1.5, breaker: 10, amps: amps };
    if (watts <= 3600) return { mm2: 2.5, breaker: 16, amps: amps };
    if (watts <= 5700) return { mm2: 4, breaker: 25, amps: amps };
    return { mm2: 6, breaker: 32, amps: amps };
  }

  function baseOption(line, extra) {
    return {
      lineId: line.id,
      type: line.kind,
      brand: line.brand,
      brandName: line.brandName,
      title: line.title,
      blurb: line.blurb,
      pros: (line.pros || []).slice(),
      cons: (line.cons || []).slice(),
      needsScreed: !!line.needsScreed,
      selfReg: !!line.selfReg,
      coldLead: line.coldLead || 0,
      fixedStep: line.stepCm || null,
      badFit: false,
      overSoft: false
    };
  }

  function filmAllowed(line, input, covering) {
    const onTile = covering.id === "tile" || covering.id === "porcelain";
    if (onTile && input.system !== "film" && input.forceLine !== line.id) return false;
    const density = line.selfReg ? line.specificRun : line.specificCold;
    if (density > covering.hardMaxQ + 0.5) return false;
    return true;
  }

  function buildMat(line, ctx) {
    if (line.specific > ctx.covering.hardMaxQ + 0.5) return null;
    const layout = ctx.matLayout || (ctx.matLayout = bandsFor(ctx.zone, 0.5, 0, 0, Infinity, ctx.start));
    const pack = matPacks(line.products, layout.area);
    if (!pack) return null;
    const opt = baseOption(line);
    opt.products = pack.products;
    opt.layout = layout;
    opt.covered = pack.covered;
    opt.power = pack.power;
    opt.powerRun = pack.power;
    opt.specific = line.specific;
    opt.pieceCount = pack.n;
    opt.overSoft = line.specific > ctx.covering.softMaxQ + 0.5;
    return opt;
  }

  function buildCable(line, ctx) {
    if (line.needsScreed && ctx.input.screed === "no") return null;
    const trials = [];
    const maxN = ctx.input.allowMultipleCable ? Math.min(8, Math.max(1, Math.ceil(ctx.area / 1.2))) : 1;
    const minCovered = Math.min(ctx.area * (maxN === 1 ? 0.30 : 0.45), ctx.area - 0.12);
    for (let n = 1; n <= maxN; n++) {
      for (const section of line.products) {
        const maxStep = Math.min(line.stepMax, 100 * ctx.area / (n * section.length));
        for (let step = Math.floor(maxStep * 2 + 1e-7) / 2; step >= line.stepMin; step -= 0.5) {
          const covered = n * section.length * step / 100;
          const q = section.power * n / covered;
          if (q > ctx.covering.hardMaxQ + 1 || q < 80) continue;
          if (covered < minCovered) continue;
          const heatPenalty = ctx.input.goal === "main" ? Math.max(0, ctx.loss.watts - Math.min(ctx.qSurface, q * ctx.eta) * covered) / 25 : 0;
          const rank = Math.abs(q - ctx.targetQ) + (1 - covered / ctx.area) * 100 + (n - 1) * 12 + heatPenalty;
          trials.push({ rank: rank, section: section, n: n, step: step, covered: covered, q: q });
        }
      }
    }
    trials.sort(function (a, b) { return a.rank - b.rank; });
    for (const trial of trials) {
      const step = trial.step / 100;
      const preferred = ctx.zone.rect.w >= ctx.zone.rect.h ? "x" : "y";
      let paths;
      let along;
      let bestScore = Infinity;
      const required = trial.n * (trial.section.length + step);
      for (const axis of [preferred, preferred === "x" ? "y" : "x"]) {
        for (const phase of [[0, 0], [0.5, 0], [0, 0.5], [0.5, 0.5]]) {
          const id = [axis, trial.step, ...phase].join(":");
          let loops = ctx.loops.get(id);
          if (!loops) {
            loops = WF.cableLoops(axis === "x" ? ctx.zone.horizontal : ctx.zone.vertical, step, phase[0], phase[1], axis === "y");
            if (ctx.loops.size >= 48) ctx.loops.delete(ctx.loops.keys().next().value);
            ctx.loops.set(id, loops);
          }
          if (!loops.length || loops.totalLength < required) continue;
          const candidate = WF.fitCable(loops, trial.n, trial.section.length, step, ctx.start, ctx.stat);
          if (!candidate) continue;
          const score = Math.hypot(candidate[0][0].x - ctx.start.x, candidate[0][0].y - ctx.start.y);
          if (score < bestScore) { paths = candidate; along = axis; bestScore = score; }
        }
      }
      if (!paths) continue;
      const opt = baseOption(line);
      opt.products = Array(trial.n).fill(trial.section);
      opt.covered = trial.covered;
      opt.power = trial.section.power * trial.n;
      opt.powerRun = opt.power;
      opt.specific = trial.q;
      opt.stepCm = trial.step;
      opt.pieceCount = trial.n;
      opt.overSoft = trial.q > ctx.covering.softMaxQ + 0.5;
      opt.tapeCm = clamp(Math.round(trial.step / line.stepGrid) * line.stepGrid, line.stepMin, line.stepMax);
      opt.layout = { paths: paths, along: along };
      return opt;
    }
    return null;
  }

  function buildFilm(line, ctx) {
    if (!filmAllowed(line, ctx.input, ctx.covering)) return null;
    const maxLen = maxStripLen(line.specificCold, ctx.input.filmWidth);
    const layout = bandsFor(ctx.zone, ctx.input.filmWidth, 0.02, 0.25, maxLen, ctx.start);
    const covered = layout.area;
    if (covered < Math.min(0.45, ctx.area * 0.35)) return null;
    const opt = baseOption(line);
    opt.covered = covered;
    opt.power = covered * line.specificCold;
    opt.powerRun = covered * line.specificRun;
    opt.specific = line.specificRun;
    opt.layout = layout;
    opt.maxStrip = maxLen;
    opt.overSoft = line.specificRun > ctx.covering.softMaxQ + 0.5;
    const onTile = ctx.covering.id === "tile" || ctx.covering.id === "porcelain";
    opt.badFit = onTile || (ctx.room.wet && line.kind === "film");
    const pieceArea = Math.min(covered, D.CIRCUIT_LIMIT_W / line.specificCold);
    const n = Math.max(1, Math.ceil(covered / pieceArea - 1e-6));
    const products = [];
    for (let i = 0; i < n; i++) {
      const area = covered / n;
      products.push({
        sku: line.id + "-cut",
        name: line.title + ", " + ru(area, 2) + " м²",
        area: area,
        power: area * line.specificCold,
        length: null
      });
    }
    opt.products = products;
    opt.pieceCount = n;
    return opt;
  }

  function finishOption(opt, ctx) {
    const v = voltageFactor(ctx.input.voltage, opt.selfReg);
    opt.voltageFactor = v;
    opt.powerAtVoltage = opt.powerRun * v;
    const qUp = Math.min(ctx.qSurface, opt.specific * ctx.eta * v);
    opt.usefulW = qUp * opt.covered;
    opt.surfaceLimited = opt.specific * ctx.eta * v > ctx.qSurface + 3;
    opt.zoneArea = ctx.area;
    const loads = opt.products.map(function (p) { return p.power; });
    opt.circuits = packCircuits(loads);
    opt.feeder = feederFor(opt.power);
    opt.pieces = collapsePieces(opt.products);
    opt.pieces.forEach(function (p) {
      p.resistance = opt.selfReg ? null : (230 * 230) / p.power;
      p.amps = p.power / 230;
    });
    if (opt.overSoft) opt.cons = opt.cons.concat(["Для этого покрытия мощность на верхней границе. Предел температуры на регуляторе обязателен."]);
    if (opt.surfaceLimited) opt.cons = opt.cons.concat(["В комнату придёт меньше паспортных ватт: пол упрётся в допустимую температуру поверхности."]);
    if (opt.pieceCount > 1) opt.cons = opt.cons.concat(["Несколько контуров: у каждого свой холодный конец и свой датчик, если контуров больше, чем тянет один регулятор."]);
    if (opt.needsScreed && ctx.input.screed === "no") opt.cons = opt.cons.concat(["Производитель закладывает стяжку не меньше 3 см. Для ремонта без подъёма пола этот кабель не подходит."]);
    const gap = ctx.area - opt.covered;
    if (opt.type === "mat" && gap > 0.25) {
      opt.cons = opt.cons.concat(["Свободными останутся около " + ru(gap, 2) + " м²: готовый мат меньше зоны, кабель на нём не наращивают."]);
    }
    return opt;
  }

  function scoreOption(opt, ctx) {
    let s = 100;
    s -= Math.abs(opt.specific - ctx.targetQ) * 0.45;
    const cover = ctx.area > 0 ? opt.covered / ctx.area : 0;
    s -= (1 - Math.min(1, cover)) * 70;
    s -= Math.max(0, opt.pieceCount - 1) * 6;
    if (ctx.input.brand === opt.brand) s += 8;
    if (ctx.input.brand === "either" && opt.brand === "warmehaus") s += 3;
    if (ctx.input.goal === "main") {
      const gap = ctx.loss.watts - opt.usefulW;
      if (gap > 0) s -= Math.min(45, gap / 25);
      else s += 8;
    } else if (opt.specific > ctx.targetQ) {
      s -= (opt.specific - ctx.targetQ) * 0.25;
    }
    if (opt.type === "mat" && opt.pieceCount === 1 && cover >= 0.9 && ctx.covering.prefers === "mat") s += 14;
    if (opt.type === "film" && ctx.covering.prefers === "film") s += 18;
    if (ctx.covering.prefers === "film" && opt.type !== "film") {
      s -= ctx.input.screed === "yes" ? 14 : 26;
    }
    if (opt.type === "cable" && ctx.input.obstacles.length >= 2) s += 10;
    if (opt.selfReg && ctx.input.goal === "comfort") s += 6;
    if (opt.needsScreed && ctx.input.screed === "no") s -= 30;
    else if (opt.needsScreed && ctx.input.screed === "unknown") s -= 12;
    else if (opt.needsScreed && ctx.input.screed === "yes") s += 6;
    if (opt.type === "film" && ctx.room.wet) s -= 38;
    if (opt.overSoft) s -= 12;
    if (opt.badFit) s -= 25;
    if (ctx.input.system !== "auto" && opt.type !== ctx.input.system) s -= 400;
    if (ctx.input.forceLine && opt.lineId === ctx.input.forceLine) s += 1000;
    opt.score = s;
    return s;
  }

  function limitTemp(input, covering, loss) {
    if ((input.roomType === "bath" || D.ROOMS[input.roomType].wet) && covering.surfaceWet) return covering.surfaceWet;
    return covering.surface;
  }

  function thermostatText(opt, input, limitC) {
    const n = opt.circuits.length;
    let model;
    if (opt.brand === "grandmeyer") {
      model = input.goal === "main"
        ? "Grand Meyer HW-500 (пол и воздух, расписание). Для простого комфорта хватает MST-1, для управления с телефона — W350."
        : "Grand Meyer MST-1 с датчиком пола. Расписание нужно — берите HW-500.";
    } else {
      model = input.goal === "main"
        ? "программируемый терморегулятор WÄRMEHAUS с датчиком пола и воздуха."
        : "терморегулятор WÄRMEHAUS с выносным датчиком пола.";
    }
    return (n === 1 ? "Один регулятор: " : ru(n, 0) + " регулятора: ") + model + " Коммутация до 16 А. Предел пола выставьте на " + ru(limitC, 0) + " °C. Регулятор другой марки тоже подойдёт, если у него есть выносной датчик пола и он держит этот ток.";
  }

  function shoppingSentence(opt) {
    const bits = opt.pieces.map(function (p) {
      const qty = p.qty > 1 ? ru(p.qty, 0) + " × " : "";
      const size = p.length ? ru(p.length, 1) + " м, " + ru(p.power, 0) + " Вт" : (p.area ? ru(p.area, 2) + " м², " + ru(p.power, 0) + " Вт" : ru(p.power, 0) + " Вт");
      return qty + p.name + " (" + size + ")";
    });
    return bits.join("; ");
  }

  function electricSentence(opt, limitC) {
    const amps = opt.power / 230;
    const n = opt.circuits.length;
    let s = "паспорт " + ru(opt.power, 0) + " Вт, ток " + ru(amps, 1) + " А";
    if (n === 1) {
      s += ", автомат C" + opt.feeder.breaker + ", медь " + ru(opt.feeder.mm2, 1) + " мм²";
    } else {
      s += ", " + ru(n, 0) + " линии, на каждую автомат не выше C16 и медь 2,5 мм², пока контур до 3,2 кВт";
    }
    s += ", УЗО 30 мА тип A, предел пола " + ru(limitC, 0) + " °C";
    return s;
  }

  function tapeMeters(rect, along) {
    if (along === "y") return (Math.floor(rect.h / 0.5) + 1) * rect.w;
    return (Math.floor(rect.w / 0.5) + 1) * rect.h;
  }

  function buildGeometry(opt, ctx) {
    const { input, stat, zone } = ctx;
    const { along } = opt.layout;
    const stepM = (opt.stepCm || opt.fixedStep || 0) / 100;
    const paths = (opt.layout.paths || []).map(function (path, i) {
      return path.map(function (p) { return { x: p.x, y: p.y, circuit: i + 1 }; });
    });
    const near = function (b, target) {
      return { x: clamp(target.x, b.x, b.x + b.w), y: clamp(target.y, b.y, b.y + b.h) };
    };
    const distance = function (a, b) { return Math.hypot(a.x - b.x, a.y - b.y); };
    const order = (opt.layout.bands || []).slice().sort(function (a, b) {
      return distance(near(a, ctx.start), ctx.start) - distance(near(b, ctx.start), ctx.start);
    });
    let remaining = opt.covered;
    const bands = [];
    for (const b of order) {
      if (remaining <= 1e-7) break;
      const width = along === "x" ? b.h : b.w;
      const len = Math.min(along === "x" ? b.w : b.h, remaining / width);
      const band = Object.assign({}, b);
      if (along === "x") {
        if (ctx.start.x > b.x + b.w / 2) band.x += b.w - len;
        band.w = len;
      } else {
        if (ctx.start.y > b.y + b.h / 2) band.y += b.h - len;
        band.h = len;
      }
      bands.push(band);
      remaining -= len * width;
    }
    const target = input.sensor || { x: stat.x + stat.inward.x * 0.4, y: stat.y + stat.inward.y * 0.4 };
    let sensor = paths.length ? cableSensor(paths, target, stepM, zone) : null;
    if (bands.length) {
      for (const b of bands) {
        const dx = Math.min(0.05, b.w / 2);
        const dy = Math.min(0.05, b.h / 2);
        const pos = { x: clamp(target.x, b.x + dx, b.x + b.w - dx), y: clamp(target.y, b.y + dy, b.y + b.h - dy) };
        if (!sensor || distance(pos, target) < distance(sensor, target)) sensor = pos;
      }
    }
    const start = paths.length ? paths[0][0] : (bands.length ? near(bands[0], ctx.start) : null);
    const leadDistance = paths.length ? Math.max(...paths.map(function (path) { return distance(stat, path[0]); }))
      : (start ? distance(stat, start) : 0);
    return { zone: zone.rect, gap: input.wallGap, obstacles: input.obstacles, paths: paths, bands: bands, along: along,
      stepM: stepM, sensor: sensor, thermostat: stat, start: start, leadDistance: leadDistance,
      sensorDistance: sensor ? distance(stat, sensor) : null, kind: opt.type };
  }

  function layersFor(opt, input, covering) {
    const coldBelow = input.below !== "heated";
    if (opt.type === "film") {
      const layers = [
        { t: "Ровное основание", d: "Стяжка или настил без ям и мусора. Плёнка не должна висеть над пустотой." },
        { t: "Подложка под инфракрасную плёнку", d: "Отражающая, с лавсановым покрытием, 3 мм. Голую алюминиевую фольгу не кладите: она может замкнуть медные шины." },
        { t: opt.title, d: "Полосы шириной " + ru(input.filmWidth * 100, 0) + " см, не внахлёст. Резать только по линии отреза, шаг 25 см. Между полосами около 2 см. Отступы от препятствий указаны на плане." },
        { t: "Полиэтилен", d: "Сплошным полотном поверх плёнки, с нахлёстом. Он закрывает контакты от влаги и стяжки." }
      ];
      if (covering.hardLayer) layers.push({ t: "Жёсткий лист", d: "ГВЛ или фанера 6–8 мм. Линолеум и ковролин на плёнку напрямую не кладут." });
      layers.push({ t: covering.name, d: covering.note });
      return layers;
    }
    if (opt.needsScreed) {
      const xps = coldBelow ? "XPS 50 мм" : "XPS 20–30 мм";
      return [
        { t: "Плита", d: "Несущее основание, убранное от мусора." },
        { t: xps, d: coldBelow ? "Снизу холод. Этот слой экономит больше, чем спор о бренде кабеля." : "Даже над тёплой квартирой тонкий XPS уменьшает прогрев плиты. Если высоту жалко — можно без него, расход вырастет." },
        { t: "Плёнка и монтажная лента", d: "По утеплителю — разделительная плёнка. Ленту кладут поперёк будущих витков, примерно через каждые 0,5 м." },
        { t: opt.title, d: "Кабель в зажимах ленты, без пересечений. Муфта холодного конца лежит на полу, не в стене." },
        { t: "Стяжка минимум 3 см", d: "Над кабелем THC20 производитель указывает не меньше 3 см. Пока стяжка не набрала прочность, пол не включают. Ориентир для цемента — 28 суток." },
        { t: covering.name, d: covering.note }
      ];
    }
    const layers = [
      { t: "Готовая стяжка", d: "Обеспылить и загрунтовать. Клей по пыли не держит кабель." }
    ];
    if (coldBelow) {
      layers.push({ t: "Сначала утеплитель, если можно поднять пол", d: "XPS 30–50 мм и тонкая стяжка поверх. Клей и мат прямо на пенопласт не кладут: пол будет гулять." });
    } else {
      layers.push({ t: "Без толстого утеплителя", d: "Снизу тёплое помещение, уровень поднимать не нужно. Часть тепла уйдёт в перекрытие — для комфортного пола это обычная плата." });
    }
    layers.push({
      t: opt.title,
      d: opt.type === "mat"
        ? "Полосы сетки 50 см. Сетку режут и разворачивают, кабель не режут. Шаг на мате " + ru(opt.fixedStep, 0) + " см."
        : "Тонкий кабель в клее или в неглубокой штробе без воздушных карманов. Шаг держат постоянным."
    });
    layers.push({ t: "Клей или нивелир", d: "Закрыть кабель целиком, обычно 5–10 мм над жилой. Пустот под плиткой не оставлять." });
    layers.push({ t: covering.name, d: covering.note });
    return layers;
  }

  function stepsFor(opt, input, geometry, limitC) {
    const steps = [];
    steps.push("От стен оставьте " + ru(input.wallGap * 100, 0) + " см. Разметьте исключённые зоны и их отступы по плану.");
    steps.push("Терморегулятор установите в отмеченной точке стены, на высоте выключателя, в подрозетник. От него вниз — штроба под холодный конец и под гофру датчика. Рядом не должно быть стояка, духовки и сквозняка из двери: иначе датчик воздуха будет врать.");
    if (opt.type === "cable") {
      steps.push("Начинайте укладку с отмеченной точки старта. " + (geometry.along === "x"
        ? "Витки ведите вдоль длинной стороны, по горизонтали на плане."
        : "Витки ведите вдоль длинной стороны, по вертикали на плане.") + " Шаг " + ru(opt.stepCm, 1) + " см между центрами жил.");
      if (Math.abs(opt.stepCm - opt.tapeCm) >= 0.4) {
        steps.push("Расчётный шаг " + ru(opt.stepCm, 1) + " см. Ближняя риска монтажной ленты — " + ru(opt.tapeCm, 1) + " см. Отмеряйте шаг по схеме. Кабель не подрезайте и не оставляйте бухтой.");
      } else {
        steps.push("Шаг совпадает с риской ленты " + ru(opt.tapeCm, 1) + " см. Держите его одинаковым на всей зоне, иначе появятся тёплые и холодные полосы.");
      }
      if (opt.pieceCount > 1) steps.push("На плане " + ru(opt.pieceCount, 0) + " отдельные секции. У каждой свой старт и непрерывный маршрут.");
    } else if (opt.type === "mat") {
      steps.push("Раскатайте мат от отмеченного старта полосами по 50 см. Дошли до стены или до препятствия — режьте только сетку, разворачивайте полотно. Кабель, муфту и концевик не резать.");
      steps.push("Фабричный шаг кабеля на этом мате " + ru(opt.fixedStep, 0) + " см. Не растягивайте сетку, чтобы «дотянуть» до большей площади.");
    } else {
      steps.push("Разложите полосы плёнки шириной " + ru(input.filmWidth * 100, 0) + " см по плану. Длинная сторона полосы — " + (geometry.along === "x" ? "горизонталь" : "вертикаль") + " плана. Одна полоса не длиннее " + ru(opt.maxStrip, 1) + " м, дальше шину не грузят, режут и подключают параллельно.");
      steps.push("Резать только по светлой линии отреза, кратно 25 см. Шины на срезе изолировать, контакты поставить на медную шину и обжать. Полосы соединяют параллельно, не последовательно.");
    }
    steps.push("Датчик пола размещают по схеме в гофре с заглушкой. Проверьте расстояние до стены и длину гофры по инструкции терморегулятора.");
    if (opt.coldLead) steps.push("Холодный конец " + ru(opt.coldLead, 1) + " м. Муфта остаётся на полу в зоне обогрева. В стену уходит только холодный провод. Если длины не хватает до регулятора, его наращивают обычным медным проводом, греющую часть не трогают.");
    steps.push("До заливки и после неё измерьте сопротивление каждого контура и сравните с паспортом. Ориентир по закону Ома на " + ru(input.voltage, 0) + " В указан в списке секций.");
    steps.push("Не включайте пол, пока клей или стяжка не наберут прочность. На регуляторе сразу поставьте предел " + ru(limitC, 0) + " °C. Питание — отдельная линия с УЗО 30 мА. Кабель на полу не пересекать, не укорачивать и не укладывать вплотную ближе допуска производителя.");
    if (opt.pieceCount > 1 && opt.circuits.length > 1) {
      steps.push("На один терморегулятор — не больше 3,2 кВт и 16 А. Здесь контуры разведены на " + ru(opt.circuits.length, 0) + " регулятора. У каждой зоны свой датчик пола.");
    }
    return steps;
  }

  function directionText(opt, geometry) {
    if (opt.type === "cable") {
      const direction = geometry.along === "x" ? "горизонтально" : "вертикально";
      return "Основные витки идут " + direction + ". Сплошная линия показывает маршрут целой секции, пунктир — прямое расстояние до регулятора. Кружок на другом конце обозначает конец секции.";
    }
    if (opt.type === "mat") return "На плане показаны полосы мата шириной 50 см. Точки разворота сетки уточняют при укладке.";
    return "Полосы плёнки показаны с учётом линий реза. Подключение полос — параллельное.";
  }

  function whyText(opt, ctx) {
    const covering = ctx.covering;
    const goal = ctx.input.goal === "main" ? "основного отопления" : "комфортного подогрева";
    if (opt.type === "film") {
      return "Под " + (covering.under || covering.short.toLowerCase()) + " для " + goal + " лучше сухая плёнка: пол не заливают, а температуру держат датчиком на " + ru(ctx.limitC, 0) + " °C.";
    }
    if (opt.type === "mat") {
      return "Под " + (covering.under || covering.short.toLowerCase()) + " для " + goal + " удобнее мат: шаг уже ровный, стяжка не нужна, площадь попадает в готовый кусок.";
    }
    if (opt.needsScreed) {
      return "Под " + (covering.under || covering.short.toLowerCase()) + " при заливке стяжки кабель " + opt.title + " точнее попадает в нужные ватты за счёт шага.";
    }
    return "Под " + (covering.under || covering.short.toLowerCase()) + " кабель лучше мата: зону неудобно закрыть одним готовым полотном, а шагом набирается нужная мощность.";
  }

  function energyFor(opt, ctx) {
    const loss = ctx.loss.watts;
    const dT = Math.max(1, ctx.loss.delta);
    const H = loss / dT;
    const heatKwh = H * ctx.loss.hdd * 24 / 1000;
    const seasonalShare = Math.min(1, opt.usefulW / Math.max(loss * 0.62, 1));
    const electric = heatKwh * seasonalShare / Math.max(ctx.eta, 0.5);
    const comfort = opt.powerAtVoltage * 8 * 200 * 0.45 / 1000;
    const tariff = ctx.input.tariff;
    return {
      heatKwh: heatKwh,
      electricKwh: electric,
      comfortKwh: comfort,
      seasonalShare: seasonalShare,
      costMain: tariff ? electric * tariff : null,
      costComfort: tariff ? comfort * tariff : null
    };
  }

  function present(opt, ctx) {
    const limitC = ctx.limitC;
    opt.layers = layersFor(opt, ctx.input, ctx.covering);
    opt.geometry = buildGeometry(opt, ctx);
    opt.steps = stepsFor(opt, ctx.input, opt.geometry, limitC);
    opt.direction = directionText(opt, opt.geometry);
    opt.why = whyText(opt, ctx);
    opt.thermostat = thermostatText(opt, ctx.input, limitC);
    opt.shopping = shoppingSentence(opt);
    opt.electric = electricSentence(opt, limitC);
    opt.limitC = limitC;
    opt.energy = energyFor(opt, ctx);
    opt.tapeM = opt.type === "cable" ? tapeMeters(ctx.zone.rect, opt.geometry.along) : 0;
    if (opt.surfaceLimited) {
      opt.pros = opt.pros.concat(["Запас паспортной мощности даёт быстрый прогрев, а температуру всё равно держит регулятор."]);
    }
    return opt;
  }

  function verdict(useful, loss, air, outdoor, surfaceLimited, goal) {
    const ratio = loss > 50 ? useful / loss : 1;
    const H = loss / Math.max(1, air - outdoor);
    const tBal = air - useful / Math.max(H, 0.01);
    const missing = Math.max(0, loss - useful);
    let level;
    let heatLine;
    if (ratio >= 1) {
      level = "ok";
      heatLine = "В расчётный холод (" + ru(outdoor, 0) + " °C) такой пол перекрывает теплопотери этой комнаты.";
    } else if (ratio >= 0.8) {
      level = "warn";
      heatLine = "Как единственное отопление пол на грани: в расчётный холод не хватает около " + ru(missing, 0) + " Вт. Один он тянет примерно до " + ru(tBal, 0) + " °C на улице.";
    } else {
      level = "bad";
      heatLine = "Как единственное отопление не хватит. В расчётный холод не хватает около " + ru(missing, 0) + " Вт. Пол закроет комнату примерно до " + ru(tBal, 0) + " °C на улице, дальше нужен второй источник или более тёплые стены и окна.";
    }
    if (surfaceLimited) {
      heatLine += " Регулятор упрётся в предел температуры покрытия раньше, чем секция выйдет на паспорт, поэтому в комнату придёт не вся мощность с коробки.";
    }
    if (goal === "comfort") {
      return {
        level: "ok",
        title: "Пол будет тёплым",
        lead: "Этой мощности достаточно, чтобы поверхность стала комфортной. Радиаторы этот расчёт не отменяет.",
        heatLevel: level,
        heatTitle: ratio >= 1 ? "Если убрать другие отопители" : "Хватит ли отопить комнату только полом",
        heatLine: heatLine,
        tBal: tBal,
        ratio: ratio,
        missing: missing
      };
    }
    const title = ratio >= 1 ? "Мощности хватит отопить помещение" : (ratio >= 0.8 ? "Отопить можно только впритык" : "Одним полом помещение не отопить");
    const lead = ratio >= 1
      ? "Полезного тепла с этой укладки хватает, чтобы комната держала заданный воздух без второго отопителя."
      : (ratio >= 0.8
        ? "Пол почти закрывает теплопотери, но в самый холод запаса нет."
        : "Этой укладки мало, чтобы комната зимой жила только за счёт пола.");
    return {
      level: level,
      title: title,
      lead: lead,
      heatLevel: level,
      heatTitle: "Тепловой баланс",
      heatLine: heatLine,
      tBal: tBal,
      ratio: ratio,
      missing: missing
    };
  }

  function whyNot(alt, best, goal) {
    if (alt.needsScreed && !best.needsScreed) return "Нужна стяжка, основной вариант без неё.";
    if (!alt.needsScreed && best.needsScreed) return "Тонкий монтаж, но в нужные ватты попадает хуже.";
    if (goal === "main" && alt.usefulW + 80 < best.usefulW) return "В комнату придёт меньше тепла.";
    if (goal === "comfort" && alt.specific > best.specific + 20) return "Мощность выше, чем нужно для комфорта.";
    if (alt.pieceCount > best.pieceCount) return "Больше отдельных контуров.";
    if (alt.brand !== best.brand) return "Та же задача, другая марка.";
    return "Запасной способ, если основной не подойдёт по монтажу.";
  }

  function methodLines(ctx, best) {
    const loss = ctx.loss;
    const lines = [
      { name: "Площадь", text: "Комната " + ru(ctx.input.length, 2) + " × " + ru(ctx.input.width, 2) + " м = " + ru(ctx.roomArea, 2) + " м². К укладке " + ru(ctx.area, 2) + " м² после вычета препятствий и отступов." },
      { name: "Теплопотери", text: "Q = 1,1 × (ограждения + 0,34 × n × V × ΔT) = " + ru(loss.watts, 0) + " Вт. ΔT = " + ru(loss.delta, 0) + " °C, объём " + ru(loss.volume, 1) + " м³, окна " + ru(loss.windows, 1) + " м², n = " + ru(loss.airChange, 1) + ". Утепление: " + loss.uName + "." },
      { name: "Поверхность", text: "q = 8,92 × (t_пола − t_воздуха)^1,1 = " + ru(ctx.qSurface, 0) + " Вт/м² при пределе " + ru(ctx.limitC, 0) + " °C и воздухе " + ru(loss.air, 0) + " °C. Выше этого пол в комнату стабильно не отдаёт." },
      { name: "Доля вверх", text: "Из ватт секции в комнату уходит около " + ru(ctx.eta * 100, 0) + " %. Остальное греет перекрытие. Доля зависит от утеплителя под нагревателем." }
    ];
    if (best && best.stepCm) {
      lines.push({ name: "Шаг", text: "Расстояние между параллельными витками " + ru(best.stepCm, 1) + " см. Для оценки площади обогрева длина нагревательной части умножается на шаг." });
    }
    return lines;
  }

  function assumptions(input, loss) {
    const list = [];
    if (input.insulation === "unknown") list.push("Утепление стен не задано, взят средний дом. Если дом старый или, наоборот, новый, отметьте это: ответ про отопление сдвинется.");
    if (loss.windowsAssumed) list.push("Площадь окон не задана, взята типичная доля для такого помещения (" + ru(loss.windows, 1) + " м²).");
    if (input.underlay === "unknown") list.push("Слой под нагревателем не выбран. Для комфорта над тёплой квартирой можно без XPS, для холодного низа утеплитель нужен.");
    if (loss.hddEstimated) list.push("Для своего города градусо-сутки оценены грубо, деньги за сезон тоже ориентировочные.");
    if (input.height === 2.7) list.push("Высота потолка 2,7 м, если не меняли поле.");
    const exposureText = { one: "одна наружная стена, как у обычной комнаты в квартире", two: "две наружные стены, угловая комната", all: "все стены наружные", none: "наружных стен нет, помещение внутри контура" };
    list.push("Ограждение: " + (exposureText[input.exposure] || exposureText.one) + ". Внутренние перегородки к соседям в потери не входят.");
    list.push("Расчётная улица " + input.cityName + ": " + ru(input.outdoor, 0) + " °C. Это ориентир холодной пятидневки, не прогноз на завтра.");
    list.push("Каталог — открытые карты WÄRMEHAUS и Grand Meyer. Перед покупкой сверьте артикул и сопротивление с паспортом бухты.");
    return list;
  }

  function extraWarnings(input, covering, loss, area) {
    const w = [];
    if (covering.id === "carpet") w.push({ level: "bad", text: "Ковролин глушит тепло. Толстый лучше убрать. Тонкий всё равно даст меньше тепла в комнату, чем плитка или ламинат." });
    if (covering.id === "parquet") w.push({ level: "warn", text: "Штучный паркет легко рассыхается. Держите предел 27 °C и не гонитесь за высокой мощностью. Бук и клён для тёплого пола — плохая пара." });
    if (covering.hardLayer) w.push({ level: "warn", text: "Между плёнкой и мягким покрытием нужен жёсткий лист, иначе каблуки и ножки продавят нагреватель." });
    if (D.ROOMS[input.roomType].wet && covering.lock) w.push({ level: "warn", text: "Замковое покрытие в ванной боится воды. Плёнку не кладут в зоне, куда попадает душ." });
    if ((input.below === "ground" || input.below === "outdoor" || input.below === "unheated") && input.underlay !== "xps50" && input.underlay !== "xps20") {
      w.push({ level: "warn", text: "Снизу холодный контур, а утеплителя под полом нет. Без XPS 30–50 мм заметная часть электричества уйдёт вниз. Это важнее, чем выбор между двумя матами." });
    }
    if (input.voltage === 220) w.push({ level: "warn", text: "Секции в каталоге указаны на 230 В. При 220 В резистивный пол отдаст около 91% паспортных ватт. Автомат оставлен по паспорту, с запасом." });
    if (input.system === "film" && (covering.id === "tile" || covering.id === "porcelain")) {
      w.push({ level: "bad", text: "Под плитку плёнку не рекомендуем: клей с ней не работает, шины не любят щёлочь и влагу. Ниже основной ответ всё равно просчитан для плёнки, потому что вы её выбрали. Для работы лучше мат или кабель." });
    }
    if (area < 0.8) w.push({ level: "warn", text: "Зона обогрева очень маленькая. Готовые секции начинаются примерно от 0,5 м², шаг может не попасть в допуск." });
    return w;
  }

  function leadAnswer(best, vrd) {
    return [
      best.why,
      "В работу: " + best.shopping + ".",
      best.direction,
      best.type === "cable"
        ? "Шаг " + ru(best.stepCm, 1) + " см."
        : (best.type === "mat" ? "Шаг на мате " + ru(best.fixedStep, 0) + " см, отдельно его не считают." : "Плёнку режут только по заводской линии."),
      vrd.lead,
      vrd.heatLine !== vrd.lead ? vrd.heatLine : "",
      "Электрика: " + best.electric + "."
    ].filter(Boolean).join(" ");
  }

  function calculate(raw) {
    const input = normalize(raw);
    const errors = [];
    if (!(input.length >= 0.8 && input.length <= 40)) errors.push("Длина комнаты нужна от 0,8 до 40 м.");
    if (!(input.width >= 0.8 && input.width <= 40)) errors.push("Ширина комнаты нужна от 0,8 до 40 м.");
    if (!errors.length && !WF.validShape(input.shape)) errors.push("Проверьте контур комнаты. Его границы не должны пересекаться.");
    if (errors.length) return { ok: false, errors: errors, warnings: [], input: input, best: null };

    const zone = WF.makeZone(input);
    const roomArea = zone.floorArea;
    const area = zone.area;
    if (area < 0.35) {
      return { ok: false, errors: ["Свободной площади меньше 0,35 м². Проверьте размеры и отступы на плане."], warnings: [], input: input, best: null, roomArea: roomArea, area: area };
    }

    const covering = D.COVERINGS[input.covering];
    const room = D.ROOMS[input.roomType];
    const loss = heatLoss(input, roomArea);
    const limitC = limitTemp(input, covering, loss);
    const qSurface = surfaceFlux(limitC - loss.air);
    const eta = etaOf(input.underlay, input.below);
    const targetQ = targetDensity(input, loss, area, eta, covering);
    const stat = statFor(input);
    const ctx = {
      input: input,
      covering: covering,
      room: room,
      loss: loss,
      area: area,
      roomArea: roomArea,
      qSurface: qSurface,
      eta: eta,
      targetQ: targetQ,
      zone: zone,
      stat: stat,
      start: input.start || stat,
      loops: new Map(),
      limitC: limitC
    };

    let options = [];
    D.LINES.forEach(function (line) {
      let opt = null;
      if (line.kind === "mat") opt = buildMat(line, ctx);
      else if (line.kind === "cable") opt = buildCable(line, ctx);
      else opt = buildFilm(line, ctx);
      if (!opt) return;
      finishOption(opt, ctx);
      scoreOption(opt, ctx);
      options.push(opt);
    });
    options.sort(function (a, b) { return b.score - a.score; });

    const warnings = extraWarnings(input, covering, loss, area);
    if (input.system === "cable" && !input.allowMultipleCable && !options.some(function (opt) { return opt.type === "cable"; })) {
      warnings.unshift({ level: "warn", text: "Под эти условия не удалось подобрать одну кабельную секцию. Чтобы рассчитать несколько секций, включите их в разделе «Чем греть»." });
    } else if (input.system !== "auto" && options.length && options[0].type !== input.system) {
      warnings.unshift({ level: "warn", text: "Выбранный тип под эти вводные не проходит ограничения покрытия или шаг. Показан ближайший рабочий вариант." });
    }

    if (!options.length) {
      return {
        ok: true,
        best: null,
        alternatives: [],
        options: [],
        errors: [],
        warnings: warnings.concat([{ level: "bad", text: "В каталоге нет секции, которая закрывает эту площадь в допустимом шаге и мощности. Разбейте комнату на две зоны или смените покрытие." }]),
        input: input,
        roomArea: roomArea,
        area: area,
        loss: loss,
        targetQ: targetQ,
        covering: covering,
        room: room,
        qSurface: qSurface,
        eta: eta,
        limitC: limitC,
        method: methodLines(ctx, null),
        assumptions: assumptions(input, loss)
      };
    }

    const best = present(options[0], ctx);
    if (best.type === "cable" && best.pieceCount === 1 && best.covered < area * 0.45) {
      warnings.push({ level: "warn", text: "Одна секция покрывает около " + ru(best.covered / area * 100, 0) + "% доступной площади. Остальная зона останется без кабеля." });
    }
    if (!best.geometry.sensor) warnings.push({ level: "warn", text: "На схеме не найдено место для датчика между витками. Проверьте его положение при проектировании." });
    if (input.sensor && best.geometry.sensor && Math.hypot(input.sensor.x - best.geometry.sensor.x, input.sensor.y - best.geometry.sensor.y) > 0.12) {
      warnings.push({ level: "warn", text: "Датчик перенесён к ближайшему подходящему месту в зоне нагрева." });
    }
    if (input.start && best.geometry.start && Math.hypot(input.start.x - best.geometry.start.x, input.start.y - best.geometry.start.y) > 0.25) {
      warnings.push({ level: "warn", text: "Старт смещён относительно выбранной точки, чтобы секция целиком поместилась в зоне нагрева." });
    }
    if (best.coldLead && best.geometry.leadDistance + 1 > best.coldLead) {
      warnings.push({ level: "warn", text: "Проверьте длину холодного конца. По плану до старта самой удалённой секции " + ru(best.geometry.leadDistance, 2) + " м по прямой, плюс подъём до регулятора и обходы." });
    }
    const vrd = verdict(best.usefulW, loss.watts, loss.air, loss.outdoor, best.surfaceLimited, input.goal);
    const alternatives = options.slice(1, 4).map(function (alt) {
      return {
        lineId: alt.lineId,
        type: alt.type,
        brand: alt.brand,
        brandName: alt.brandName,
        title: alt.title,
        blurb: alt.blurb,
        power: alt.power,
        specific: alt.specific,
        stepCm: alt.stepCm || null,
        fixedStep: alt.fixedStep,
        pieceCount: alt.pieceCount,
        usefulW: alt.usefulW,
        covered: alt.covered,
        pros: alt.pros.slice(0, 3),
        cons: alt.cons.slice(0, 3),
        shopping: shoppingSentence(alt),
        whyNot: whyNot(alt, best, input.goal),
        needsScreed: alt.needsScreed
      };
    });
    if (best.brand === "warmehaus") {
      const gm = options.filter(function (o) { return o.brand === "grandmeyer" && o !== options[0]; })[0];
      if (gm && alternatives.length && !alternatives.some(function (a) { return a.lineId === gm.lineId; })) {
        alternatives[alternatives.length - 1] = {
          lineId: gm.lineId, type: gm.type, brand: gm.brand, brandName: gm.brandName, title: gm.title,
          blurb: gm.blurb, power: gm.power, specific: gm.specific, stepCm: gm.stepCm || null,
          fixedStep: gm.fixedStep, pieceCount: gm.pieceCount, usefulW: gm.usefulW, covered: gm.covered,
          pros: gm.pros.slice(0, 3), cons: gm.cons.slice(0, 3), shopping: shoppingSentence(gm),
          whyNot: "Лучший вариант Grand Meyer в этом каталоге, если WÄRMEHAUS не берут.",
          needsScreed: gm.needsScreed
        };
      }
    }

    return {
      ok: true,
      errors: [],
      warnings: warnings,
      input: input,
      roomArea: roomArea,
      area: area,
      loss: loss,
      targetQ: targetQ,
      covering: covering,
      room: room,
      qSurface: qSurface,
      eta: eta,
      limitC: limitC,
      verdict: vrd,
      answer: leadAnswer(best, vrd),
      best: best,
      alternatives: alternatives,
      options: options.map(function (o) {
        return {
          lineId: o.lineId, type: o.type, brand: o.brand, score: o.score, power: o.power,
          specific: o.specific, stepCm: o.stepCm || null, pieceCount: o.pieceCount, usefulW: o.usefulW,
          covered: o.covered, circuits: o.circuits.length
        };
      }),
      method: methodLines(ctx, best),
      assumptions: assumptions(input, loss)
    };
  }

  WF.ru = ru;
  WF.freeArea = freeArea;
  WF.surfaceFlux = surfaceFlux;
  WF.calculate = calculate;
  WF.normalize = normalize;
  WF.rectShape = rectShape;
  WF.isRectangle = isRectangle;
  WF.scaleShape = scaleShape;
  WF.polygonArea = polygonArea;
  WF.pointInPoly = pointInPoly;
})(typeof window !== "undefined" ? window : globalThis);
