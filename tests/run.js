const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const sandbox = { console: console };
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(root, "js/data.js"), "utf8"), sandbox, { filename: "data.js" });
vm.runInContext(fs.readFileSync(path.join(root, "js/geometry.js"), "utf8"), sandbox, { filename: "geometry.js" });
vm.runInContext(fs.readFileSync(path.join(root, "js/route.js"), "utf8"), sandbox, { filename: "route.js" });
vm.runInContext(fs.readFileSync(path.join(root, "js/calc.js"), "utf8"), sandbox, { filename: "calc.js" });
vm.runInContext(fs.readFileSync(path.join(root, "js/layout.js"), "utf8"), sandbox, { filename: "layout.js" });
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
assert(bath.best.brand === "warmehaus", "по умолчанию приоритет WÄRMEHAUS");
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

const living = WF.calculate(WF.EXAMPLES.living);
assert(living.ok && living.best && living.best.type === "film", "под ламинат выбирается плёнка, а не " + (living.best && living.best.title));
assert(living.best.specific <= 160, "под ламинат не предлагается жёсткая мощность выше 160");
assert(living.best.power > 500, "плёнка на гостиную не символическая");

const cableCase = WF.calculate({
  roomType: "bath", length: 3.5, width: 2.5, cityId: "moscow", goal: "comfort",
  covering: "tile", system: "auto", brand: "either", screed: "yes",
  areaMode: "obstacles", obstacles: [], insulation: "unknown", below: "heated", above: "heated"
});
const thc = cableCase.options.filter(function (o) { return o.lineId === "gm-thc20"; })[0];
assert(thc, "для 8,75 м² есть секция THC20");
assert(thc.stepCm >= 7.5 && thc.stepCm <= 17.5, "шаг THC20 попадает в допуск");
assert(thc.covered < cableCase.roomArea && approx(thc.covered * thc.specific, thc.power, 1), "THC20 рассчитан по площади маршрута с отступами");

const forced = WF.calculate({
  roomType: "bath", length: 2.5, width: 2.2, covering: "tile", system: "film",
  goal: "comfort", areaMode: "percent", percent: 80, cityId: "moscow"
});
assert(forced.ok && forced.best && forced.best.type === "film", "принудительная плёнка считается");
assert(forced.warnings.some(function (w) { return w.text.indexOf("плитк") >= 0; }), "под плитку плёнка помечена как плохой выбор");

const big = WF.calculate({
  roomType: "living", length: 6, width: 5, covering: "tile", goal: "main", screed: "yes",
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
assert(singleBath.warnings.some(function (warning) { return warning.text.includes("% доступной площади"); }),
  "видно, какую часть зоны рассчитано греть короткой секцией");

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
