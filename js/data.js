/* Каталог формируется из price-list.js. Здесь также хранятся настройки расчёта и примеры. */
(function (root) {
  const WF = root.WF = root.WF || {};

  WF.CIRCUIT_LIMIT_W = 3200;
  const brands = new Map();
  const ids = new Set();
  const skus = new Set();
  const money = function (value) { return Number.isFinite(value) && value >= 0 && value <= 1e6; };
  const optionalMoney = function (value) { return money(value) ? value : null; };
  WF.CURRENCY = "BYN";
  const lines = Array.isArray(WF.PRICE_LIST?.lines) ? WF.PRICE_LIST.lines : [];
  WF.LINES = lines.flatMap(function (line) {
    if (!line || !line.id || ids.has(line.id) || !Array.isArray(line.rows)) return [];
    const mat = line.kind === "mat";
    const validMat = mat && line.width === 0.5 && ["thin", "thick"].includes(line.matGroup);
    const validCable = line.kind === "cable" && Number.isFinite(line.stepMin) && Number.isFinite(line.stepMax) &&
      line.stepMin >= 5 && line.stepMax <= 25 && line.stepMax >= line.stepMin;
    if (!validMat && !validCable) return [];
    ids.add(line.id);
    const products = line.rows.flatMap(function (row) {
      if (!Array.isArray(row)) return [];
      const [size, power, price, install, tapeOrSku, cableSku] = row;
      if (!Number.isFinite(size) || size <= 0 || size > 300 || !Number.isFinite(power) ||
          power <= 0 || power > WF.CIRCUIT_LIMIT_W || !money(price) || price === 0) return [];
      const sku = (mat ? tapeOrSku : cableSku) || (line.id + "-" + size);
      if (skus.has(sku)) return [];
      skus.add(sku);
      return [{
        sku: sku, article: (mat ? tapeOrSku : cableSku) || null, area: mat ? size : null, length: mat ? null : size,
        power: power, price: price, install: optionalMoney(install), tape: mat ? 0 : optionalMoney(tapeOrSku),
        name: line.title + " · " + size.toLocaleString("ru-RU") + (mat ? " м²" : " м")
      }];
    });
    if (!products.length) return [];
    brands.set(line.brand, line.brandName);
    const { rows, ...spec } = line;
    return [Object.assign(spec, { products: products, ratedVoltage: [220, 230].includes(line.ratedVoltage) ? line.ratedVoltage : null })];
  });
  WF.BRANDS = Array.from(brands, function ([id, name]) { return { id: id, name: name }; });
  WF.MAIN_COVERAGE = 0.75;

  WF.COVERINGS = {
    tile: {
      id: "tile", name: "Керамическая плитка", short: "Плитка", under: "плитку",
      softMaxQ: 200, hardMaxQ: 220, surface: 29, surfaceWet: 31
    },
    porcelain: {
      id: "porcelain", name: "Керамогранит", short: "Керамогранит", under: "керамогранит",
      softMaxQ: 200, hardMaxQ: 220, surface: 29, surfaceWet: 31
    },
    other: { id: "other", name: "Другое покрытие", short: "Другое покрытие" }
  };

  WF.ROOMS = {
    bath: { name: "Ванная", air: 25, n: 0.8, win: 0.04, wet: true },
    kitchen: { name: "Кухня", air: 20, n: 0.6, win: 0.15, wet: false },
    living: { name: "Гостиная", air: 21, n: 0.5, win: 0.18, wet: false },
    bedroom: { name: "Спальня", air: 20, n: 0.4, win: 0.15, wet: false },
    nursery: { name: "Детская", air: 22, n: 0.5, win: 0.16, wet: false },
    hall: { name: "Прихожая", air: 18, n: 0.4, win: 0.02, wet: false },
    balcony: { name: "Лоджия или балкон", air: 18, n: 0.4, win: 0.35, wet: false },
    other: { name: "Другое помещение", air: 20, n: 0.5, win: 0.15, wet: false }
  };

  WF.CITIES = [
    { id: "moscow", name: "Москва", outdoor: -26, hdd: 4600 },
    { id: "spb", name: "Санкт-Петербург", outdoor: -24, hdd: 4400 },
    { id: "kazan", name: "Казань", outdoor: -31, hdd: 5200 },
    { id: "ekb", name: "Екатеринбург", outdoor: -32, hdd: 5400 },
    { id: "nsk", name: "Новосибирск", outdoor: -37, hdd: 6200 },
    { id: "krd", name: "Краснодар", outdoor: -19, hdd: 2500 },
    { id: "sochi", name: "Сочи", outdoor: -3, hdd: 1100 },
    { id: "minsk", name: "Минск", outdoor: -25, hdd: 3900 },
    { id: "kld", name: "Калининград", outdoor: -19, hdd: 3400 },
    { id: "vvo", name: "Владивосток", outdoor: -24, hdd: 4100 },
    { id: "yakutsk", name: "Якутск", outdoor: -52, hdd: 10200 },
    { id: "custom", name: "Свой город", outdoor: -25, hdd: null }
  ];

  WF.U = {
    unknown: { wall: 0.6, window: 1.7, ceiling: 0.4, floor: 0.45, name: "не указано, взято среднее" },
    poor: { wall: 1.1, window: 2.7, ceiling: 0.9, floor: 0.9, name: "слабое утепление" },
    average: { wall: 0.55, window: 1.6, ceiling: 0.35, floor: 0.45, name: "обычный дом" },
    good: { wall: 0.32, window: 1.2, ceiling: 0.22, floor: 0.28, name: "хорошее утепление" },
    excellent: { wall: 0.18, window: 0.85, ceiling: 0.15, floor: 0.18, name: "современный тёплый контур" }
  };

  WF.COMFORT_Q = { bath: 160, kitchen: 140, living: 120, bedroom: 110, nursery: 110, hall: 130, balcony: 180, other: 130 };
  WF.MAIN_Q = { bath: 190, kitchen: 180, living: 170, bedroom: 160, nursery: 160, hall: 160, balcony: 210, other: 170 };

  WF.PRESETS = {
    bath: {
      name: "Ванна 1,7×0,7",
      w: 1.7,
      h: 0.7
    }
  };

  WF.FURNITURE = [
    { name: "Ванна", w: 1.7, h: 0.7 },
    { name: "Душевой поддон", w: 0.9, h: 0.9 },
    { name: "Шкаф", w: 1.2, h: 0.6 },
    { name: "Кухонный гарнитур", w: 2.4, h: 0.6 },
    { name: "Диван без ножек", w: 2.0, h: 0.9 },
    { name: "Тумба", w: 0.8, h: 0.45 },
    { name: "Стиральная машина", w: 0.6, h: 0.6 },
    { name: "Инсталляция", w: 0.45, h: 0.7 },
    { name: "Батарея", kind: "radiator", w: 1, h: 0.2, gapCm: 20 },
    { name: "Круглый вырез", kind: "circle", w: 0.8, h: 0.8, gapCm: 10 },
    { name: "Полукруглый вырез", kind: "semicircle", w: 0.8, h: 0.4, gapCm: 10 }
  ];

  WF.EXAMPLES = {
    bath: {
      roomType: "bath", cityId: "minsk", length: 2.5, width: 2.2, height: 2.7,
      above: "heated", below: "heated", insulation: "unknown", underlay: "unknown",
      windows: "", goal: "comfort", covering: "tile", system: "auto", brand: "either",
      screed: "no", areaMode: "obstacles", percent: 80, voltage: 220, tariff: "",
      statWall: "bottom", indoor: "",
      obstacles: [{ name: "Ванна", x: 0.15, y: 0.15, w: 1.7, h: 0.7 }]
    },
    living: {
      roomType: "living", cityId: "minsk", length: 5.2, width: 3.8, height: 2.7,
      above: "heated", below: "heated", insulation: "average", underlay: "foil",
      windows: "", goal: "comfort", covering: "tile", tileMm: 8, system: "auto", brand: "either",
      screed: "no", areaMode: "obstacles", percent: 75, voltage: 220, tariff: "",
      statWall: "bottom", indoor: "",
      obstacles: [
        { name: "Шкаф", x: 0.1, y: 2.9, w: 1.6, h: 0.6 }
      ]
    },
    kitchen: {
      roomType: "kitchen", cityId: "minsk", length: 4.2, width: 3.1, height: 2.7,
      above: "heated", below: "ground", insulation: "average", underlay: "xps50",
      windows: "2.4", goal: "main", covering: "porcelain", system: "auto", brand: "either",
      screed: "yes", areaMode: "obstacles", percent: 70, voltage: 220, tariff: "",
      statWall: "left", indoor: "",
      obstacles: [{ name: "Кухонный гарнитур", x: 0.1, y: 0.1, w: 2.6, h: 0.6 }]
    }
  };

})(typeof window !== "undefined" ? window : globalThis);
