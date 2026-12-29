import type { Grid, MoveClass } from './grid';

export interface Point {
  x: number;
  y: number;
}

class MinHeap {
  private ids: number[] = [];
  private keys: number[] = [];
  get size() {
    return this.ids.length;
  }
  push(id: number, key: number) {
    let i = this.ids.length;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.keys[p] <= key) break;
      this.ids[i] = this.ids[p];
      this.keys[i] = this.keys[p];
      i = p;
    }
    this.ids[i] = id;
    this.keys[i] = key;
  }
  pop(): number {
    const top = this.ids[0];
    const id = this.ids.pop()!;
    const key = this.keys.pop()!;
    const n = this.ids.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && this.keys[c + 1] < this.keys[c]) c++;
        if (this.keys[c] >= key) break;
        this.ids[i] = this.ids[c];
        this.keys[i] = this.keys[c];
        i = c;
      }
      this.ids[i] = id;
      this.keys[i] = key;
    }
    return top;
  }
}

const DIRS = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [1, 1], [1, -1], [-1, 1], [-1, -1],
];

/** Search buffers, reused so a path does not allocate three arrays the size of the map. */
let g = new Float64Array(0);
let from = new Int32Array(0);
let closed = new Uint8Array(0);
/** Tiles searched by all paths so far; callers use it to spread work over ticks. */
export const searchStats = { expanded: 0 };

/** A* over tiles. Returns tile indices from start to goal, or null. */
function astar(grid: Grid, start: number, goal: number, cls: MoveClass): number[] | null {
  const w = grid.width;
  const n = w * grid.height;
  if (g.length !== n) {
    g = new Float64Array(n);
    from = new Int32Array(n);
    closed = new Uint8Array(n);
  }
  g.fill(Infinity);
  from.fill(-1);
  closed.fill(0);
  const gx = goal % w;
  const gy = Math.floor(goal / w);
  // 0.65 is the cheapest terrain cost, which keeps the estimate from overshooting.
  const h = (x: number, y: number) => {
    const dx = Math.abs(x - gx);
    const dy = Math.abs(y - gy);
    return 0.65 * (Math.max(dx, dy) + 0.4142 * Math.min(dx, dy));
  };
  const open = new MinHeap();
  g[start] = 0;
  open.push(start, 0);
  while (open.size) {
    const cur = open.pop();
    if (cur === goal) {
      const out = [cur];
      while (from[out[out.length - 1]] !== -1) out.push(from[out[out.length - 1]]);
      return out.reverse();
    }
    if (closed[cur]) continue;
    closed[cur] = 1;
    searchStats.expanded++;
    const x = cur % w;
    const y = Math.floor(cur / w);
    for (const [dx, dy] of DIRS) {
      const nx = x + dx;
      const ny = y + dy;
      if (!grid.canStep(x, y, nx, ny, cls)) continue;
      const i = ny * w + nx;
      const next = g[cur] + grid.cost(nx, ny, cls) * (dx && dy ? Math.SQRT2 : 1);
      if (next >= g[i]) continue;
      g[i] = next;
      from[i] = cur;
      closed[i] = 0;
      open.push(i, next + h(nx, ny));
    }
  }
  return null;
}

/**
 * Mean terrain cost along a straight line, or Infinity if a unit cannot walk it.
 */
export function lineCost(grid: Grid, a: Point, b: Point, cls: MoveClass): number {
  const dist = Math.hypot(b.x - a.x, b.y - a.y);
  const steps = Math.max(1, Math.ceil(dist / 0.2));
  let px = Math.floor(a.x);
  let py = Math.floor(a.y);
  let total = 0;
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    const x = Math.floor(a.x + (b.x - a.x) * t);
    const y = Math.floor(a.y + (b.y - a.y) * t);
    if (x !== px || y !== py) {
      if (!grid.canStep(px, py, x, y, cls)) return Infinity;
      px = x;
      py = y;
    }
    total += grid.cost(x, y, cls);
  }
  return total / steps;
}

/**
 * Path between two points as a list of waypoints (start excluded).
 * Straight shortcuts are taken only when they are no slower than the tile path.
 */
export function findPath(grid: Grid, from: Point, to: Point, cls: MoveClass): Point[] | null {
  const sx = Math.floor(from.x);
  const sy = Math.floor(from.y);
  const tx = Math.floor(to.x);
  const ty = Math.floor(to.y);
  if (!grid.inBounds(sx, sy) || !grid.passable(tx, ty, cls)) return null;
  // A goal in another area would cost a search of the whole map to rule out.
  const labels = grid.regions(cls);
  const area = labels[grid.index(sx, sy)];
  if (area >= 0 && area !== labels[grid.index(tx, ty)]) return null;
  const tiles = astar(grid, grid.index(sx, sy), grid.index(tx, ty), cls);
  if (!tiles) return null;

  const pts: Point[] = tiles.map((i) => ({
    x: (i % grid.width) + 0.5,
    y: Math.floor(i / grid.width) + 0.5,
  }));
  pts[0] = { x: from.x, y: from.y };
  if (pts.length === 1) pts.push({ x: to.x, y: to.y });
  else pts[pts.length - 1] = { x: to.x, y: to.y };

  // Cumulative cost along the tile path, to compare shortcuts against.
  const acc = [0];
  const len = [0];
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    const c = grid.cost(Math.floor(pts[i].x), Math.floor(pts[i].y), cls);
    acc.push(acc[i - 1] + d * c);
    len.push(len[i - 1] + d);
  }

  const out: Point[] = [];
  let i = 0;
  while (i < pts.length - 1) {
    let best = i + 1;
    for (let j = i + 2; j < pts.length && j - i <= 24; j++) {
      const straight = Math.hypot(pts[j].x - pts[i].x, pts[j].y - pts[i].y);
      const cost = lineCost(grid, pts[i], pts[j], cls) * straight;
      if (cost <= (acc[j] - acc[i]) * 1.03) best = j;
    }
    out.push(pts[best]);
    i = best;
  }
  return out;
}
