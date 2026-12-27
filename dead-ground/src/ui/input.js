// Touch and mouse gestures on the battlefield.
//   tap: select / order      drag: pan        pinch: zoom
//   drag from a selected squad: order         hold then drag: box select
(function (DG) {
  'use strict';

  function createInput(canvas, R, handlers) {
    const pointers = new Map();
    let mode = null, start = null, holdTimer = 0, pinch = null, lastTap = null;

    const pos = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const cancelHold = () => { clearTimeout(holdTimer); holdTimer = 0; };

    canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      const p = pos(e);
      pointers.set(e.pointerId, p);
      handlers.touched();
      if (pointers.size === 2) {
        cancelHold();
        const [a, b] = [...pointers.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), zoom: R.cam.zoom, mid: R.toWorld((a.x + b.x) / 2, (a.y + b.y) / 2) };
        mode = 'pinch';
        handlers.view.box = null; handlers.view.drag = null;
        return;
      }
      if (pointers.size > 2) return;
      start = { x: p.x, y: p.y, camX: R.cam.x, camY: R.cam.y, t: performance.now() };
      mode = e.button === 2 ? 'alt' : 'press';
      if (mode === 'press' && handlers.dragOrigin(p)) mode = 'onSquad';
      cancelHold();
      holdTimer = setTimeout(() => {
        if (mode === 'press' || mode === 'onSquad') {
          mode = 'box';
          handlers.view.box = { x0: start.x, y0: start.y, x1: start.x, y1: start.y };
          if (navigator.vibrate) navigator.vibrate(18);
        }
      }, 340);
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!pointers.has(e.pointerId)) return;
      const p = pos(e);
      pointers.set(e.pointerId, p);
      if (mode === 'pinch' && pointers.size >= 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        R.cam.zoom = pinch.zoom * d / Math.max(20, pinch.d);
        R.clampCamera();
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        R.cam.x = pinch.mid.x - (mx - R.w / 2) / R.cam.zoom;
        R.cam.y = pinch.mid.y - (my - R.h / 2) / R.cam.zoom;
        R.clampCamera();
        return;
      }
      if (!start) return;
      const dx = p.x - start.x, dy = p.y - start.y;
      if (mode === 'box') { handlers.view.box.x1 = p.x; handlers.view.box.y1 = p.y; return; }
      if ((mode === 'press' || mode === 'onSquad' || mode === 'alt') && Math.hypot(dx, dy) > 11) {
        cancelHold();
        mode = mode === 'onSquad' ? 'orderDrag' : 'pan';
      }
      if (mode === 'pan') {
        R.cam.x = start.camX - dx / R.cam.zoom;
        R.cam.y = start.camY - dy / R.cam.zoom;
        R.clampCamera();
      } else if (mode === 'orderDrag') {
        handlers.view.drag = { x0: start.x, y0: start.y, x1: p.x, y1: p.y };
      }
    });

    function end(e) {
      if (!pointers.has(e.pointerId)) return;
      const p = pos(e);
      pointers.delete(e.pointerId);
      cancelHold();
      if (mode === 'pinch') {
        if (pointers.size === 0) { mode = null; start = null; }
        return;
      }
      if (e.type === 'pointerup') {
        if (mode === 'press' || mode === 'onSquad') {
          const now = performance.now();
          const dbl = lastTap && now - lastTap.t < 320 && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 24;
          lastTap = { t: now, x: p.x, y: p.y };
          handlers.tap(p, dbl);
        } else if (mode === 'alt') handlers.altTap(p);
        else if (mode === 'box') {
          const b = handlers.view.box;
          if (Math.hypot(b.x1 - b.x0, b.y1 - b.y0) < 14) handlers.longPress(p);
          else handlers.boxSelect(b);
        } else if (mode === 'orderDrag') handlers.orderDrag({ x: start.x, y: start.y }, p);
      }
      handlers.view.box = null; handlers.view.drag = null;
      mode = null; start = null;
    }
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const p = pos(e), before = R.toWorld(p.x, p.y);
      R.cam.zoom *= Math.exp(-e.deltaY * 0.0015);
      R.clampCamera();
      const after = R.toWorld(p.x, p.y);
      R.cam.x += before.x - after.x; R.cam.y += before.y - after.y;
      R.clampCamera();
    }, { passive: false });
  }

  DG.createInput = createInput;
})(typeof globalThis.DG === 'object' ? globalThis.DG : (globalThis.DG = {}));
