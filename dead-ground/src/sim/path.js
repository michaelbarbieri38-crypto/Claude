// A* pathfinding and line-of-sight over the tile grid.
(function (DG) {
  'use strict';

  let cap = 0, gScore, fScore, came, stamp, closed, mark = 0;
  const heap = [];

  function ensure(n) {
    if (n <= cap) return;
    cap = n;
    gScore = new Float32Array(n); fScore = new Float32Array(n);
    came = new Int32Array(n); stamp = new Uint32Array(n); closed = new Uint32Array(n);
  }
  function push(v) {
    heap.push(v);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (fScore[heap[p]] <= fScore[v]) break;
      heap[i] = heap[p]; i = p;
    }
    heap[i] = v;
  }
  function pop() {
    const top = heap[0], last = heap.pop();
    if (heap.length) {
      let i = 0;
      for (;;) {
        let c = i * 2 + 1;
        if (c >= heap.length) break;
        if (c + 1 < heap.length && fScore[heap[c + 1]] < fScore[heap[c]]) c++;
        if (fScore[heap[c]] >= fScore[last]) break;
        heap[i] = heap[c]; i = c;
      }
      heap[i] = last;
    }
    return top;
  }

  function moveCost(map, x, y, vehicle) {
    if (x < 0 || y < 0 || x >= map.w || y >= map.h) return 0;
    const t = DG.TILE[map.tiles[y * map.w + x]];
    return vehicle ? t.veh : t.move;
  }

  // Nearest tile the mover can stand on, searching outward in rings.
  function nearestOpen(map, x, y, vehicle) {
    let tx = Math.max(0, Math.min(map.w - 1, Math.floor(x)));
    let ty = Math.max(0, Math.min(map.h - 1, Math.floor(y)));
    if (moveCost(map, tx, ty, vehicle) > 0) return { x: tx, y: ty };
    for (let r = 1; r < 14; r++) {
      let best = null, bd = 1e9;
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (moveCost(map, tx + dx, ty + dy, vehicle) > 0) {
          const d = (tx + dx + 0.5 - x) ** 2 + (ty + dy + 0.5 - y) ** 2;
          if (d < bd) { bd = d; best = { x: tx + dx, y: ty + dy }; }
        }
      }
      if (best) return best;
    }
    return { x: tx, y: ty };
  }

  const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];

  // Returns a list of waypoints (tile centres) or null when unreachable.
  function findPath(map, sx, sy, gx, gy, vehicle) {
    const w = map.w, n = w * map.h;
    ensure(n);
    const s = nearestOpen(map, sx, sy, vehicle), g = nearestOpen(map, gx, gy, vehicle);
    const start = s.y * w + s.x, goal = g.y * w + g.x;
    if (start === goal) return [{ x: g.x + 0.5, y: g.y + 0.5 }];
    mark++;
    heap.length = 0;
    stamp[start] = mark; gScore[start] = 0; fScore[start] = 0; came[start] = -1;
    push(start);
    let found = false;
    while (heap.length) {
      const cur = pop();
      if (cur === goal) { found = true; break; }
      if (closed[cur] === mark) continue;
      closed[cur] = mark;
      const cx = cur % w, cy = (cur / w) | 0;
      for (const [dx, dy, len] of DIRS) {
        const nx = cx + dx, ny = cy + dy;
        const c = moveCost(map, nx, ny, vehicle);
        if (!c) continue;
        if (dx && dy && (!moveCost(map, cx + dx, cy, vehicle) || !moveCost(map, cx, cy + dy, vehicle))) continue;
        const k = ny * w + nx;
        if (closed[k] === mark) continue;
        const ng = gScore[cur] + len * c;
        if (stamp[k] !== mark || ng < gScore[k]) {
          stamp[k] = mark; gScore[k] = ng; came[k] = cur;
          const ax = Math.abs(nx - g.x), ay = Math.abs(ny - g.y);
          fScore[k] = ng + (Math.max(ax, ay) + 0.414 * Math.min(ax, ay)) * 0.85;
          push(k);
        }
      }
    }
    if (!found) return null;
    const cells = [];
    for (let k = goal; k !== -1 && k !== start; k = came[k]) cells.push(k);
    cells.reverse();
    // Drop waypoints in the middle of straight runs.
    const out = [];
    for (let i = 0; i < cells.length; i++) {
      const prev = i ? cells[i - 1] : start, cur = cells[i], next = cells[i + 1];
      if (next !== undefined && next - cur === cur - prev) continue;
      out.push({ x: (cur % w) + 0.5, y: ((cur / w) | 0) + 0.5 });
    }
    return out;
  }

  // Visibility between two positions: 1 = clear, 0 = blocked. Partial blockers add up.
  // Tiles belonging to the shooter's or target's own building are ignored.
  function lineOfSight(map, x0, y0, x1, y1) {
    const dx = x1 - x0, dy = y1 - y0;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < 1) return 1;
    const w = map.w, steps = Math.ceil(d / 0.6);
    const sx = dx / steps, sy = dy / steps;
    const own0 = map.buildingAt[(y0 | 0) * w + (x0 | 0)];
    const own1 = map.buildingAt[(y1 | 0) * w + (x1 | 0)];
    let block = 0, last = -1;
    for (let i = 1; i < steps; i++) {
      const px = x0 + sx * i, py = y0 + sy * i;
      const k = (py | 0) * w + (px | 0);
      if (k === last) continue;
      last = k;
      const t = map.tiles[k];
      const s = DG.TILE[t].sight;
      if (!s) continue;
      if (t === DG.T.BUILDING) {
        const b = map.buildingAt[k];
        if (b === own0 || b === own1) continue;
        return 0;
      }
      // Cover right next to either end can be seen past (you lean round it).
      if (i * 0.6 < 1.7 || (steps - i) * 0.6 < 1.7) continue;
      block += s;
      if (block >= 1) return 0;
    }
    return 1 - block;
  }

  DG.findPath = findPath;
  DG.nearestOpen = nearestOpen;
  DG.lineOfSight = lineOfSight;
  DG.moveCost = moveCost;
})(typeof globalThis.DG === 'object' ? globalThis.DG : (globalThis.DG = {}));
