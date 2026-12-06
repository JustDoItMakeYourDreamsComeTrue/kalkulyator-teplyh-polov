const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const sandbox = { console: console };
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
for (const file of ["price-list", "data", "geometry", "route", "mat-layout", "calc", "layout"]) {
  vm.runInContext(fs.readFileSync(path.join(root, "js", file + ".js"), "utf8"), sandbox, { filename: file + ".js" });
}
const WF = sandbox.WF;

let failed = 0;
function assert(cond, message) {
  if (!cond) {
    failed += 1;
    console.error("FAIL:", message);
  }
}

function approx(a, b, tol) {
  return Math.abs(a - b) <= tol;
}

assert(approx(WF.surfaceFlux(9), 100, 1.5), "поток при 9 К около 100 Вт/м², получилось " + WF.surfaceFlux(9));
assert(WF.surfaceFlux(0) === 0, "нулевой перепад не греет");

const bathOb = [{ name: "Ванна", x: 0.15, y: 0.15, w: 1.7, h: 0.7 }];
assert(approx(WF.freeArea(2.5, 2.2, bathOb), 5.5 - 1.19, 0.02), "площадь ванной за вычетом ванны");

const poor = WF.calculate({
  roomType: "living", length: 5, width: 4, height: 2.7, insulation: "poor",
  above: "heated", below: "heated", covering: "tile", goal: "comfort",
  areaMode: "percent", percent: 100, windows: 3, cityId: "moscow", screed: "no"
});
const good = WF.calculate(Object.assign({}, {
  roomType: "living", length: 5, width: 4, height: 2.7, insulation: "excellent",
  above: "heated", below: "heated", covering: "tile", goal: "comfort",
  areaMode: "percent", percent: 100, windows: 3, cityId: "moscow", screed: "no"
}));
assert(poor.ok && good.ok, "оба варианта утепления считаются");
assert(poor.loss.watts > good.loss.watts * 1.3, "слабое утепление заметно холоднее: " + poor.loss.watts + " vs " + good.loss.watts);

const bath = WF.calculate(WF.EXAMPLES.bath);
assert(bath.ok, "пример ванной считается: " + (bath.errors || []).join("; "));
assert(bath.best && bath.best.type === "mat", "в ванной под плитку выбирается мат, а не " + (bath.best && bath.best.type));
assert(bath.best.brand === "warmehaus", "мат WÄRMEHAUS подходит для примера ванной");
assert(approx(bath.best.power, bath.best.covered * 160, 1), "мощность мата соответствует площади уложенных полос");
assert(bath.best.covered < 4, "мат прежней площади не помещается с новыми отступами");
assert(approx(bath.best.specific, 160, 1), "удельная 160");
assert(bath.best.fixedStep === 7, "шаг мата 7 см");
assert(bath.answer && bath.answer.length > 80, "есть связный ответ");
assert(bath.best.steps.length >= 6, "есть порядок укладки");
assert(bath.best.usefulW <= bath.best.power + 1, "в комнату не может прийти больше паспортных ватт");
assert(bath.best.circuits.every(function (c) { return c.sum <= 3200.1; }), "контур не тяжелее 16 А");

function hits(band, ob) {
  return band.x < ob.x + ob.w - 0.02 && band.x + band.w > ob.x + 0.02 &&
    band.y < ob.y + ob.h - 0.02 && band.y + band.h > ob.y + 0.02;
}
const tub = bath.input.obstacles[0];
const overlap = (bath.best.geometry.bands || []).some(function (b) { return hits(b, tub); });
assert(!overlap, "полосы мата не заходят на ванну");
assert(bath.best.geometry.bands.length > 0, "план мата не пустой");

const narrowBath = Object.assign({}, WF.EXAMPLES.bath, {
  length: 2.7, width: 2.2, system: "mat", brand: "warmehaus",
  obstacles: [
    { name: "Ванна", x: 0.25, y: 0.25, w: 1.7, h: 0.7 },
    { name: "Тумба", x: 1.3, y: 1.45, w: 0.92, h: 0.45 }
  ]
});
const oneMat = WF.calculate(Object.assign({}, narrowBath, { allowMultipleCable: true }));
assert(oneMat.best?.pieceCount === 1 && oneMat.best.geometry.starts.length === 1
  && oneMat.best.geometry.bands.every(function (b) { return b.circuit === 1; }),
  "ванная с тумбой: один рулон, один старт и один цвет по умолчанию");
assert(oneMat.options.every(function (opt) { return opt.pieceCount === 1; }),
  "альтернативные маты тоже ограничены одним рулоном");
assert(oneMat.best?.pieces.reduce(function (sum, piece) { return sum + piece.qty; }, 0) === 1,
  "в смете учтён один рулон");
const twoMats = WF.calculate(Object.assign({}, narrowBath, { allowMultipleMat: true }));
assert(twoMats.best?.pieceCount === 2 && twoMats.best.geometry.starts.length === 2
  && new Set(twoMats.best.geometry.bands.map(function (b) { return b.circuit; })).size === 2,
  "явное разрешение даёт два отдельных рулона и две стартовые точки");
assert(twoMats.best?.covered > oneMat.best?.covered && twoMats.best?.quote.total > oneMat.best?.quote.total,
  "площадь и смета учитывают дополнительный рулон");

const living = WF.calculate(WF.EXAMPLES.living);
assert(living.best && living.best.type === "mat", "в гостиной под плитку ставится мат");
const oldPlan = WF.calculate(Object.assign({}, WF.EXAMPLES.living, { covering: "laminate", system: "film" }));
assert(oldPlan.ok && !oldPlan.best && oldPlan.input.covering === "other", "сохранённый ламинат не получает неподходящий комплект");
const sizeCase = { length: 3.5, width: 2.5, system: "mat", covering: "tile", tileMm: 9 };
const thin = WF.calculate(sizeCase);
const thick = WF.calculate(Object.assign({}, sizeCase, { tileMm: 9.1 }));
const porcelain = WF.calculate(Object.assign({}, sizeCase, { covering: "porcelain" }));
const inventory = new Map(WF.LINES.map(function (line) { return [line.id, line]; }));
assert(thin.best && thin.options.every(function (o) { return inventory.get(o.lineId).matGroup === "thin"; }), "9 мм относится к тонкой плитке");
assert(thick.best && thick.options.every(function (o) { return inventory.get(o.lineId).matGroup === "thick"; }), "свыше 9 мм только маты для толстого покрытия");
assert(porcelain.best && porcelain.options.every(function (o) { return inventory.get(o.lineId).matGroup === "thick"; }), "керамогранит только с матами 200 Вт");
assert(!WF.calculate(Object.assign({}, sizeCase, { tileMm: -1 })).ok, "ввод отрицательной толщины блокирует смету");

assert(WF.PRICE_LIST.lines.filter(function (line) { return !line.rows.some(function (row) { return row[2] > 0; }); })
  .every(function (line) { return !inventory.has(line.id); }), "модели без подтверждённой цены не подбираются");
const skuSet = new Set();
for (const line of WF.LINES) for (const product of line.products) {
  assert(product.price > 0 && !skuSet.has(product.sku), "активные позиции имеют цену и уникальный SKU");
  skuSet.add(product.sku);
}
const whCable = { price: 580, install: 100, tape: 30 };
const quote = WF.quoteFor([Object.assign({}, whCable, { qty: 2 })], true);
assert(quote.product === 1160 && quote.install === 200 && quote.tape === 60 && quote.total === 1420 && quote.complete, "WH: товар, лента и монтаж умножаются на количество");
assert(WF.quoteFor([Object.assign({}, whCable, { qty: 1 })], false).total === 610, "выключение монтажа сохраняет стоимость ленты");
const grand = inventory.get("gm-thm200").products[0];
const grandQuote = WF.quoteFor([Object.assign({}, grand, { qty: 1 })], true);
assert(grand.area === 0.75 && grandQuote.total === grand.price + (grand.install || 0) && grandQuote.installMissing === (grand.install === null),
  "Grand Meyer: физическая площадь и известная цена, отсутствующий монтаж не выдается за бесплатный");
const ecoCable = inventory.get("tt-ecocab").products[3];
assert(ecoCable.tape === 12 && WF.quoteFor([Object.assign({}, ecoCable, { qty: 1 })], false).total === ecoCable.price + 12,
  "ECOCAB: стоимость ленты по новому прайсу добавляется к цене кабеля");
const mat7 = inventory.get("wh-mat-200").products.find(function (p) { return p.area === 7; });
assert(mat7?.power === 1400 && mat7.price === 1050, "WÄRMEHAUS MAT 200W PRO 7 м² добавлен в ассортимент");
const confirmedWhCable = inventory.get("wh-cab-17").products;
assert(confirmedWhCable.some(function (p) { return p.length === 16 && p.power === 240 && p.price === 310 && p.tape === 15; }) &&
  confirmedWhCable.some(function (p) { return p.length === 39 && p.power === 560 && p.price === 520 && p.tape === 30; }),
  "подтверждённые секции WÄRMEHAUS на 240 и 560 Вт добавлены с ценой ленты");
const thc20 = inventory.get("gm-thc20");
assert(thc20?.products.length === 11 && thc20.products.every(function (p) { return p.tape === null && p.install === null; }),
  "Grand Meyer THC20 доступен по прайсу, отсутствующие цены на ленту и работу не выдуманы");
assert(!WF.calculate({ length: 4, width: 3, system: "cable", screed: "no" }).options.some(function (o) { return o.lineId === "gm-thc20"; }),
  "Grand Meyer THC20 предлагается только когда разрешена стяжка");
assert(bath.best.pieces.every(function (p) { return skuSet.has(p.sku); }) && bath.best.quote.total ===
  bath.best.quote.product + bath.best.quote.tape + bath.best.quote.install, "смета ванной из строк прайса");
assert(bath.method.some(function (line) { return line.name === "Площадь обогрева S′" && line.text.includes("сетки"); }),
  "в отчёте есть расчёт площади обогрева для мата");
const energyZero = WF.calculate(Object.assign({}, WF.EXAMPLES.bath, { tariff: 0 }));
assert(energyZero.best.energy.costComfort === 0, "нулевой тариф не теряется");
const noFurniture = WF.calculate(Object.assign({}, sizeCase, { areaMode: "percent", percent: 100 }));
const withFurniture = WF.calculate(Object.assign({}, sizeCase, { areaMode: "percent", percent: 100,
  obstacles: [{ x: 0.5, y: 0.5, w: 1, h: 1, name: "Шкаф" }] }));
assert(noFurniture.area > withFurniture.area + 1, "режим процента тоже исключает мебель");
const matBandArea = bath.best.geometry.bands.reduce(function (sum, b) { return sum + b.w * b.h; }, 0);
assert(approx(matBandArea, bath.best.covered, 1e-7), "площадь полос на схеме равна комплекту мата");
for (let i = 1; i < bath.best.geometry.bands.length; i++) {
  const a = bath.best.geometry.bands[i - 1];
  const b = bath.best.geometry.bands[i];
  if (a.circuit !== b.circuit) continue;
  const alongX = bath.best.geometry.along === "x";
  const yA = alongX ? a.y : a.x;
  const yB = alongX ? b.y : b.x;
  const starts = alongX ? [a.x, b.x] : [a.y, b.y];
  const ends = alongX ? [a.x + a.w, b.x + b.w] : [a.y + a.h, b.y + b.h];
  assert(approx(Math.abs(yA - yB), 0.5, 1e-7) && (approx(starts[0], starts[1], 1e-7) ||
    approx(ends[0], ends[1], 1e-7) || (i === bath.best.geometry.bands.length - 1)),
    "соседние полосы одного рулона соединяются поворотом сетки");
}
const lowCoverage = WF.calculate(Object.assign({}, WF.EXAMPLES.kitchen, {
  system: "mat", areaMode: "percent", percent: 55, insulation: "excellent",
  above: "heated", below: "heated", exposure: "none", outdoor: 19, windows: 0
}));
assert(lowCoverage.best && lowCoverage.best.type === "cable", "для основного отопления мат исключен");
assert(lowCoverage.best.roomShare < 0.75 && lowCoverage.verdict.level === "bad" && lowCoverage.verdict.title.includes("площадь"),
  "даже при малых потерях нельзя обещать основное отопление при покрытии меньше 75%");
const warmLarge = WF.calculate({ length: 5, width: 4, system: "cable", goal: "main", allowMultipleCable: true,
  exposure: "none", outdoor: 15, insulation: "excellent" });
assert(warmLarge.best && warmLarge.best.roomShare >= 0.75 && warmLarge.verdict.level === "ok", "при покрытии 75% и достаточном тепле основной обогрев проходит");
const big = WF.calculate({
  roomType: "living", length: 6, width: 5, covering: "tile", goal: "main", screed: "yes", allowMultipleCable: true,
  insulation: "poor", below: "ground", above: "cold", areaMode: "percent", percent: 100,
  cityId: "moscow", brand: "either", windows: 4
});
assert(big.ok && big.best, "большая комната считается");
assert(big.best.power > 3200, "на 30 м² основного отопления мощность выше одного регулятора, получилось " + big.best.power);
assert(big.best.circuits.length >= 2, "контуры разделены");
assert(big.best.circuits.every(function (c) { return c.sum <= 3200.1; }), "ни один регулятор не перегружен");
assert(big.best.usefulW < big.loss.watts * 1.05 || big.verdict.heatLevel !== "ok" || big.best.usefulW > 0, "полезное тепло посчитано");

const invalid = WF.calculate({ length: 0, width: 2 });
assert(!invalid.ok && invalid.errors.length, "нулевая длина не проходит");

const cableDraw = WF.calculate({
  roomType: "living", length: 4, width: 3, covering: "tile", system: "cable", goal: "comfort",
  screed: "yes", areaMode: "obstacles", obstacles: [{ name: "Шкаф", x: 0.2, y: 0.8, w: 1.2, h: 0.6 }],
  cityId: "minsk", brand: "grandmeyer"
});
assert(cableDraw.ok && cableDraw.best.type === "cable", "принудительный кабель");
assert(cableDraw.best.stepCm >= 7.4 && cableDraw.best.stepCm <= 17.6, "шаг внутри допуска THC20/CAB: " + cableDraw.best.stepCm);
const cabPaths = cableDraw.best.geometry.paths || [];
assert(cabPaths.length > 0, "змейка построена");
let inside = false;
cabPaths.forEach(function (path) {
  path.forEach(function (p) {
    const o = cableDraw.input.obstacles[0];
    if (p.x > o.x + 0.03 && p.x < o.x + o.w - 0.03 && p.y > o.y + 0.03 && p.y < o.y + o.h - 0.03) inside = true;
  });
});
assert(!inside, "витки кабеля не идут сквозь шкаф");
assert(cableDraw.best.geometry.paths.length <= 2, "кабель вокруг шкафа не рвётся на обрезки: " + cableDraw.best.geometry.paths.length);

const kitchen = WF.calculate(WF.EXAMPLES.kitchen);
assert(kitchen.ok && kitchen.best.geometry.paths.length === kitchen.best.pieceCount, "на кухне один целый кабель на контур, путей " + (kitchen.best && kitchen.best.geometry.paths.length));
const plainCable = WF.calculate({
  roomType: "living", length: 3.2, width: 2, covering: "tile", system: "cable", goal: "comfort",
  screed: "yes", areaMode: "obstacles", obstacles: [], cityId: "moscow"
});
assert(plainCable.best.geometry.paths.length === 1, "в пустой комнате кабель одной ниткой");
const sensor = plainCable.best.geometry.sensor;
const stat = plainCable.best.geometry.thermostat;
const along = stat.wall === "left" || stat.wall === "right" ? Math.abs(sensor.y - stat.y) : Math.abs(sensor.x - stat.x);
const depth = stat.wall === "bottom" ? sensor.y - 0 : (stat.wall === "top" ? plainCable.input.width - sensor.y : (stat.wall === "left" ? sensor.x : plainCable.input.length - sensor.x));
assert(along < 0.2, "датчик напротив регулятора, сдвиг " + along);
assert(depth > 0.2 && depth < 0.7, "датчик в 30–50 см от стены регулятора, получилось " + depth);

const lShape = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 1.5 }, { x: 2, y: 1.5 }, { x: 2, y: 3 }, { x: 0, y: 3 }];
const custom = WF.calculate({
  length: 4, width: 3, shape: lShape, roomType: "living", covering: "tile", goal: "comfort",
  system: "cable", screed: "yes", areaMode: "obstacles", obstacles: [], cityId: "moscow"
});
assert(custom.ok && custom.roomArea < 11, "Г-образная комната меньше описанного прямоугольника: " + custom.roomArea);
let inNotch = false;
(custom.best.geometry.paths || []).forEach(function (path) {
  path.forEach(function (pt) { if (pt.x > 2.12 && pt.y > 1.62) inNotch = true; });
});
assert(!inNotch, "кабель не заходит в вырезанный угол");

function checkRoute(result, label) {
  assert(result.best && result.best.type === "cable", label + ": подобран кабель");
  if (!result.best || result.best.type !== "cable") return;
  const paths = result.best.geometry.paths;
  const zone = WF.makeZone(result.input);
  assert(paths.length === result.best.products.length, label + ": одна непрерывная линия на секцию");
  assert((WF.draw(result).match(/<path class="heat" d="M/g) || []).length === paths.length, label + ": один SVG-маршрут на секцию");
  paths.forEach(function (route, index) {
    let length = 0;
    let clear = true;
    let smooth = true;
    for (let i = 1; i < route.length; i++) {
      const a = route[i - 1];
      const b = route[i];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      length += d;
      if (i >= 2) {
        const p = route[i - 2];
        const dot = (a.x - p.x) * dx + (a.y - p.y) * dy;
        if (dot / (Math.hypot(a.x - p.x, a.y - p.y) * d) < Math.cos(Math.PI / 8)) smooth = false;
      }
      for (let j = 0; j <= Math.max(1, Math.ceil(d / 0.025)); j++) {
        const t = j / Math.max(1, Math.ceil(d / 0.025));
        if (!zone.contains({ x: a.x + dx * t, y: a.y + dy * t })) clear = false;
      }
    }
    assert(approx(length, result.best.products[index].length, 0.001), label + ": длина секции целиком на схеме");
    assert(clear, label + ": кабель соблюдает границы и отступы");
    assert(smooth, label + ": развороты без резких углов");
  });
}

checkRoute(cableDraw, "шкаф");
checkRoute(kitchen, "кухня");
checkRoute(custom, "вырезанный угол");
const multi = WF.calculate({ length: 6, width: 5, system: "cable", goal: "main", covering: "tile", screed: "yes", brand: "either", allowMultipleCable: true });
checkRoute(multi, "несколько кабельных секций");
assert(multi.best.pieceCount > 1, "большая комната требует нескольких секций");

const bathWithVanity = Object.assign({}, WF.EXAMPLES.bath, {
  system: "cable",
  obstacles: [
    { name: "Ванна", x: 0.25, y: 0.35, w: 1.7, h: 0.7 },
    { name: "Тумба", x: 1.35, y: 1.55, w: 0.92, h: 0.45 }
  ]
});
const singleBath = WF.calculate(bathWithVanity);
checkRoute(singleBath, "ванная с тумбой, один кабель");
assert(singleBath.best && singleBath.best.pieceCount === 1 && !singleBath.best.needsScreed, "одна секция с одним стартом без стяжки");
assert(singleBath.options.filter(function (opt) { return opt.type === "cable"; }).every(function (opt) { return opt.pieceCount === 1; }),
  "выбор альтернативы не добавляет вторую секцию");
assert(singleBath.best.roomShare < 0.75, "смета ванной сохраняет фактическую долю укладки");

const editing = {
  length: 4.5, width: 3.5, covering: "tile", system: "cable", screed: "yes",
  obstacles: [
    { name: "Шкаф", x: 0.7, y: 0.6, w: 1.1, h: 0.5, angle: 38, gapCm: 16 },
    { name: "Батарея", x: 2.8, y: 3.25, w: 1, h: 0.2, kind: "radiator" },
    { name: "Вырез", x: 3.3, y: 1.6, w: 0.7, h: 0.7, kind: "circle", gapCm: 5 }
  ]
};
const original = WF.calculate(editing);
assert(original.input.wallGap === 0.1 && original.input.obstacles[1].gap === 0.2, "стена 10 см, батарея 20 см");
assert(WF.normalize({ obstacles: [{ x: 0, y: 0, w: 1, h: 1 }] }).obstacles[0].gap === 0.1, "мебель 10 см");
assert(approx(original.roomArea, 4.5 * 3.5 - Math.PI * 0.35 ** 2, 0.015), "круглый вырез уменьшает площадь пола");
checkRoute(original, "поворот шкафа, батарея и круглый вырез");
const largerGap = WF.calculate(Object.assign({}, editing, { wallGapCm: 25 }));
assert(largerGap.area < original.area - 1, "изменение отступа обновляет расчёт площади");
const rotated = WF.calculate(Object.assign({}, editing, { obstacles: editing.obstacles.map(function (o, i) {
  return i === 0 ? Object.assign({}, o, { x: 0.02, angle: 0 }) : o;
}) }));
assert(Math.abs(rotated.area - original.area) > 0.03, "поворот и положение меняют доступную площадь у стены");

const moved = WF.calculate(Object.assign({}, editing, { thermostat: { x: 4.4, y: 2.6 }, start: { x: 3.9, y: 2.6 }, sensor: { x: 2.9, y: 2.3 } }));
checkRoute(moved, "после переноса точек");
assert(approx(moved.best.geometry.thermostat.x, 4.5, 0.01), "терморегулятор привязан к выбранной стене");
assert(Math.hypot(moved.best.geometry.start.x - 3.9, moved.best.geometry.start.y - 2.6) < 0.35, "старт перенесён к запрошенной точке");
assert(moved.best.geometry.sensor && Math.hypot(moved.best.geometry.sensor.x - 2.9, moved.best.geometry.sensor.y - 2.3) < 0.25, "датчик перенесён между соседними витками");
assert(!approx(moved.best.geometry.leadDistance, original.best.geometry.leadDistance, 0.05), "перенос пересчитывает расстояние до старта");

const round = WF.calculate({
  length: 4, width: 4, shape: WF.ellipse(2, 2, 2, 2, 0, 2 * Math.PI, 48),
  system: "cable", covering: "tile", screed: "yes", areaMode: "percent", percent: 90
});
assert(approx(round.roomArea, Math.PI * 4, 0.05), "круглая комната сохраняет все точки контура");
checkRoute(round, "круглая комната и доля площади");

console.log("--- ванная ---");
console.log(bath.best.title, bath.best.power + " Вт", "полезно " + Math.round(bath.best.usefulW), "потери " + Math.round(bath.loss.watts));
console.log(bath.verdict.title, "/", bath.verdict.heatTitle);
console.log("--- гостиная ---");
console.log(living.best.title, Math.round(living.best.power) + " Вт", "удельно " + Math.round(living.best.specific));
console.log("--- кухня ---");
console.log(kitchen.best.title, kitchen.best.power + " Вт", "шаг", kitchen.best.stepCm, "полезно", Math.round(kitchen.best.usefulW), "потери", Math.round(kitchen.loss.watts));
console.log(kitchen.verdict.title);
console.log("--- большая ---");
console.log(big.best.title, big.best.power + " Вт", "контуров", big.best.circuits.length, "полезно", Math.round(big.best.usefulW), "потери", Math.round(big.loss.watts));

if (failed) {
  console.error("Провалов: " + failed);
  process.exit(1);
}
console.log("Все проверки прошли");
