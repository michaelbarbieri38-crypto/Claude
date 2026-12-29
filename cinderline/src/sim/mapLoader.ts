import { DEPOSIT_SIZE, type EconomyDef, type MapDef, type TerrainTable } from './data';
import { Grid } from './grid';
import { makeRng } from './rng';

function distToPolyline(px: number, py: number, pts: [number, number][]): number {
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[i + 1];
    const dx = bx - ax;
    const dy = by - ay;
    const len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
    best = Math.min(best, Math.hypot(px - ax - t * dx, py - ay - t * dy));
  }
  return best;
}

/** Turns the editable map description into tiles. Later features paint over earlier ones. */
export function buildGrid(map: MapDef, table: TerrainTable, economy: EconomyDef): Grid {
  const grid = new Grid(map.width, map.height, table);
  const rng = makeRng(map.seed);
  const each = (fn: (x: number, y: number) => void) => {
    for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) fn(x, y);
  };

  for (const f of map.features) {
    switch (f.type) {
      case 'hill':
        each((x, y) => {
          const d = Math.hypot(x + 0.5 - f.x, y + 0.5 - f.y);
          if (d > f.r) return;
          const level = Math.min(f.level, Math.ceil(((f.r - d) / f.r) * (f.level + 1)));
          grid.setLevel(x, y, Math.max(grid.level(x, y), level));
        });
        break;
      case 'river':
        each((x, y) => {
          if (distToPolyline(x + 0.5, y + 0.5, f.points) > f.width / 2) return;
          grid.setTerrain(x, y, 'water');
          grid.setLevel(x, y, 0);
          grid.setObstacle(x, y, 'none');
        });
        break;
      case 'road':
        each((x, y) => {
          if (distToPolyline(x + 0.5, y + 0.5, f.points) > f.width / 2) return;
          if (grid.terrain(x, y) !== 'water') grid.setTerrain(x, y, 'road');
        });
        break;
      case 'bridge':
        for (let y = f.y; y < f.y + f.h; y++) {
          for (let x = f.x; x < f.x + f.w; x++) {
            if (!grid.inBounds(x, y)) continue;
            grid.setTerrain(x, y, grid.terrain(x, y) === 'water' ? 'bridge' : 'road');
            grid.setLevel(x, y, 0);
          }
        }
        break;
      case 'ford':
        for (let y = f.y; y < f.y + f.h; y++) {
          for (let x = f.x; x < f.x + f.w; x++) {
            if (grid.inBounds(x, y) && grid.terrain(x, y) === 'water') grid.setTerrain(x, y, 'ford');
          }
        }
        break;
      case 'forest':
        each((x, y) => {
          if (Math.hypot(x + 0.5 - f.x, y + 0.5 - f.y) > f.r) return;
          if (grid.terrain(x, y) === 'grass' && rng() < f.density) grid.setTerrain(x, y, 'forest');
        });
        break;
      case 'building':
      case 'wall':
        for (let y = f.y; y < f.y + f.h; y++) {
          for (let x = f.x; x < f.x + f.w; x++) {
            grid.setObstacle(x, y, f.type);
            // Buildings stand on level ground.
            if (f.type === 'building' && grid.inBounds(x, y)) grid.setLevel(x, y, 0);
          }
        }
        break;
      case 'rocks':
        each((x, y) => {
          const d = Math.hypot(x + 0.5 - f.x, y + 0.5 - f.y);
          if (d <= f.r && rng() < 0.75) grid.setObstacle(x, y, 'rock');
        });
        break;
    }
  }
  // Deposits and bases get level, open ground with room for a truck around them.
  const clear = (x0: number, y0: number, w: number, h: number) => {
    for (let y = y0 - 2; y < y0 + h + 2; y++) {
      for (let x = x0 - 2; x < x0 + w + 2; x++) {
        if (!grid.inBounds(x, y)) continue;
        const inside = x >= x0 && y >= y0 && x < x0 + w && y < y0 + h;
        const t = grid.terrain(x, y);
        if (t === 'forest' || (inside && t === 'road')) grid.setTerrain(x, y, 'grass');
        grid.setObstacle(x, y, 'none');
        grid.setLevel(x, y, 0);
      }
    }
  };
  for (const d of map.deposits ?? []) clear(d.x, d.y, DEPOSIT_SIZE, DEPOSIT_SIZE);
  for (const b of map.bases ?? []) {
    const { w, h } = economy.bases[b.kind];
    clear(b.x, b.y, w, h);
    for (let y = b.y; y < b.y + h; y++) for (let x = b.x; x < b.x + w; x++) grid.setObstacle(x, y, 'building');
  }
  return grid;
}
