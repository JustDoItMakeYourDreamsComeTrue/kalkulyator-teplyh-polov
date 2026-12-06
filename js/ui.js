(function () {
  const KEY = "wf-calc-v2";
  const TYPE = { mat: "Мат", cable: "Кабель" };
  const currency = new Intl.NumberFormat("ru-BY", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  let toastTimer = 0;
  let syncPlanSize;
  let forceLine = null;
  let timer = 0;
  let shape = null;
  let items = [];
  let selection = null;
  let silent = false;
  let points = { thermostat: null, start: null, sensor: null };
  let mode = null;
  let latest = null;
  let frame = 0;
  const el = function (id) { return document.getElementById(id); };
  const mapPoint = function (p, dx, dy) { return { x: p.x + dx, y: p.y + dy }; };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function ru(n, d) { return WF.ru(n, d); }

  function optionList(select, items, value, label) {
    select.innerHTML = items.map(function (item) {
      return '<option value="' + esc(value(item)) + '">' + esc(label(item)) + "</option>";
    }).join("");
  }

  function radio(name) {
    const el = document.querySelector('input[name="' + name + '"]:checked');
    return el ? el.value : "";
  }

  function setRadio(name, value) {
    const input = Array.from(document.getElementsByName(name)).find(function (node) { return node.value === value; });
    if (input) input.checked = true;
  }

  function currentShape() {
    if (shape && shape.length >= 3) return shape.map(function (p) { return { x: Number(p.x), y: Number(p.y) }; });
    const L = Number(document.getElementById("length").value) || 0;
    const W = Number(document.getElementById("width").value) || 0;
    return WF.rectShape(L, W);
  }

  function readForm() {
    return {
      roomType: document.getElementById("roomType").value,
      cityId: document.getElementById("cityId").value,
      outdoor: document.getElementById("outdoor").value,
      length: document.getElementById("length").value,
      width: document.getElementById("width").value,
      height: document.getElementById("height").value,
      goal: radio("goal"),
      areaMode: radio("areaMode"),
      percent: document.getElementById("percent").value,
      obstacles: items.map(function (o) { return Object.assign({}, o); }),
      wallGapCm: el("wallGapCm").value,
      thermostat: points.thermostat,
      sensor: points.sensor,
      start: points.start,
      shape: currentShape(),
      covering: radio("covering"),
      tileMm: el("tileMm").value,
      includeInstall: el("includeInstall").checked,
      system: radio("system"),
      allowMultipleCable: el("allowMultipleCable").checked,
      allowMultipleMat: el("allowMultipleMat").checked,
      brand: el("brand").value,
      above: document.getElementById("above").value,
      below: document.getElementById("below").value,
      exposure: document.getElementById("exposure").value,
      insulation: document.getElementById("insulation").value,
      underlay: document.getElementById("underlay").value,
      windows: document.getElementById("windows").value,
      screed: document.getElementById("screed").value,
      voltage: document.getElementById("voltage").value,
      tariff: document.getElementById("tariff").value,
      statWall: document.getElementById("statWall").value,
      indoor: document.getElementById("indoor").value,
      forceLine: forceLine
    };
  }

  function renderChips() {
    const box = document.getElementById("obsChips");
    if (!box) return;
    if (!items.length) {
      box.innerHTML = '<p class="hint">На плане пусто. Кнопки над планом или правая кнопка мыши ставят ванну, шкаф и гарнитур.</p>';
      return;
    }
    box.innerHTML = items.map(function (o, i) {
      const on = selection && selection.kind === "obs" && selection.index === i;
      return '<button type="button" class="chip' + (on ? " on" : "") + '" data-chip="' + i + '">' + esc(o.name) + " " + ru(o.w, 2) + "×" + ru(o.h, 2) + "</button>";
    }).join("");
  }

  function syncInspector() {
    const box = document.getElementById("inspector");
    if (!box) return;
    const obs = selection && selection.kind === "obs" ? items[selection.index] : null;
    if (!obs) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    document.getElementById("inspName").textContent = obs.name;
    const w = document.getElementById("inspW");
    const h = document.getElementById("inspH");
    if (document.activeElement !== w) w.value = obs.w;
    if (document.activeElement !== h) h.value = obs.h;
    if (document.activeElement !== el("inspAngle")) el("inspAngle").value = obs.angle || 0;
    if (document.activeElement !== el("inspGap")) el("inspGap").value = obs.gapCm ?? (obs.kind === "radiator" ? 20 : 10);
  }

  function round2(v) {
    return Math.round(v * 100) / 100;
  }

  function normalizeOrigin() {
    if (!shape || shape.length < 3) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    shape.forEach(function (p) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    });
    shape = shape.map(function (p) { return mapPoint(p, -minX, -minY); });
    items = items.map(function (o) { return Object.assign({}, o, mapPoint(o, -minX, -minY)); });
    Object.keys(points).forEach(function (key) {
      if (points[key]) points[key] = mapPoint(points[key], -minX, -minY);
    });
    silent = true;
    document.getElementById("length").value = Math.max(0.8, round2(maxX - minX)).toFixed(2);
    document.getElementById("width").value = Math.max(0.8, round2(maxY - minY)).toFixed(2);
    silent = false;
  }

  function applySizeFromInputs() {
    const L = Number(document.getElementById("length").value);
    const W = Number(document.getElementById("width").value);
    if (!(L >= 0.8 && L <= 40) || !(W >= 0.8 && W <= 40)) return;
    const prev = currentShape();
    let maxX = 0;
    let maxY = 0;
    prev.forEach(function (p) {
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    });
    shape = WF.isRectangle(prev, maxX, maxY) ? WF.rectShape(L, W) : WF.scaleShape(prev, L, W);
    if (maxX > 0 && maxY > 0) Object.keys(points).forEach(function (key) {
      const p = points[key];
      if (p) points[key] = { x: p.x * L / maxX, y: p.y * W / maxY };
    });
  }

  function writeForm(data) {
    document.getElementById("roomType").value = data.roomType || "living";
    document.getElementById("cityId").value = data.cityId || "minsk";
    document.getElementById("outdoor").value = data.outdoor ?? "";
    document.getElementById("length").value = data.length;
    document.getElementById("width").value = data.width;
    document.getElementById("height").value = data.height || 2.7;
    setRadio("goal", data.goal || "comfort");
    setRadio("areaMode", data.areaMode || "obstacles");
    document.getElementById("percent").value = data.percent || 80;
    document.getElementById("percentRange").value = data.percent || 80;
    setRadio("covering", data.covering ? (Object.hasOwn(WF.COVERINGS, data.covering) ? data.covering : "other") : "tile");
    setRadio("system", ["mat", "cable"].includes(data.system) ? data.system : "auto");
    el("tileMm").value = data.tileMm ?? 8;
    el("includeInstall").checked = data.includeInstall !== false;
    el("allowMultipleCable").checked = data.allowMultipleCable === true;
    el("allowMultipleMat").checked = data.allowMultipleMat === true;
    el("brand").value = WF.BRANDS.some(function (brand) { return brand.id === data.brand; }) ? data.brand : "either";
    document.getElementById("above").value = data.above || "heated";
    document.getElementById("below").value = data.below || "heated";
    document.getElementById("exposure").value = data.exposure || "one";
    document.getElementById("insulation").value = data.insulation || "unknown";
    document.getElementById("underlay").value = data.underlay || "unknown";
    document.getElementById("windows").value = data.windows ?? "";
    document.getElementById("screed").value = data.screed || "unknown";
    document.getElementById("voltage").value = String(data.voltage || 220);
    document.getElementById("tariff").value = data.tariff ?? "";
    document.getElementById("statWall").value = data.statWall || "bottom";
    document.getElementById("indoor").value = data.indoor || "";
    el("wallGapCm").value = data.wallGapCm ?? 10;
    Object.keys(points).forEach(function (key) { points[key] = data[key] || null; });
    items = (Array.isArray(data.obstacles) ? data.obstacles : []).filter(function (o) { return o && typeof o === "object"; }).map(function (o) {
      return Object.assign({}, o, { name: o.name || "Предмет", x: Number(o.x) || 0, y: Number(o.y) || 0,
        w: Number(o.w) || 0.6, h: Number(o.h) || 0.6, angle: Number(o.angle) || 0 });
    });
    shape = Array.isArray(data.shape) && data.shape.every(function (p) { return p && Number.isFinite(p.x) && Number.isFinite(p.y); }) ? data.shape : null;
    selection = null;
    document.getElementById("form").dataset.area = data.areaMode || "obstacles";
    syncCityPlaceholder();
    renderChips();
  }

  function syncCityPlaceholder() {
    const city = WF.CITIES.filter(function (c) { return c.id === document.getElementById("cityId").value; })[0];
    document.getElementById("outdoor").placeholder = city ? String(city.outdoor) : "из города";
  }

  function money(value) {
    return currency.format(value) + " BYN";
  }

  function notify(message) {
    window.clearTimeout(toastTimer);
    const toast = el("toast");
    toast.textContent = message;
    toast.hidden = false;
    toastTimer = window.setTimeout(function () { toast.hidden = true; }, 3500);
  }

  function warningsHtml(list) {
    if (!list || !list.length) return "";
    return '<div class="warn-list">' + list.map(function (warning) {
      return '<p class="' + esc(warning.level) + '">' + esc(warning.text) + "</p>";
    }).join("") + "</div>";
  }

  function table(headings, rows, caption) {
    return '<div class="table-scroll"><table><caption class="screen-reader">' + esc(caption) + "</caption><thead><tr>" +
      headings.map(function (label) { return '<th scope="col">' + esc(label) + "</th>"; }).join("") +
      "</tr></thead><tbody>" + rows + "</tbody></table></div>";
  }

  function piecesTable(best) {
    const q = best.quote;
    const headings = ["Позиция", "Кол.", "Цена за шт.", "Лента"];
    if (q.includeInstall) headings.push("Монтаж");
    const rows = best.pieces.map(function (p) {
      const name = '<strong>' + esc(p.name) + "</strong>";
      const meta = [p.article, ru(p.power) + " Вт"].filter(Boolean).map(esc).join(" · ");
      const tape = p.tape === null ? "Уточнить" : p.tape ? money(p.tape * p.qty) : (best.tapeIncluded ? "В комплекте" : "—");
      return "<tr><td>" + name + '<small>' + meta + "</small></td><td>" + p.qty +
        "</td><td>" + money(p.price) + "</td><td>" + tape + "</td>" +
        (q.includeInstall ? "<td>" + (p.install === null ? "Уточнить" : money(p.install * p.qty)) + "</td>" : "") + "</tr>";
    }).join("");
    return table(headings, rows, "Позиции и цены в смете");
  }

  function quoteLines(q) {
    const lines = [
      ["Нагреватели", money(q.product)],
      ["Монтажная лента", q.tapeMissing ? (q.tape ? money(q.tape) + " + уточнить" : "Уточнить") : (q.tape ? money(q.tape) : "Без доплаты")]
    ];
    if (q.includeInstall) lines.push(["Монтаж", q.installMissing ? (q.install ? money(q.install) + " + уточнить" : "Уточнить") : money(q.install)]);
    return lines;
  }

  function details(title, html) {
    return '<details class="report-details"><summary>' + title + '</summary><div>' + html + '</div></details>';
  }

  function reportHtml(result) {
    if (!result.ok || !result.best) {
      return '<div class="empty-report"><p class="eyebrow">Смета</p><h2>' +
        (result.ok ? "Комплект не подобран" : "Проверьте параметры комнаты") + "</h2>" +
        warningsHtml(result.ok ? result.warnings : result.errors.map(function (text) { return { level: "bad", text: text }; })) +
        '<a class="ghost" href="#roomSettings">К настройкам</a></div>';
    }
    const b = result.best;
    const q = b.quote;
    const v = result.verdict;
    const step = b.stepCm || b.fixedStep;
    const stepText = step ? ru(step, Number.isInteger(step) ? 0 : 1) + " см" : "На сетке";
    const options = result.alternatives.map(function (alt) {
      return '<article class="alt"><p class="kicker">' + TYPE[alt.type] + ' · ' + esc(alt.brandName) +
        '</p><h3>' + esc(alt.title) + '</h3><strong class="alt-price">' + money(alt.quote.total) +
        (alt.quote.complete ? "" : ' <small>известная сумма</small>') + '</strong><p class="hint">' +
        ru(alt.covered, 2) + " м² · " + ru(alt.power) + ' Вт · ' + ru(alt.roomShare * 100) +
        '% пола</p><button type="button" class="ghost" data-line="' + esc(alt.lineId) + '">Смотреть смету</button></article>';
    }).join("");
    const cost = '<div class="quote-card"><dl>' + quoteLines(q).map(function ([label, value]) {
      return "<div><dt>" + label + "</dt><dd>" + value + "</dd></div>";
    }).join("") + '</dl><div class="quote-total"><span>' + (q.complete ? "Итого по прайсу" : "Известная сумма") + '</span><b>' +
      money(q.total) + '</b></div><p class="hint">' +
      (q.complete ? "" : "Цены с пометкой «Уточнить» не входят в сумму. ") +
      "Регулятор, доставка и работы вне прайса оцениваются отдельно.</p></div>";
    const energy = b.energy;
    const energyKwh = result.input.goal === "main" ? energy.electricKwh : energy.comfortKwh;
    const energyCost = result.input.goal === "main" ? energy.costMain : energy.costComfort;
    const note = '<p class="hint">' + esc(b.direction) + '</p>';
    const tech = '<p>' + esc(b.electric) + '. ' + esc(b.thermostat) + '</p><p>' + esc(b.why) + '</p>' +
      '<p>' + esc(v.heatLine) + '</p>' +
      (b.geometry.start ? '<p>От регулятора до самого удалённого старта ' + ru(b.geometry.leadDistance, 2) + ' м по прямой на плане.</p>' : '') +
      '<p>Оценка за сезон: ' + ru(energyKwh) + ' кВт·ч' + (energyCost === null ? "" : ' · ' + money(energyCost)) + '.</p>' +
      result.method.map(function (m) { return '<p><strong>' + esc(m.name) + '.</strong> ' + esc(m.text) + '</p>'; }).join("");
    return '<div class="report-head"><div><p class="eyebrow">Смета и подбор</p><h2 tabindex="-1" id="quoteTitle">' +
      esc(b.title) + '</h2><p class="hint">' + TYPE[b.type] + ' · ' + esc(result.covering.name) + ' · ' +
      (b.ratedVoltage ? ru(b.powerAtVoltage) + ' Вт при ' + result.input.voltage + ' В' : ru(b.power) + ' Вт по прайсу') + '</p></div>' +
      '<div class="toolbar"><button type="button" id="copyBtn" class="solid">Скопировать</button>' +
      '<button type="button" id="downloadBtn" class="ghost">Скачать</button><button type="button" id="printBtn" class="ghost">Печать</button></div></div>' +
      (result.input.forceLine ? '<button class="text-btn" type="button" id="clearForce">← Вернуть рекомендацию</button>' : "") +
      '<div class="estimate-grid"><div><div class="metrics">' +
      metric("Площадь обогрева S′", ru(b.covered, 2) + " м²", ru(b.roomShare * 100) + "% площади комнаты") +
      metric("Доступно под укладку", ru(result.area, 2) + " м²", "из " + ru(result.roomArea, 2) + " м² пола") +
      metric("Шаг укладки", stepText, (b.type === "mat" ? "Рулонов: " : "Секций: ") + b.pieceCount) + '</div>' +
      '<article class="verdict ' + esc(v.level) + '"><h3>' + esc(v.title) + '</h3><p>' + esc(v.lead) + '</p></article></div>' +
      cost + '</div>' + warningsHtml(result.warnings) + piecesTable(b) +
      (options ? '<h3 class="alternatives-title">Другие варианты</h3><div class="alts">' + options + '</div>' : "") +
      '<details class="report-details" id="printPlan"><summary>Схема укладки</summary><div id="reportPlan">' + WF.draw(result) + note + '</div></details>' +
      details("Монтаж и слои пола", '<ol class="steps">' + b.steps.map(function (value) { return "<li>" + esc(value) + "</li>"; }).join("") +
        '</ol><h3>Слои снизу вверх</h3><ol class="layers">' + b.layers.map(function (layer) {
          return "<li><strong>" + esc(layer.t) + ".</strong> " + esc(layer.d) + "</li>";
        }).join("") + "</ol>") +
      details("Теплопотери и допущения", tech);
  }

  function metric(label, value, note) {
    return '<div class="metric"><span>' + label + '</span><b>' + value + '</b><small>' + note + '</small></div>';
  }

  function plainText(result) {
    const b = result.best;
    const q = b.quote;
    return [
      "Смета тёплого пола · " + b.title,
      "Площадь обогрева S′: " + ru(b.covered, 2) + " м² (" + ru(b.roomShare * 100) + "% площади комнаты).",
      "Доступно под укладку: " + ru(result.area, 2) + " м² из " + ru(result.roomArea, 2) + " м² пола.",
      "", ...b.pieces.map(function (p) { return p.name + (p.article ? " (" + p.article + ")" : "") + " · " + p.qty + " × " + money(p.price); }),
      "", ...quoteLines(q).map(function ([label, value]) { return label + ": " + value; }),
      (q.complete ? "Итого по прайсу: " : "Известная сумма: ") + money(q.total),
      "Регулятор, доставка и работы вне прайса оцениваются отдельно.",
      "", result.verdict.title + ". " + result.verdict.lead, b.direction, b.electric + ".",
      ...result.warnings.map(function (warning) { return warning.text; })
    ].join("\n");
  }

  function renderCatalog() {
    const query = el("catalogSearch").value.trim().toLocaleLowerCase("ru-RU").replaceAll(",", ".");
    const brand = el("catalogBrand").value;
    const products = WF.LINES.filter(function (line) { return brand === "either" || brand === line.brand; }).flatMap(function (line) {
      return line.products.filter(function (product) {
        return [product.name, product.article, product.power].join(" ").toLocaleLowerCase("ru-RU").replaceAll(",", ".").includes(query);
      }).map(function (product) { return { product: product, tapeIncluded: line.tapeIncluded }; });
    });
    const rows = products.map(function ({ product: p, tapeIncluded }) {
      return "<tr><td><strong>" + esc(p.name) + "</strong>" + (p.article ? "<small>" + esc(p.article) + "</small>" : "") +
        "</td><td>" + ru(p.power) + " Вт</td><td>" + money(p.price) + "</td><td>" +
        (p.tape === null ? "Уточнить" : p.tape ? money(p.tape) : tapeIncluded ? "В комплекте" : "—") + "</td></tr>";
    }).join("");
    el("catalogCount").textContent = "Найдено позиций: " + products.length;
    el("catalogRows").innerHTML = products.length ? table(["Нагреватель", "Мощность", "Цена", "Лента"], rows, "Доступные нагреватели") :
      '<p class="hint empty-list">Попробуйте другой запрос или выберите все марки.</p>';
  }

  function syncChoices() {
    const main = radio("goal") === "main";
    const covering = radio("covering");
    const mat = document.querySelector('input[name="system"][value="mat"]');
    if (main && mat.checked) setRadio("system", "cable");
    mat.disabled = main;
    el("systemHint").hidden = !main;
    el("multipleField").hidden = radio("system") === "mat";
    el("multipleMatField").hidden = main || radio("system") === "cable";
    el("tileField").hidden = covering !== "tile";
    const thick = covering === "porcelain" || Number(el("tileMm").value || 8) > 9;
    el("coverHint").textContent = covering === "other" ? "В прайсе есть нагреватели для плитки и керамогранита." :
      thick ? "Маты для этого покрытия: 200 Вт/м²." : "Маты для плитки до 9 мм включительно: 150–160 Вт/м².";
  }

  function paintPlan(result) {
    const canvas = el("livePlan");
    canvas.innerHTML = WF.draw(result, { interactive: true, selection: selection });
    syncPlanSize(canvas.querySelector("svg"));
    syncInspector();
    renderChips();
  }

  function previewPlan() {
    if (frame) return;
    frame = requestAnimationFrame(function () {
      frame = 0;
      paintPlan({ input: WF.normalize(readForm()) });
    });
  }

  function render() {
    cancelAnimationFrame(frame);
    frame = 0;
    window.clearTimeout(timer);
    syncChoices();
    const input = readForm();
    document.getElementById("form").dataset.area = input.areaMode || "obstacles";
    const result = WF.calculate(input);
    latest = result;
    forceLine = result.input.forceLine || null;
    paintPlan(result);
    el("heatingAreaTag").textContent = result.best ? "Обогрев S′ " + ru(result.best.covered, 2) + " м²" : "Обогрев S′ —";
    el("areaTag").textContent = Number.isFinite(result.area) ? "Доступно " + ru(result.area, 2) + " м²" : "Доступно —";
    const line = document.getElementById("liveLine");
    const dock = document.getElementById("dock");
    if (!result.ok) {
      line.textContent = result.errors[0];
      dock.hidden = true;
    } else if (!result.best) {
      line.textContent = "Нет подходящей секции";
      dock.hidden = true;
    } else {
      line.textContent = result.best.title + " · " + WF.ru(result.best.power, 0) + " Вт";
      dock.hidden = false;
      dock.textContent = money(result.best.quote.total) + (result.best.quote.complete ? "" : " + уточнения") + " · к смете ↓";
    }
    document.getElementById("report").innerHTML = reportHtml(result);
    const printBtn = document.getElementById("printBtn");
    const downloadBtn = document.getElementById("downloadBtn");
    if (el("copyBtn")) el("copyBtn").addEventListener("click", async function () {
      try {
        await navigator.clipboard.writeText(plainText(result));
        notify("Смета скопирована");
      } catch {
        notify("Копирование недоступно. Смету можно скачать.");
      }
    });
    const clearForce = document.getElementById("clearForce");
    if (printBtn) printBtn.addEventListener("click", function () { window.print(); });
    if (downloadBtn) downloadBtn.addEventListener("click", function () {
      const blob = new Blob([plainText(result)], { type: "text/plain;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "teplyj-pol.txt";
      a.click();
      window.setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    });
    if (clearForce) clearForce.addEventListener("click", function () {
      forceLine = null;
      render();
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-line]"), function (btn) {
      btn.addEventListener("click", function () {
        forceLine = btn.getAttribute("data-line");
        render();
        el("quoteTitle")?.focus();
      });
    });
    try { localStorage.setItem(KEY, JSON.stringify(readForm())); } catch (e) { /* частный режим */ }
  }

  function schedule(clearForce) {
    if (clearForce) forceLine = null;
    window.clearTimeout(timer);
    timer = window.setTimeout(render, 40);
  }

  function useObstacles() {
    setRadio("areaMode", "obstacles");
    document.getElementById("form").dataset.area = "obstacles";
  }

  function addFurniture(item) {
    useObstacles();
    const L = Number(document.getElementById("length").value) || 1;
    const W = Number(document.getElementById("width").value) || 1;
    const w = Math.min(item.w, Math.max(0.15, L - 0.2));
    const h = Math.min(item.h, Math.max(0.15, W - 0.2));
    let x = item.x;
    let y = item.y;
    if (x + w > L) x = Math.max(0.05, L - w - 0.05);
    if (y + h > W) y = Math.max(0.05, W - h - 0.05);
    items.push(Object.assign({}, item, { x: round2(x), y: round2(y), w: w, h: h }));
    selection = { kind: "obs", index: items.length - 1 };
    forceLine = null;
    render();
  }

  function removeItem(index) {
    items.splice(index, 1);
    selection = null;
    forceLine = null;
    render();
  }

  function onInspector() {
    if (!selection || selection.kind !== "obs" || !items[selection.index]) return;
    const obs = items[selection.index];
    const fields = { inspW: "w", inspH: "h", inspAngle: "angle", inspGap: "gapCm" };
    Object.entries(fields).forEach(function ([id, key]) {
      const input = el(id);
      if (input.value === "" || !input.validity.valid) return;
      const value = Number(input.value);
      if (key === "w") obs.x += (obs.w - value) / 2;
      if (key === "h") obs.y += (obs.h - value) / 2;
      obs[key] = value;
    });
    schedule(true);
  }

  function setMode(next) {
    mode = next;
    const prompts = { vertex: "Выберите место на стене.", removeVertex: "Выберите точку, которую нужно убрать.", notch: "Выберите угол для выреза.",
      arcIn: "Выберите стену для полукруглого выреза.", arcOut: "Выберите стену для полукруглого выступа.",
      thermostat: "Выберите место на границе комнаты.", start: "Выберите желаемый старт нагревателя.", sensor: "Выберите место датчика в зоне нагрева." };
    el("planTools").querySelectorAll("[data-mode]").forEach(function (button) {
      button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
    });
    el("planAction").hidden = !mode;
    el("planAction").textContent = prompts[mode] || "";
  }

  function setShape(next) {
    if (!WF.validShape(next)) {
      el("planAction").hidden = false;
      el("planAction").textContent = "Контур пересекается или выходит за допустимые размеры. Выберите другой участок стены.";
      return;
    }
    shape = next;
    normalizeOrigin();
    forceLine = null;
    render();
  }

  const planApi = {
    get: function () {
      return { shape: currentShape(), items: items, selection: selection };
    },
    select: function (sel) {
      selection = sel;
      if (latest) paintPlan(latest);
    },
    previewShape: function (pts) { shape = pts; previewPlan(); },
    previewItems: function (list) { items = list; previewPlan(); },
    previewPoint: function (key, p) {
      points[key] = key === "thermostat" ? WF.nearestEdge(p, currentShape()).point : p;
      previewPlan();
    },
    commit: function () {
      normalizeOrigin();
      forceLine = null;
      render();
    },
    place: function (p, target) {
      if (!mode) return false;
      const action = mode;
      setMode(null);
      if (["vertex", "arcIn", "arcOut"].includes(action)) {
        const edge = WF.nearestEdge(p, currentShape());
        if (action === "vertex") planApi.insertVertex(edge.index, p);
        else planApi.arc(edge.index, action === "arcIn");
      } else if (action === "removeVertex" || action === "notch") {
        const vertex = target.closest("[data-vertex]");
        if (vertex) planApi[action](Number(vertex.dataset.vertex));
        else setMode(action);
      } else {
        planApi.previewPoint(action, p);
        planApi.commit();
      }
      return true;
    },
    addItem: function (item) { addFurniture(item); },
    removeItem: removeItem,
    removeVertex: function (index) {
      const pts = currentShape();
      if (pts.length <= 3) return;
      pts.splice(index, 1);
      selection = null;
      setShape(pts);
    },
    insertVertex: function (edge, point) {
      const pts = currentShape();
      if (!point || pts.length >= 128) return;
      const a = pts[edge];
      const b = pts[(edge + 1) % pts.length];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len2 = dx * dx + dy * dy || 1;
      let t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / len2;
      t = Math.min(0.85, Math.max(0.15, t));
      pts.splice(edge + 1, 0, { x: round2(a.x + dx * t), y: round2(a.y + dy * t) });
      selection = { kind: "vertex", index: edge + 1 };
      setShape(pts);
    },
    arc: function (index, inward) {
      const pts = currentShape();
      const a = pts[index];
      const b = pts[(index + 1) % pts.length];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const length = Math.hypot(dx, dy);
      if (length < 0.24 || pts.length > 109) return;
      const radius = length * 0.25;
      const sweep = (inward ? -1 : 1) * Math.sign(WF.polygonArea(pts)) * Math.PI;
      const arc = WF.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, radius, radius, Math.atan2(-dy, -dx), sweep, 19);
      pts.splice(index + 1, 0, ...arc);
      selection = null;
      setShape(pts);
    },
    notch: function (index) {
      const pts = currentShape();
      const n = pts.length;
      if (n < 3 || n > 126) return;
      const c = pts[index];
      const p = pts[(index - 1 + n) % n];
      const nx = pts[(index + 1) % n];
      const a = { x: round2(c.x + (p.x - c.x) * 0.42), y: round2(c.y + (p.y - c.y) * 0.42) };
      const b = { x: round2(c.x + (nx.x - c.x) * 0.42), y: round2(c.y + (nx.y - c.y) * 0.42) };
      const inner = { x: round2(a.x + (b.x - c.x)), y: round2(a.y + (b.y - c.y)) };
      const next = pts.slice(0, index).concat([a, inner, b], pts.slice(index + 1));
      selection = null;
      setShape(next);
    }
  };

  function boot() {
    syncPlanSize = WF.bindPlanZoom();
    let restorePlan = null;
    window.addEventListener("beforeprint", function () {
      const plan = el("printPlan");
      if (!plan) return;
      restorePlan = plan.open ? null : plan;
      plan.open = true;
    });
    window.addEventListener("afterprint", function () {
      if (restorePlan) restorePlan.open = false;
      restorePlan = null;
    });
    optionList(document.getElementById("roomType"), Object.keys(WF.ROOMS), function (id) { return id; }, function (id) { return WF.ROOMS[id].name; });
    optionList(document.getElementById("cityId"), WF.CITIES, function (c) { return c.id; }, function (c) { return c.name + " (" + c.outdoor + " °C)"; });
    document.getElementById("coverings").innerHTML = Object.keys(WF.COVERINGS).map(function (id) {
      const c = WF.COVERINGS[id];
      return '<label class="pick"><input type="radio" name="covering" value="' + id + '"><span>' + esc(c.short) + "</span></label>";
    }).join("");
    const brands = [{ id: "either", name: "Все марки" }].concat(WF.BRANDS);
    optionList(el("brand"), brands, function (b) { return b.id; }, function (b) { return b.id === "either" ? "Без предпочтений" : b.name; });
    optionList(el("catalogBrand"), brands, function (b) { return b.id; }, function (b) { return b.name; });
    optionList(el("furnitureKind"), WF.FURNITURE, function (o) { return WF.FURNITURE.indexOf(o); }, function (o) { return o.name; });
    el("openCatalog").addEventListener("click", function () {
      renderCatalog();
      el("catalog").showModal();
    });
    el("catalogSearch").addEventListener("input", renderCatalog);
    el("catalogBrand").addEventListener("change", renderCatalog);
    document.getElementById("examples").innerHTML =
      '<button type="button" data-example="bath">Ванная, плитка</button>' +
      '<button type="button" data-example="living">Гостиная, плитка</button>' +
      '<button type="button" data-example="kitchen">Кухня, отопление</button>';

    let stored = null;
    try { stored = JSON.parse(localStorage.getItem(KEY) || localStorage.getItem("wf-calc-v1") || "null"); } catch (e) { stored = null; }
    if (stored && stored.length) {
      forceLine = stored.forceLine || null;
      writeForm(stored);
    } else {
      writeForm(WF.EXAMPLES.bath);
    }

    document.getElementById("form").addEventListener("input", function (event) {
      if (silent) return;
      if (event.target && event.target.id === "percent") {
        document.getElementById("percentRange").value = event.target.value;
      }
      if (event.target && (event.target.id === "length" || event.target.id === "width")) applySizeFromInputs();
      schedule(true);
    });
    document.getElementById("form").addEventListener("change", function (event) {
      if (silent) return;
      if (event.target && event.target.name === "areaMode") {
        document.getElementById("form").dataset.area = radio("areaMode");
      }
      if (event.target && event.target.id === "cityId") syncCityPlaceholder();
      schedule(true);
    });
    document.getElementById("percentRange").addEventListener("input", function () {
      document.getElementById("percent").value = this.value;
      schedule(true);
    });
    document.getElementById("obsChips").addEventListener("click", function (event) {
      const btn = event.target.closest("[data-chip]");
      if (!btn) return;
      selection = { kind: "obs", index: Number(btn.getAttribute("data-chip")) };
      if (latest) paintPlan(latest);
    });
    el("addFurniture").addEventListener("click", function () {
      const preset = WF.FURNITURE[Number(el("furnitureKind").value)];
      if (!preset) return;
      addFurniture(Object.assign({}, preset, { x: 0.2 + (items.length % 3) * 0.15, y: 0.2 }));
    });
    el("inspRotate").addEventListener("click", function () {
      const item = selection && selection.kind === "obs" ? items[selection.index] : null;
      if (!item) return;
      item.angle = ((item.angle || 0) + 90) % 360;
      el("inspAngle").value = item.angle;
      forceLine = null;
      render();
    });
    ["inspW", "inspH", "inspAngle", "inspGap"].forEach(function (id) {
      el(id).addEventListener("input", onInspector);
    });
    el("planTools").addEventListener("click", function (ev) {
      const button = ev.target.closest("button");
      if (!button) return;
      if (button.dataset.mode) {
        setMode(mode === button.dataset.mode ? null : button.dataset.mode);
        return;
      }
      setMode(null);
      if (button.hasAttribute("data-reset-points")) {
        points = { thermostat: null, start: null, sensor: null };
        render();
      } else if (button.dataset.shape) {
        const L = Number(el("length").value);
        const W = Number(el("width").value);
        selection = null;
        setShape(button.dataset.shape === "circle" ? WF.ellipse(L / 2, W / 2, L / 2, W / 2, 0, 2 * Math.PI, 48) : WF.rectShape(L, W));
      }
    });
    el("statWall").addEventListener("change", function () { points.thermostat = null; });
    document.addEventListener("keydown", function (ev) { if (ev.key === "Escape") setMode(null); });
    document.getElementById("inspDel").addEventListener("click", function () {
      if (selection && selection.kind === "obs") removeItem(selection.index);
    });
    document.getElementById("examples").addEventListener("click", function (event) {
      const id = event.target.getAttribute("data-example");
      if (!id || !WF.EXAMPLES[id]) return;
      forceLine = null;
      setMode(null);
      writeForm(WF.EXAMPLES[id]);
      render();
      notify("Пример загружен");
    });
    document.getElementById("dock").addEventListener("click", function () {
      document.getElementById("report").scrollIntoView({ behavior: "smooth", block: "start" });
    });
    document.getElementById("form").addEventListener("submit", function (event) { event.preventDefault(); });
    if (WF.bindPlan) WF.bindPlan(planApi);
    render();
  }

  boot();
})();
