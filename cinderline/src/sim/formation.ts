import type { Grid, MoveClass } from './grid';
import type { Point } from './pathfinding';

/** Nearest tile to `target` that belongs to the given connected area. */
export function nearestInRegion(grid: Grid, target: Point, region: number, cls: MoveClass): Point | null {
  const labels = grid.regions(cls);
  const tx = Math.floor(target.x);
  const ty = Math.floor(target.y);
  let best: Point | null = null;
  let bestD = Infinity;
  const reach = Math.max(grid.width, grid.height);
  for (let r = 0; r <= reach; r++) {
    // Rings further out than the best hit cannot beat it.
    if (r > bestD + 1) break;
    for (let y = ty - r; y <= ty + r; y++) {
      for (let x = tx - r; x <= tx + r; x++) {
        if (Math.max(Math.abs(x - tx), Math.abs(y - ty)) !== r) continue;
        if (!grid.inBounds(x, y) || labels[grid.index(x, y)] !== region) continue;
        const d = Math.hypot(x + 0.5 - target.x, y + 0.5 - target.y);
        if (d < bestD) {
          bestD = d;
          best = { x: x + 0.5, y: y + 0.5 };
        }
      }
    }
  }
  return best;
}

/** Nearest passable tile to `target`, whichever area it belongs to. */
export function openNear(grid: Grid, target: Point, cls: MoveClass): Point | null {
  const tx = Math.floor(target.x);
  const ty = Math.floor(target.y);
  let best: Point | null = null;
  let bestD = Infinity;
  for (let r = 0; r <= 12 && r <= bestD + 1; r++) {
    for (let y = ty - r; y <= ty + r; y++) {
      for (let x = tx - r; x <= tx + r; x++) {
        if (Math.max(Math.abs(x - tx), Math.abs(y - ty)) !== r || !grid.passable(x, y, cls)) continue;
        const d = Math.hypot(x + 0.5 - target.x, y + 0.5 - target.y);
        if (d < bestD) {
          bestD = d;
          best = { x: x + 0.5, y: y + 0.5 };
        }
      }
    }
  }
  return best;
}

/**
 * Picks `count` separate standing spots around a target, all reachable from
 * `region` and at least `spacing` tiles from each other and from `taken`.
 */
export function findSlots(
  grid: Grid,
  target: Point,
  count: number,
  spacing: number,
  region: number,
  cls: MoveClass,
  taken: { x: number; y: number; spacing: number }[],
): Point[] {
  const start = nearestInRegion(grid, target, region, cls);
  if (!start) return [];
  const slots: Point[] = [];
  const seen = new Set<number>([grid.index(Math.floor(start.x), Math.floor(start.y))]);
  let frontier = [start];
  while (frontier.length && slots.length < count) {
    frontier.sort(
      (a, b) =>
        Math.hypot(a.x - target.x, a.y - target.y) - Math.hypot(b.x - target.x, b.y - target.y),
    );
    const next: Point[] = [];
    for (const p of frontier) {
      const free = taken.every((t) => Math.hypot(t.x - p.x, t.y - p.y) >= Math.max(spacing, t.spacing));
      if (free && slots.length < count) {
        slots.push(p);
        taken.push({ x: p.x, y: p.y, spacing });
      }
      const x = Math.floor(p.x);
      const y = Math.floor(p.y);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (!grid.inBounds(nx, ny) || seen.has(grid.index(nx, ny))) continue;
        if (!grid.canStep(x, y, nx, ny, cls)) continue;
        seen.add(grid.index(nx, ny));
        next.push({ x: nx + 0.5, y: ny + 0.5 });
      }
    }
    frontier = next;
  }
  return slots;
}
