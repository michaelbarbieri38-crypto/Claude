import { TERRAIN_IDS, type TerrainId, type TerrainTable } from './data';

export type MoveClass = 'infantry' | 'vehicle';
export type Obstacle = 'none' | 'building' | 'wall' | 'rock';
const OBSTACLES: Obstacle[] = ['none', 'building', 'wall', 'rock'];

/**
 * The battlefield as one tile grid. Everything that affects movement lives here,
 * so later destruction only has to edit tiles; `version` tells paths to refresh.
 */
export class Grid {
  version = 0;
  private terrainIds: Uint8Array;
  private obstacles: Uint8Array;
  private levels: Uint8Array;
  private regionCache = new Map<MoveClass, { version: number; labels: Int32Array }>();

  constructor(
    readonly width: number,
    readonly height: number,
    readonly table: TerrainTable,
  ) {
    const n = width * height;
    this.terrainIds = new Uint8Array(n);
    this.obstacles = new Uint8Array(n);
    this.levels = new Uint8Array(n);
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  index(x: number, y: number): number {
    return y * this.width + x;
  }

  terrain(x: number, y: number): TerrainId {
    return TERRAIN_IDS[this.terrainIds[this.index(x, y)]];
  }

  obstacle(x: number, y: number): Obstacle {
    return OBSTACLES[this.obstacles[this.index(x, y)]];
  }

  level(x: number, y: number): number {
    return this.levels[this.index(x, y)];
  }

  setTerrain(x: number, y: number, id: TerrainId): void {
    if (!this.inBounds(x, y)) return;
    this.terrainIds[this.index(x, y)] = TERRAIN_IDS.indexOf(id);
    this.version++;
  }

  setObstacle(x: number, y: number, o: Obstacle): void {
    if (!this.inBounds(x, y)) return;
    this.obstacles[this.index(x, y)] = OBSTACLES.indexOf(o);
    this.version++;
  }

  setLevel(x: number, y: number, level: number): void {
    if (!this.inBounds(x, y)) return;
    this.levels[this.index(x, y)] = level;
    this.version++;
  }

  private solid(x: number, y: number): boolean {
    if (!this.inBounds(x, y)) return true;
    const i = this.index(x, y);
    return this.obstacles[i] !== 0 || TERRAIN_IDS[this.terrainIds[i]] === 'water';
  }

  /** Movement cost of a tile (1 = open grass), or Infinity when impassable. */
  cost(x: number, y: number, cls: MoveClass): number {
    if (this.solid(x, y)) return Infinity;
    // Vehicles need a clear tile on every side so their hulls do not clip walls.
    if (cls === 'vehicle') {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if ((dx || dy) && this.solid(x + dx, y + dy)) return Infinity;
        }
      }
    }
    return this.table[this.terrain(x, y)][cls] ?? Infinity;
  }

  passable(x: number, y: number, cls: MoveClass): boolean {
    return this.cost(x, y, cls) !== Infinity;
  }

  /** Whether one step between neighbouring tiles is allowed (no corner cutting). */
  canStep(x: number, y: number, nx: number, ny: number, cls: MoveClass): boolean {
    if (!this.passable(nx, ny, cls)) return false;
    if (Math.abs(this.level(nx, ny) - this.level(x, y)) > 1) return false;
    if (nx !== x && ny !== y) {
      return this.passable(nx, y, cls) && this.passable(x, ny, cls);
    }
    return true;
  }

  /** Connected-area label per tile (-1 = impassable), rebuilt after map changes. */
  regions(cls: MoveClass): Int32Array {
    const cached = this.regionCache.get(cls);
    if (cached && cached.version === this.version) return cached.labels;
    const labels = new Int32Array(this.width * this.height).fill(-1);
    const stack: number[] = [];
    let next = 0;
    for (let start = 0; start < labels.length; start++) {
      if (labels[start] !== -1) continue;
      if (!this.passable(start % this.width, Math.floor(start / this.width), cls)) continue;
      labels[start] = next;
      stack.push(start);
      while (stack.length) {
        const i = stack.pop()!;
        const x = i % this.width;
        const y = Math.floor(i / this.width);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx;
          const ny = y + dy;
          if (!this.inBounds(nx, ny) || labels[this.index(nx, ny)] !== -1) continue;
          if (!this.canStep(x, y, nx, ny, cls)) continue;
          labels[this.index(nx, ny)] = next;
          stack.push(this.index(nx, ny));
        }
      }
      next++;
    }
    this.regionCache.set(cls, { version: this.version, labels });
    return labels;
  }
}
