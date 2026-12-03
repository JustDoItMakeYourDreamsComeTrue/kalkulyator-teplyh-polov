/* План сверху: x вправо, y вверх. В SVG y переворачивается. */
(function (root) {
  const WF = root.WF = root.WF || {};
  const COLORS = ["#c24d24", "#1f6a8a", "#1f6b45", "#8a5a10", "#6d3b86"];

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function polyPoints(pts, X, Y) {
    return pts.map(function (p) { return X(p.x).toFixed(1) + "," + Y(p.y).toFixed(1); }).join(" ");
  }

  function draw(result, options) {
    const opt = options || {};
    if (!result || !result.input ||
        !(result.input.length > 0 && result.input.length <= 40) ||
        !(result.input.width > 0 && result.input.width <= 40)) {
      return '<svg viewBox="0 0 640 360" class="plan-svg" role="img" aria-label="План появится после размеров"></svg>';
    }
    const input = result.input;
    const L = input.length;
    const W = input.width;
    const g = result.best ? result.best.geometry : null;
    const roomPoly = (input.shape && input.shape.length >= 3) ? input.shape : [{ x: 0, y: 0 }, { x: L, y: 0 }, { x: L, y: W }, { x: 0, y: W }];
    const padL = 0.48 - Math.min(0, ...roomPoly.map(function (p) { return p.x; }));
    const padR = 0.3 + Math.max(0, ...roomPoly.map(function (p) { return p.x - L; }));
    const padT = 0.34 + Math.max(0, ...roomPoly.map(function (p) { return p.y - W; }));
    const padB = 0.66 - Math.min(0, ...roomPoly.map(function (p) { return p.y; }));
    let s = 1120 / (L + padL + padR);
    if ((W + padT + padB) * s > 860) s = 860 / (W + padT + padB);
    const vbW = (L + padL + padR) * s;
    const vbH = (W + padT + padB) * s;
    function X(x) { return (padL + x) * s; }
    function Y(y) { return (padT + (W - y)) * s; }

    const uid = "p" + Math.floor(Math.random() * 1e9).toString(36);
    const parts = [];
    parts.push('<svg class="plan-svg" viewBox="0 0 ' + vbW.toFixed(1) + " " + vbH.toFixed(1) + '" data-pad-x="' + padL + '" data-pad-y="' + padT + '" data-scale="' + s.toFixed(4) + '" data-roomh="' + W + '" role="img" aria-label="План укладки, вид сверху">');
    parts.push("<defs>");
    parts.push('<marker id="arrow-' + uid + '" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 Z" fill="#241c14"/></marker>');
    parts.push('<clipPath id="room-' + uid + '"><polygon points="' + polyPoints(roomPoly, X, Y) + '"/></clipPath>');
    parts.push("</defs>");
    parts.push('<rect width="100%" height="100%" fill="#fbf6ee"/>');

    for (let x = 0; x <= L + 0.001; x += 0.5) {
      parts.push('<line x1="' + X(x) + '" y1="' + Y(0) + '" x2="' + X(x) + '" y2="' + Y(W) + '" stroke="#f3eadf" stroke-width="1"/>');
    }
    for (let y = 0; y <= W + 0.001; y += 0.5) {
      parts.push('<line x1="' + X(0) + '" y1="' + Y(y) + '" x2="' + X(L) + '" y2="' + Y(y) + '" stroke="#f3eadf" stroke-width="1"/>');
    }

    parts.push('<polygon data-room="1" points="' + polyPoints(roomPoly, X, Y) + '" fill="transparent" stroke="none"/>');
    const roomPath = polyPoints(roomPoly, X, Y);
    parts.push('<polygon class="heat" points="' + roomPath + '" fill="#fffaf3"/>');
    if (input.wallGap > 0) {
      parts.push('<polygon class="heat" clip-path="url(#room-' + uid + ')" points="' + roomPath +
        '" fill="none" stroke="#d9cbb8" stroke-width="' + (2 * input.wallGap * s) + '" stroke-linejoin="round"/>');
    }

    if (g && (Math.abs(g.zone.x) > 0.04 || Math.abs(g.zone.y) > 0.04 || g.zone.w < L - 0.08 || g.zone.h < W - 0.08)) {
      parts.push('<rect class="heat" x="' + X(g.zone.x) + '" y="' + Y(g.zone.y + g.zone.h) + '" width="' + (g.zone.w * s) + '" height="' + (g.zone.h * s) + '" fill="none" stroke="#c24d24" stroke-dasharray="5 4" stroke-width="1.5"/>');
    }

    if (g) {
      const stepM = g.stepM || 0.1;
      const stroke = Math.min(5, stepM * s * 0.3);
      (g.bands || []).forEach(function (b) {
        const color = COLORS[((b.circuit || 1) - 1) % COLORS.length];
        parts.push('<rect class="heat" data-mat-roll="' + b.circuit + '" clip-path="url(#room-' + uid + ')" x="' + X(b.x) + '" y="' + Y(b.y + b.h) + '" width="' + Math.max(0, b.w * s) + '" height="' + Math.max(0, b.h * s) + '" fill="' + color + '" fill-opacity="0.22" stroke="' + color + '" stroke-width="1.4" rx="2"/>');
      });
      (g.paths || []).forEach(function (path, index) {
        const color = COLORS[index % COLORS.length];
        const d = path.map(function (p, i) {
          return (i ? "L" : "M") + X(p.x).toFixed(2) + " " + Y(p.y).toFixed(2);
        }).join(" ");
        parts.push('<path class="heat" d="' + d + '" fill="none" stroke="' + color +
          '" stroke-width="' + stroke + '" stroke-linejoin="round" stroke-linecap="round"/>');
        const end = path[path.length - 1];
        parts.push('<circle class="heat" cx="' + X(end.x) + '" cy="' + Y(end.y) + '" r="' + (stroke * 0.62) +
          '" fill="#fffaf3" stroke="' + color + '" stroke-width="' + (stroke * 0.45) + '"/>');
      });
    }

    (input.obstacles || []).forEach(function (o, index) {
      const selected = opt.selection && opt.selection.kind === "obs" && opt.selection.index === index;
      const outline = polyPoints(WF.itemOutline(o), X, Y);
      const color = o.kind === "radiator" ? "#a5532e" : "#8a7b6a";
      const cx = o.x + o.w / 2;
      const cy = o.y + o.h / 2;
      if (o.gap > 0) {
        parts.push('<polygon class="heat" clip-path="url(#room-' + uid + ')" points="' + outline +
          '" fill="none" stroke="' + color + '" stroke-opacity="0.23" stroke-width="' + (2 * o.gap * s) + '" stroke-linejoin="round"/>');
      }
      const clip = opt.interactive ? "" : ' clip-path="url(#room-' + uid + ')"';
      parts.push('<polygon data-obs="' + index + '"' + clip + ' points="' + outline +
        '" fill="#f2e8db" stroke="' + (selected ? "#c24d24" : color) +
        '" stroke-width="' + (selected ? 2.5 : 1.5) + '"/>');
      if (o.w * s > 60 && o.h * s > 18) {
        parts.push('<text class="heat" x="' + X(cx) + '" y="' + (Y(cy) + 4) +
          '" text-anchor="middle" font-size="13" fill="#5c5146">' + esc(o.name) + "</text>");
      }
      if (!opt.interactive || !selected) return;
      const corners = { sw: [o.x, o.y], se: [o.x + o.w, o.y], nw: [o.x, o.y + o.h], ne: [o.x + o.w, o.y + o.h] };
      Object.entries(corners).forEach(function ([name, c]) {
        const p = WF.rotate({ x: c[0], y: c[1] }, cx, cy, o.angle);
        parts.push('<circle data-resize="' + index + '" data-corner="' + name + '" cx="' + X(p.x) +
          '" cy="' + Y(p.y) + '" r="7" fill="#fffaf3" stroke="#241c14" stroke-width="1.6"/>');
      });
    });

    parts.push('<polygon class="heat" points="' + polyPoints(roomPoly, X, Y) + '" fill="none" stroke="#241c14" stroke-width="2.4"/>');

    if (opt.interactive) {
      for (let i = 0; i < roomPoly.length; i++) {
        const a = roomPoly[i];
        const b = roomPoly[(i + 1) % roomPoly.length];
        const axis = Math.abs(a.y - b.y) < 0.04 ? "y" : (Math.abs(a.x - b.x) < 0.04 ? "x" : "free");
        parts.push('<line data-edge="' + i + '" data-axis="' + axis + '" x1="' + X(a.x) + '" y1="' + Y(a.y) + '" x2="' + X(b.x) + '" y2="' + Y(b.y) + '" stroke="transparent" stroke-width="16"/>');
      }
      roomPoly.forEach(function (p, i) {
        const on = opt.selection && opt.selection.kind === "vertex" && opt.selection.index === i;
        parts.push('<circle data-vertex="' + i + '" cx="' + X(p.x) + '" cy="' + Y(p.y) + '" r="8" fill="' + (on ? "#c24d24" : "#fffaf3") + '" stroke="#241c14" stroke-width="2"/>');
      });
    }

    const markers = g || (opt.interactive ? input : {});
    const stat = markers.thermostat;
    function marker(key, label, color) {
      const p = markers[key];
      if (!p) return;
      const x = X(p.x);
      const y = Y(p.y);
      if (stat && key !== "thermostat") {
        parts.push('<line class="heat" x1="' + x + '" y1="' + y + '" x2="' + X(stat.x) + '" y2="' + Y(stat.y) +
          '" stroke="' + color + '" stroke-width="1.3" stroke-dasharray="4 4"/>');
      }
      const attr = opt.interactive ? ' data-marker="' + key + '"' : ' class="heat"';
      const title = opt.interactive ? label + " · перетащите" : label;
      parts.push('<circle' + attr + ' cx="' + x + '" cy="' + y + '" r="' + (key === "thermostat" ? 10 : 7) +
        '" fill="' + color + '" stroke="#fffaf3" stroke-width="1.8"><title>' + title + '</title></circle>');
      parts.push('<text class="heat" x="' + (x + 11) + '" y="' + (y - 7) +
        '" font-size="13" font-weight="700" fill="' + color + '">' + label + '</text>');
    }
    if (g) g.starts.slice(1).forEach(function (point, i) {
      const color = COLORS[(i + 1) % COLORS.length];
      parts.push('<circle class="heat" cx="' + X(point.x) + '" cy="' + Y(point.y) + '" r="5" fill="' + color +
        '" stroke="#fffaf3" stroke-width="1.5"/>');
      parts.push('<text class="heat" x="' + (X(point.x) + 8) + '" y="' + (Y(point.y) - 7) +
        '" font-size="13" fill="' + color + '">старт ' + (i + 2) + "</text>");
    });
    marker("start", g && g.starts.length > 1 ? "старт 1" : "старт", "#8c3416");
    marker("sensor", "датчик", "#1f6a8a");
    marker("thermostat", "t°", "#241c14");

    const yDim = Y(-Math.min(0.5, padB - 20 / s));
    parts.push('<line x1="' + X(0) + '" y1="' + yDim + '" x2="' + X(L) + '" y2="' + yDim + '" stroke="#241c14" stroke-width="1" marker-end="url(#arrow-' + uid + ')"/>');
    parts.push('<line x1="' + X(L) + '" y1="' + yDim + '" x2="' + X(0) + '" y2="' + yDim + '" stroke="#241c14" stroke-width="1" marker-end="url(#arrow-' + uid + ')"/>');
    parts.push('<text x="' + ((X(0) + X(L)) / 2) + '" y="' + (yDim + 18) + '" text-anchor="middle" font-size="14" fill="#241c14">' + esc(WF.ru(L, 2)) + " м</text>");

    const statWall = (g && g.thermostat && g.thermostat.wall) || input.statWall || "bottom";
    const xDim = statWall === "left" ? X(L) + 42 : X(0) - 42;
    const yMid = (Y(0) + Y(W)) / 2;
    parts.push('<text x="' + xDim + '" y="' + yMid + '" text-anchor="middle" font-size="14" fill="#241c14" transform="rotate(-90 ' + xDim + " " + yMid + ')">' + esc(WF.ru(W, 2)) + " м</text>");

    const capY = Y(W) - 10;
    if (result.best && result.best.stepCm) {
      parts.push('<text x="' + X(0) + '" y="' + capY + '" font-size="14" font-weight="700" fill="#c24d24">шаг ' + esc(WF.ru(result.best.stepCm, 1)) + " см</text>");
    } else if (result.best && result.best.type === "mat") {
      parts.push('<text x="' + X(0) + '" y="' + capY + '" font-size="14" font-weight="700" fill="#c24d24">мат, полосы 50 см</text>');

    }

    parts.push("</svg>");
    return parts.join("");
  }

  WF.draw = draw;
})(typeof window !== "undefined" ? window : globalThis);
