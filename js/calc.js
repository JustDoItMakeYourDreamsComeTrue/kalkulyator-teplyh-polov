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

  function voltageFactor(voltage, ratedVoltage) {
    return ratedVoltage ? (voltage / ratedVoltage) ** 2 : 1;
  }

  function normalize(raw) {
    const src = raw || {};
    const city = cityById(src.cityId || "minsk");
    const room = Object.hasOwn(D.ROOMS, src.roomType) ? src.roomType : "living";
    const covering = src.covering == null || src.covering === "" ? "tile" : (Object.hasOwn(D.COVERINGS, src.covering) ? src.covering : "other");
    const length = num(src.length, 0);
    const width = num(src.width, 0);
    const obstacles = (Array.isArray(src.obstacles) ? src.obstacles : []).filter(function (o) { return o && num(o.w, 0) >= 0.15 && num(o.h, 0) >= 0.15; }).map(function (o) {
      const kind = ["radiator", "circle", "semicircle", "cutout"].includes(o.kind) ? o.kind : "furniture";
      const defaultGap = kind === "radiator" ? 20 : 10;
      return { name: String(o.name || "Предмет"), kind: kind, x: num(o.x, 0), y: num(o.y, 0),
        w: clamp(num(o.w, 0), 0.15, 40), h: clamp(num(o.h, 0), 0.15, 40),
        angle: num(o.angle, 0) % 360, gap: clamp(num(o.gapCm, defaultGap), kind === "radiator" ? 20 : 0, 100) / 100 };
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
      insulation: Object.hasOwn(D.U, src.insulation) ? src.insulation : "unknown",
      underlay: src.underlay || "unknown",
      windows: src.windows === "" || src.windows == null ? null : Math.max(0, num(src.windows, 0)),
      goal: src.goal === "main" ? "main" : "comfort",
      covering: covering,
      tileMm: clamp(num(src.tileMm, 8), 1, 40),
      includeInstall: src.includeInstall !== false,
      system: src.goal === "main" && src.system === "mat" ? "cable" : (["mat", "cable"].includes(src.system) ? src.system : "auto"),
      allowMultipleCable: src.allowMultipleCable === true,
      allowMultipleMat: src.allowMultipleMat === true,
      brand: D.BRANDS.some(function (brand) { return brand.id === src.brand; }) ? src.brand : "either",
      screed: src.screed === "yes" || src.screed === "no" ? src.screed : "unknown",
      exposure: ["two", "all", "none"].indexOf(src.exposure) >= 0 ? src.exposure : (room === "balcony" ? "all" : "one"),
      areaMode: src.areaMode === "percent" ? "percent" : "obstacles",
      percent: clamp(num(src.percent, 80), 10, 100),
      obstacles: obstacles,
      wallGap: clamp(num(src.wallGapCm, 10), 5, 100) / 100,
      thermostat: point(src.thermostat),
      sensor: point(src.sensor),
      start: point(src.start),
      voltage: num(src.voltage, 220) === 230 ? 230 : 220,
      tariff: src.tariff === "" || src.tariff == null ? null : Math.max(0, num(src.tariff, 0)),
      statWall: ["top", "left", "right"].indexOf(src.statWall) >= 0 ? src.statWall : "bottom",
      shape: cleanShape(src.shape, length, width),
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

  function quoteFor(pieces, includeInstall) {
    const cents = function (value) { return Math.round(value * 100); };
    let product = 0;
    let tape = 0;
    let install = 0;
    let tapeMissing = false;
    let installMissing = false;
    pieces.forEach(function (p) {
      product += p.qty * cents(p.price);
      if (p.tape === null) tapeMissing = true;
      else tape += p.qty * cents(p.tape);
      if (includeInstall) {
        if (p.install === null) installMissing = true;
        else install += p.qty * cents(p.install);
      }
    });
    return { currency: D.CURRENCY, product: product / 100, tape: tape / 100, install: install / 100,
      total: (product + tape + install) / 100, tapeMissing: tapeMissing,
      installMissing: installMissing, includeInstall: includeInstall, complete: !tapeMissing && !installMissing };
  }

  function collapsePieces(pieces) {
    const out = new Map();
    pieces.forEach(function (p) {
      if (out.has(p.sku)) out.get(p.sku).qty += 1;
      else out.set(p.sku, Object.assign({}, p, { qty: 1 }));
    });
    return Array.from(out.values());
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

  function baseOption(line) {
    return {
      lineId: line.id, type: line.kind, brand: line.brand, brandName: line.brandName, title: line.title,
      needsScreed: !!line.needsScreed, coldLead: line.coldLead || 0, fixedStep: line.stepCm || null,
      ratedVoltage: line.ratedVoltage, tapeIncluded: !!line.tapeIncluded, pros: [], cons: []
    };
  }

  function buildMat(line, ctx) {
    const group = ctx.input.covering === "porcelain" || ctx.input.tileMm > 9 ? "thick" : "thin";
    if (ctx.input.goal !== "comfort" || line.matGroup !== group) return null;
    const factor = voltageFactor(ctx.input.voltage, line.ratedVoltage);
    const products = line.products.filter(function (item) { return item.power / item.area * factor <= ctx.covering.hardMaxQ; });
    const candidates = ctx.matLayouts || (ctx.matLayouts = WF.matLayouts(ctx.zone, line.width));
    const layout = WF.fitMat(candidates, products, line.width, ctx.start, ctx.input.allowMultipleMat ? 3 : 1);
    if (!layout) return null;
    const opt = baseOption(line);
    opt.products = layout.products;
    opt.layout = layout;
    opt.covered = layout.area;
    opt.power = opt.products.reduce(function (sum, p) { return sum + p.power; }, 0);
    opt.specific = opt.power / opt.covered;
    opt.pieceCount = opt.products.length;
    opt.blurb = "Мат шириной 50 см для укладки под плитку без толстой стяжки.";
    opt.pros.push("Шаг кабеля задан сеткой.", "Можно экономить высоту пола.");
    opt.cons.push("Сетку разворачивают между полосами. Кабель и муфты сохраняют целыми.");
    return opt;
  }

  function buildCable(line, ctx) {
    if ((line.needsScreed && ctx.input.screed !== "yes") || (ctx.input.goal === "main" && !line.twinCore)) return null;
    const trials = [];
    const factor = voltageFactor(ctx.input.voltage, line.ratedVoltage);
    const maxN = ctx.input.allowMultipleCable ? Math.min(8, Math.max(1, Math.ceil(ctx.area / 1.2))) : 1;
    const minCovered = Math.min(ctx.area * (maxN === 1 ? 0.30 : 0.45), ctx.area - 0.12);
    for (let n = 1; n <= maxN; n++) {
      for (const section of line.products) {
        const maxStep = Math.min(line.stepMax, 100 * ctx.area / (n * section.length));
        for (let step = Math.floor(maxStep * 2 + 1e-7) / 2; step >= line.stepMin; step -= 0.5) {
          const covered = n * section.length * step / 100;
          const q = section.power * n / covered;
          if (q * factor > ctx.covering.hardMaxQ || q * factor < 80) continue;
          if (covered < minCovered) continue;
          const heatGap = Math.max(0, ctx.loss.watts - Math.min(ctx.qSurface, q * ctx.eta * factor) * covered);
          const shortfall = ctx.input.goal === "main" ? Math.max(0, D.MAIN_COVERAGE - covered / ctx.roomArea) : 0;
          const mainPenalty = ctx.input.goal === "main" ? Math.min(60, heatGap / 25) + (shortfall > 1e-7 ? 300 + shortfall * 250 : 0) : 0;
          const rank = Math.abs(q * factor - ctx.targetQ) + (1 - covered / ctx.area) * 100 + (n - 1) * 12 + mainPenalty;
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
      opt.specific = trial.q;
      opt.stepCm = trial.step;
      opt.pieceCount = trial.n;
      opt.blurb = line.needsScreed ? "Двужильный нагревательный кабель для монтажа в стяжку." : "Двужильный нагревательный кабель для обхода мебели и вырезов.";
      opt.pros.push("Длина секции целиком проверена на плане.");
      opt.cons.push("Проверьте допустимый шаг и радиус изгиба по паспорту секции.");
      opt.layout = { paths: paths, along: along };
      return opt;
    }
    return null;
  }

  function finishOption(opt, ctx) {
    const v = voltageFactor(ctx.input.voltage, opt.ratedVoltage);
    opt.powerAtVoltage = opt.power * v;
    opt.current = opt.powerAtVoltage / ctx.input.voltage;
    opt.specificAtVoltage = opt.specific * v;
    const qUp = Math.min(ctx.qSurface, opt.specificAtVoltage * ctx.eta);
    opt.usefulW = qUp * opt.covered;
    opt.surfaceLimited = opt.specificAtVoltage * ctx.eta > ctx.qSurface + 3;
    opt.zoneArea = ctx.area;
    opt.roomShare = opt.covered / ctx.roomArea;
    opt.circuits = packCircuits(opt.products.map(function (p) { return p.power * v; }));
    opt.pieces = collapsePieces(opt.products);
    opt.pieces.forEach(function (p) {
      p.resistance = opt.ratedVoltage ? opt.ratedVoltage ** 2 / p.power : null;
      p.amps = p.power * v / ctx.input.voltage;
    });
    opt.quote = quoteFor(opt.pieces, ctx.input.includeInstall);
    if (opt.surfaceLimited) opt.cons.push("Теплоотдача ограничена температурой поверхности.");
    if (opt.pieceCount > 1) opt.cons.push("У каждой секции отдельный холодный конец.");
    return opt;
  }

  function scoreOption(opt, ctx) {
    const share = Math.min(1, opt.covered / ctx.area);
    let score = 100 - Math.abs(opt.specificAtVoltage - ctx.targetQ) * 0.45 - (1 - share) * 70;
    score -= (opt.pieceCount - 1) * 6;
    if (ctx.input.brand === opt.brand) score += 15;
    if (ctx.input.goal === "main") {
      if (opt.roomShare + 1e-7 >= D.MAIN_COVERAGE) score += 300;
      else score += opt.roomShare * 100;
      if (opt.usefulW >= ctx.loss.watts) score += 100;
      else score -= Math.min(60, (ctx.loss.watts - opt.usefulW) / 25);
    } else if (opt.type === "mat" && share >= 0.55) {
      score += 20;
    }
    return score;
  }

  function limitTemp(input, covering, loss) {
    if ((input.roomType === "bath" || D.ROOMS[input.roomType].wet) && covering.surfaceWet) return covering.surfaceWet;
    return covering.surface;
  }

  function thermostatText(opt, limitC) {
    return "Понадобится регулятор с датчиком пола. Ограничение температуры поверхности в расчёте " +
      ru(limitC, 0) + " °C. Регулятор и подключение оцениваются отдельно.";
  }

  function shoppingSentence(opt) {
    const bits = opt.pieces.map(function (p) {
      const qty = p.qty > 1 ? ru(p.qty, 0) + " × " : "";
      const size = p.length ? ru(p.length, 1) + " м, " + ru(p.power, 0) + " Вт" : (p.area ? ru(p.area, 2) + " м², " + ru(p.power, 0) + " Вт" : ru(p.power, 0) + " Вт");
      return qty + p.name + " (" + size + ")";
    });
    return bits.join("; ");
  }

  function electricSentence(opt, input) {
    return "Расчётный ток около " + ru(opt.current, 1) + " А при " + input.voltage +
      " В. Подключение, защиту и нагрузку регулятора сверяют с паспортом секции и условиями монтажа" +
      (opt.ratedVoltage ? "" : ". В прайсе не указано номинальное напряжение секции, поэтому ток оценён по указанной мощности");
  }

  function buildGeometry(opt, ctx) {
    const { input, stat, zone } = ctx;
    const { along } = opt.layout;
    const stepM = (opt.stepCm || opt.fixedStep || 0) / 100;
    const paths = (opt.layout.paths || []).map(function (path, i) {
      return path.map(function (p) { return { x: p.x, y: p.y, circuit: i + 1 }; });
    });
    const distance = function (a, b) { return Math.hypot(a.x - b.x, a.y - b.y); };
    const bands = opt.layout.bands || [];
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
    const starts = paths.length ? paths.map(function (path) { return path[0]; }) : opt.layout.starts;
    const start = starts[0] || null;
    const leadDistance = starts.reduce(function (max, p) { return Math.max(max, distance(stat, p)); }, 0);
    return { zone: zone.rect, gap: input.wallGap, obstacles: input.obstacles, paths: paths, bands: bands, along: along,
      stepM: stepM, sensor: sensor, thermostat: stat, start: start, starts: starts, leadDistance: leadDistance,
      sensorDistance: sensor ? distance(stat, sensor) : null, kind: opt.type };
  }

  function layersFor(opt, input, covering) {
    return [
      { t: "Основание пола", d: "Ровное, прочное и подготовленное по инструкции к клею или стяжке." },
      { t: opt.title, d: opt.type === "mat" ? "Мат раскладывается полосами по 50 см." : "Цельная секция кабеля укладывается по схеме." },
      { t: opt.needsScreed ? "Стяжка" : "Плиточный клей или подходящая смесь",
        d: "Допустимую толщину слоя и время до включения проверьте в паспорте нагревателя и смеси." },
      { t: covering.name, d: input.covering === "tile" ? "Толщина " + ru(input.tileMm, 1) + " мм." : "Покрытие для укладки по нагревательной системе." }
    ];
  }

  function stepsFor(opt, input, geometry, limitC) {
    const steps = [];
    steps.push("От стен оставьте " + ru(input.wallGap * 100, 0) + " см. Разметьте исключённые зоны и их отступы по плану.");
    steps.push("Терморегулятор установите в отмеченной точке стены, на высоте выключателя, в подрозетник. От него вниз — штроба под холодный конец и под гофру датчика. Рядом не должно быть стояка, духовки и сквозняка из двери: иначе датчик воздуха будет врать.");
    if (opt.type === "cable") {
      steps.push("Начинайте укладку с отмеченной точки старта. " + (geometry.along === "x"
        ? "Витки ведите вдоль длинной стороны, по горизонтали на плане."
        : "Витки ведите вдоль длинной стороны, по вертикали на плане.") + " Шаг " + ru(opt.stepCm, 1) + " см между центрами жил.");
      steps.push("При монтаже шаблон шага сверяют с паспортом секции. Нагревательный кабель нельзя пересекать, укорачивать или оставлять бухтой.");
      if (opt.pieceCount > 1) steps.push("На плане " + ru(opt.pieceCount, 0) + " отдельные секции. У каждой свой старт и непрерывный маршрут.");
    } else {
      steps.push("Разложите мат полосами по 50 см по схеме. При поворотах режут только сетку. Нагревательный кабель, муфты и концевики сохраняют целыми.");
      steps.push(opt.fixedStep ? "Шаг на сетке " + ru(opt.fixedStep, 0) + " см." : "Шаг задан сеткой вашего мата.");
    }
    steps.push("Датчик пола размещают по схеме в гофре с заглушкой. Проверьте расстояние до стены и длину гофры по инструкции терморегулятора.");
    if (opt.coldLead) steps.push("Холодный конец " + ru(opt.coldLead, 1) + " м. Муфта остаётся на полу в зоне обогрева. В стену уходит только холодный провод. Требуемую длину подключения сверьте перед монтажом.");
    steps.push("До заливки и после неё измерьте сопротивление каждого контура и сравните с паспортом. Фактическое значение должно соответствовать паспорту.");
    steps.push("Не включайте пол, пока клей или стяжка не наберут прочность. На регуляторе сразу поставьте предел " + ru(limitC, 0) + " °C. Соблюдайте инструкцию производителя и проверьте подключение с электриком.");
    return steps;
  }

  function directionText(opt, geometry) {
    if (opt.type === "cable") {
      const direction = geometry.along === "x" ? "горизонтально" : "вертикально";
      return "Основные витки идут " + direction + ". Сплошная линия показывает маршрут целой секции, пунктир — прямое расстояние до регулятора. Кружок на другом конце обозначает конец секции.";
    }
    return "На плане показаны полосы мата шириной 50 см. Цвет разделяет рулоны, а точки поворота сетки уточняются при укладке.";
  }

  function whyText(opt, ctx) {
    const percent = ru(opt.roomShare * 100, 0);
    return "Нагреватель занимает около " + ru(opt.covered, 2) + " м², или " + percent +
      "% площади комнаты. Из " + ru(ctx.area, 2) + " м² доступной зоны исключены препятствия и отступы.";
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
      costMain: tariff !== null ? electric * tariff : null,
      costComfort: tariff !== null ? comfort * tariff : null
    };
  }

  function present(opt, ctx) {
    const limitC = ctx.limitC;
    opt.layers = layersFor(opt, ctx.input, ctx.covering);
    opt.geometry = buildGeometry(opt, ctx);
    opt.steps = stepsFor(opt, ctx.input, opt.geometry, limitC);
    opt.direction = directionText(opt, opt.geometry);
    opt.why = whyText(opt, ctx);
    opt.thermostat = thermostatText(opt, limitC);
    opt.shopping = shoppingSentence(opt);
    opt.electric = electricSentence(opt, ctx.input);
    opt.limitC = limitC;
    opt.energy = energyFor(opt, ctx);
    if (opt.surfaceLimited) {
      opt.pros = opt.pros.concat(["Запас паспортной мощности даёт быстрый прогрев, а температуру всё равно держит регулятор."]);
    }
    return opt;
  }

  function verdict(useful, loss, air, outdoor, surfaceLimited, goal, roomShare, zoneShare) {
    const ratio = loss > 0 ? useful / loss : 1;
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
        level: zoneShare >= 0.6 ? "ok" : "warn",
        title: zoneShare >= 0.6 ? "Комфортный подогрев" : "Подогрев части свободной зоны",
        lead: "Нагреватель занимает около " + ru(zoneShare * 100) + "% доступной зоны. Радиаторы остаются основным источником тепла.",
        heatLevel: level,
        heatTitle: ratio >= 1 ? "Если убрать другие отопители" : "Хватит ли отопить комнату только полом",
        heatLine: heatLine,
        tBal: tBal,
        ratio: ratio,
        missing: missing
      };
    }
    if (roomShare + 1e-7 < D.MAIN_COVERAGE) {
      const text = "Кабель занимает около " + ru(roomShare * 100, 0) + "% пола. Для основного отопления в этом расчёте требуется минимум 75%.";
      return { level: "bad", title: "Недостаточная площадь для основного отопления", lead: text,
        heatLevel: level, heatTitle: "Тепловой баланс", heatLine: heatLine, tBal: tBal, ratio: ratio, missing: missing };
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
      { name: "Площадь пола", text: "По контуру комнаты " + ru(ctx.roomArea, 2) + " м². После учёта выбранной зоны, препятствий и отступов доступно " + ru(ctx.area, 2) + " м²." },
      { name: "Теплопотери", text: "Q = 1,1 × (ограждения + 0,34 × n × V × ΔT) = " + ru(loss.watts, 0) + " Вт. ΔT = " + ru(loss.delta, 0) + " °C, объём " + ru(loss.volume, 1) + " м³, окна " + ru(loss.windows, 1) + " м², n = " + ru(loss.airChange, 1) + ". Утепление: " + loss.uName + "." },
      { name: "Поверхность", text: "q = 8,92 × (t_пола − t_воздуха)^1,1 = " + ru(ctx.qSurface, 0) + " Вт/м² при пределе " + ru(ctx.limitC, 0) + " °C и воздухе " + ru(loss.air, 0) + " °C. Выше этого пол в комнату стабильно не отдаёт." },
      { name: "Доля вверх", text: "Из ватт секции в комнату уходит около " + ru(ctx.eta * 100, 0) + " %. Остальное греет перекрытие. Доля зависит от утеплителя под нагревателем." }
    ];
    if (best) {
      const length = best.products.reduce(function (sum, p) { return sum + (p.length || 0); }, 0);
      lines.push({
        name: "Площадь обогрева S′",
        text: best.stepCm
          ? "Оценка по длине греющей части и шагу: " + ru(length, 1) + " м × " + ru(best.stepCm, 1) + " см / 100 = " + ru(best.covered, 2) + " м²."
          : "Суммарная площадь сетки уложенных матов: " + ru(best.covered, 2) + " м²."
      });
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
    if ((input.below === "ground" || input.below === "outdoor" || input.below === "unheated") && input.underlay !== "xps50" && input.underlay !== "xps20") {
      w.push({ level: "warn", text: "Снизу холодный контур, а утеплителя под полом нет. Без XPS 30–50 мм заметная часть электричества уйдёт вниз. Это важнее, чем выбор между двумя матами." });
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
        : (best.fixedStep ? "Шаг на мате " + ru(best.fixedStep, 0) + " см." : "Шаг задан сеткой мата."),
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
    const thickness = raw && num(raw.tileMm, NaN);
    if (input.covering === "tile" && raw && raw.tileMm != null && raw.tileMm !== "" && !(thickness >= 1 && thickness <= 40)) {
      errors.push("Укажите толщину плитки от 1 до 40 мм.");
    }
    if (!errors.length && !WF.validShape(input.shape)) errors.push("Проверьте контур комнаты. Его границы не должны пересекаться.");
    if (errors.length) return { ok: false, errors: errors, warnings: [], input: input, best: null };

    const zone = WF.makeZone(input);
    const roomArea = zone.floorArea;
    const area = zone.area;
    if (area < 0.35) {
      return { ok: false, errors: ["Свободной площади меньше 0,35 м². Проверьте размеры и отступы на плане."], warnings: [], input: input, best: null, roomArea: roomArea, area: area };
    }

    const covering = D.COVERINGS[input.covering];
    if (covering.id === "other") {
      return { ok: true, best: null, input: input, area: area, roomArea: roomArea, warnings: [
        { level: "warn", text: "В текущем прайсе есть системы для плитки и керамогранита. Для другого покрытия подбор недоступен." }
      ] };
    }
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
      if (input.system !== "auto" && input.system !== line.kind) return;
      const opt = line.kind === "mat" ? buildMat(line, ctx) : buildCable(line, ctx);
      if (!opt) return;
      finishOption(opt, ctx);
      opt.score = scoreOption(opt, ctx);
      options.push(opt);
    });
    options.sort(function (a, b) { return b.score - a.score || a.quote.product - b.quote.product; });
    const forced = options.findIndex(function (o) { return o.lineId === input.forceLine; });
    if (forced > 0) options.unshift(options.splice(forced, 1)[0]);
    if (forced < 0) input.forceLine = null;

    const warnings = extraWarnings(input, covering, loss, area);
    if (input.system === "cable" && !input.allowMultipleCable && !options.some(function (opt) { return opt.type === "cable"; })) {
      warnings.unshift({ level: "warn", text: "Под эти условия не удалось подобрать одну кабельную секцию. Чтобы рассчитать несколько секций, включите их в разделе «Нагреватель и смета»." });
    }

    if (!options.length) {
      return {
        ok: true,
        best: null,
        alternatives: [],
        options: [],
        errors: [],
        warnings: warnings.concat([{ level: "bad", text: "В прайсе нет подходящего комплекта для этих размеров, покрытия и настроек. Проверьте план и тип нагревателя." }]),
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
    if (best.type === "mat" && !input.allowMultipleMat && best.covered < area * 0.6) {
      warnings.push({ level: "warn", text: "Один рулон обогревает только часть свободной зоны. Чтобы разрешить отдельные маты для других участков, включите «Разрешить несколько рулонов мата»." });
    }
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
    const vrd = verdict(best.usefulW, loss.watts, loss.air, loss.outdoor, best.surfaceLimited, input.goal, best.roomShare, best.covered / area);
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
        quote: alt.quote, roomShare: alt.roomShare,
        needsScreed: alt.needsScreed
      };
    });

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

  WF.quoteFor = quoteFor;
  WF.ru = ru;
  WF.freeArea = freeArea;
  WF.surfaceFlux = surfaceFlux;
  WF.calculate = calculate;
  WF.normalize = normalize;
  WF.rectShape = rectShape;
  WF.isRectangle = isRectangle;
  WF.scaleShape = scaleShape;
  WF.polygonArea = polygonArea;
})(typeof window !== "undefined" ? window : globalThis);
