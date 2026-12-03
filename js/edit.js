/* Перетаскивание стен, углов и мебели на плане. */
(function (root) {
  const WF = root.WF = root.WF || {};

  function clonePts(pts) {
    return (pts || []).map(function (p) { return { x: p.x, y: p.y }; });
  }

  function cloneItems(list) {
    return (list || []).map(function (o) {
      return Object.assign({}, o);
    });
  }

  function snap(v, fine) {
    const g = fine ? 0.01 : 0.05;
    return Math.round(v / g) * g;
  }

  function bindPlan(api) {
    const host = document.getElementById("livePlan");
    const menu = document.getElementById("menu");
    if (!host || !api) return;
    let drag = null;

    function svgEl() {
      return host.querySelector("svg");
    }

    function meterTransform() {
      const svg = svgEl();
      const ctm = svg && svg.getScreenCTM();
      if (!ctm) return null;
      const inverse = ctm.inverse();
      const { padX, padY, scale, roomh } = svg.dataset;
      return function (ev) {
        const p = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(inverse);
        return { x: p.x / Number(scale) - Number(padX), y: Number(roomh) - (p.y / Number(scale) - Number(padY)) };
      };
    }

    function hideMenu() {
      if (menu) menu.hidden = true;
    }

    function showMenu(ev, rows) {
      if (!menu) return;
      menu.innerHTML = rows.map(function (row, i) {
        return '<button type="button" data-act="' + i + '">' + row.label + "</button>";
      }).join("");
      menu.hidden = false;
      const x = Math.min(ev.clientX, window.innerWidth - 240);
      const y = Math.max(8, Math.min(ev.clientY, window.innerHeight - menu.offsetHeight - 8));
      menu.style.left = x + "px";
      menu.style.top = y + "px";
      menu.onclick = function (event) {
        const btn = event.target.closest("[data-act]");
        if (!btn) return;
        const row = rows[Number(btn.getAttribute("data-act"))];
        hideMenu();
        if (row && row.run) row.run();
      };
    }

    host.addEventListener("pointerdown", function (ev) {
      if (ev.button !== 0) return;
      if (drag) return;
      const transform = meterTransform();
      if (!transform) return;
      const meter = transform(ev);
      if (api.place(meter, ev.target)) { ev.preventDefault(); return; }
      const state = api.get();
      const vertex = ev.target.closest("[data-vertex]");
      const edge = ev.target.closest("[data-edge]");
      const resize = ev.target.closest("[data-resize]");
      const obs = ev.target.closest("[data-obs]");
      const marker = ev.target.closest("[data-marker]");
      if (marker) {
        drag = { kind: "marker", key: marker.dataset.marker, start: meter, moved: false };
      } else if (vertex) {
        drag = { kind: "vertex", index: Number(vertex.getAttribute("data-vertex")), start: meter, shape: clonePts(state.shape), moved: false };
        api.select({ kind: "vertex", index: drag.index });
      } else if (resize) {
        drag = { kind: "resize", index: Number(resize.getAttribute("data-resize")), corner: resize.getAttribute("data-corner"), start: meter, items: cloneItems(state.items), moved: false };
        api.select({ kind: "obs", index: drag.index });
      } else if (obs) {
        drag = { kind: "obs", index: Number(obs.getAttribute("data-obs")), start: meter, items: cloneItems(state.items), moved: false };
        api.select({ kind: "obs", index: drag.index });
      } else if (edge) {
        drag = { kind: "edge", index: Number(edge.getAttribute("data-edge")), axis: edge.getAttribute("data-axis"), start: meter, shape: clonePts(state.shape), moved: false };
        api.select({ kind: "room" });
      } else if (ev.target.closest("[data-room]")) {
        api.select(null);
        return;
      } else return;
      drag.transform = transform;
      drag.pointerId = ev.pointerId;
      hideMenu();
      ev.preventDefault();
    });

    window.addEventListener("pointermove", function (ev) {
      if (!drag || drag.pointerId !== ev.pointerId) return;
      const meter = drag.transform(ev);
      const fine = ev.shiftKey;
      drag.moved = drag.moved || Math.hypot(meter.x - drag.start.x, meter.y - drag.start.y) > 0.03;
      if (!drag.moved) return;
      if (drag.kind === "marker") {
        api.previewPoint(drag.key, { x: snap(meter.x, true), y: snap(meter.y, true) });
      } else if (drag.kind === "vertex") {
        const next = clonePts(drag.shape);
        next[drag.index] = { x: snap(meter.x, fine), y: snap(meter.y, fine) };
        if (WF.validShape(next)) api.previewShape(next);
      } else if (drag.kind === "edge") {
        const next = clonePts(drag.shape);
        const i = drag.index;
        const j = (i + 1) % next.length;
        const dx = snap(meter.x, fine) - snap(drag.start.x, fine);
        const dy = snap(meter.y, fine) - snap(drag.start.y, fine);
        if (drag.axis === "x") {
          next[i].x = drag.shape[i].x + dx;
          next[j].x = drag.shape[j].x + dx;
        } else if (drag.axis === "y") {
          next[i].y = drag.shape[i].y + dy;
          next[j].y = drag.shape[j].y + dy;
        } else {
          next[i] = { x: drag.shape[i].x + dx, y: drag.shape[i].y + dy };
          next[j] = { x: drag.shape[j].x + dx, y: drag.shape[j].y + dy };
        }
        if (WF.validShape(next)) api.previewShape(next);
      } else if (drag.kind === "obs") {
        const src = drag.items[drag.index];
        if (!src) return;
        const dx = snap(meter.x - drag.start.x, fine);
        const dy = snap(meter.y - drag.start.y, fine);
        const list = cloneItems(drag.items);
        list[drag.index] = Object.assign({}, src, { x: src.x + dx, y: src.y + dy });
        api.previewItems(list);
      } else if (drag.kind === "resize") {
        const src = drag.items[drag.index];
        if (!src) return;
        const cx = src.x + src.w / 2;
        const cy = src.y + src.h / 2;
        const p = WF.rotate(meter, cx, cy, -(src.angle || 0));
        const corner = drag.corner;
        const nw = Math.max(0.15, 2 * snap((p.x - cx) * (corner.includes("e") ? 1 : -1), fine));
        const nh = Math.max(0.15, 2 * snap((p.y - cy) * (corner.includes("n") ? 1 : -1), fine));
        const list = cloneItems(drag.items);
        list[drag.index] = Object.assign({}, src, { x: cx - nw / 2, y: cy - nh / 2, w: nw, h: nh });
        api.previewItems(list);
      }
    });

    function finish(ev) {
      if (!drag || drag.pointerId !== ev.pointerId) return;
      const changed = drag.moved;
      drag = null;
      if (changed) api.commit();
    }

    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);

    host.addEventListener("contextmenu", function (ev) {
      ev.preventDefault();
      const transform = meterTransform();
      const meter = transform && transform(ev);
      const vertex = ev.target.closest("[data-vertex]");
      const edge = ev.target.closest("[data-edge]");
      const obs = ev.target.closest("[data-obs]");
      const rows = [];
      if (vertex) {
        const index = Number(vertex.getAttribute("data-vertex"));
        rows.push({ label: "Вырезать угол", run: function () { api.notch(index); } });
        rows.push({ label: "Убрать угол", run: function () { api.removeVertex(index); } });
      } else if (edge) {
        const index = Number(edge.getAttribute("data-edge"));
        rows.push({ label: "Добавить точку", run: function () { api.insertVertex(index, meter); } });
        rows.push({ label: "Полукруглый вырез", run: function () { api.arc(index, true); } });
        rows.push({ label: "Полукруглый выступ", run: function () { api.arc(index, false); } });
      } else if (obs) {
        const index = Number(obs.getAttribute("data-obs"));
        rows.push({ label: "Удалить предмет", run: function () { api.removeItem(index); } });
      } else if (meter) {
        WF.FURNITURE.forEach(function (item) {
          rows.push({
            label: "Поставить: " + item.name,
            run: function () { api.addItem(Object.assign({}, item, { x: meter.x, y: meter.y })); }
          });
        });
      }
      if (rows.length) showMenu(ev, rows);
    });

    document.addEventListener("keydown", function (ev) {
      if (ev.key !== "Delete" && ev.key !== "Backspace") return;
      const tag = document.activeElement && document.activeElement.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const sel = api.get().selection;
      if (!sel) return;
      if (sel.kind === "obs") api.removeItem(sel.index);
      if (sel.kind === "vertex") api.removeVertex(sel.index);
    });

    document.addEventListener("pointerdown", function (ev) {
      if (menu && !menu.contains(ev.target)) hideMenu();
    });
  }

  WF.bindPlan = bindPlan;
})(typeof window !== "undefined" ? window : globalThis);
