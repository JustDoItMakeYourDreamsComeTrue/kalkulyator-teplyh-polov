/* Масштаб меняет размер SVG в прокручиваемой области, сохраняя его систему координат. */
(function (root) {
  const WF = root.WF = root.WF || {};

  function bindPlanZoom() {
    const viewport = document.getElementById("planViewport");
    const canvas = document.getElementById("livePlan");
    const decrease = document.getElementById("zoomOut");
    const increase = document.getElementById("zoomIn");
    const reset = document.getElementById("zoomReset");
    const move = document.getElementById("zoomPan");
    const levels = [75, 100, 125, 150, 175, 200, 250];
    const normal = levels.indexOf(100);
    let level = normal;
    let panning = false;
    let drag = null;

    function resize() {
      const scale = levels[level] / 100;
      canvas.style.width = viewport.offsetWidth * scale + "px";
      canvas.style.height = viewport.offsetHeight * scale + "px";
    }

    function setPan(active) {
      panning = active;
      viewport.classList.toggle("can-pan", active);
      move.setAttribute("aria-pressed", String(active));
    }

    function setZoom(next) {
      if (next < 0 || next >= levels.length || next === level) return;
      const x = (viewport.scrollLeft + viewport.clientWidth / 2 - canvas.offsetLeft) / Math.max(1, canvas.offsetWidth);
      const y = (viewport.scrollTop + viewport.clientHeight / 2 - canvas.offsetTop) / Math.max(1, canvas.offsetHeight);
      level = next;
      resize();
      viewport.scrollLeft = canvas.offsetLeft + x * canvas.offsetWidth - viewport.clientWidth / 2;
      viewport.scrollTop = canvas.offsetTop + y * canvas.offsetHeight - viewport.clientHeight / 2;
      reset.textContent = levels[level] + "%";
      decrease.disabled = level === 0;
      increase.disabled = level === levels.length - 1;
      move.disabled = level <= normal;
      if (move.disabled) setPan(false);
    }

    decrease.addEventListener("click", function () { setZoom(level - 1); });
    increase.addEventListener("click", function () { setZoom(level + 1); });
    reset.addEventListener("click", function () { setZoom(normal); });
    move.addEventListener("click", function () { setPan(!panning); });
    viewport.addEventListener("pointerdown", function (e) {
      if (!panning || drag || e.button !== 0 || !canvas.contains(e.target)) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, left: viewport.scrollLeft, top: viewport.scrollTop };
      viewport.setPointerCapture(e.pointerId);
      viewport.classList.add("panning");
      e.preventDefault();
      e.stopPropagation();
    }, true);
    viewport.addEventListener("pointermove", function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      viewport.scrollLeft = drag.left + drag.x - e.clientX;
      viewport.scrollTop = drag.top + drag.y - e.clientY;
    });
    viewport.addEventListener("lostpointercapture", function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      drag = null;
      viewport.classList.remove("panning");
    });
    viewport.addEventListener("contextmenu", function (e) {
      if (!panning) return;
      e.preventDefault();
      e.stopPropagation();
    }, true);

    const observer = new ResizeObserver(resize);
    observer.observe(viewport);
    return function (svg) {
      const box = svg && svg.viewBox.baseVal;
      if (!box || !box.width || !box.height) return;
      viewport.style.aspectRatio = box.width + " / " + box.height;
      resize();
    };
  }

  WF.bindPlanZoom = bindPlanZoom;
})(typeof window !== "undefined" ? window : globalThis);
