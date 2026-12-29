import { TERRAIN_IDS, type TerrainId, type TerrainTable } from './data';

export type MoveClass = 'infantry' | 'vehicle';
export type Obstacle = 'none' | 'building' | 'wall' | 'rock';
const OBSTACLES: Obstacle[] = ['none', 'building', 'wall', 'rock'];
/** Side of the square blocks the view redraws after a change. */
export const CHUNK = 32;
/** Soldiers go a long way round rather than walk through fire. */
const FIRE_COST = 6;

/**
 * The battlefield as one tile grid. Everything that affects movement lives here,
 * so destruction only has to edit tiles. `version` counts every change and
 * `navVersion` only those that open or close ground.
 */
export class Grid {
  version = 0;
  navVersion = 0;
  /** Bumped per block when something in it, or just beside it, changes. */
  readonly chunkStamps: Uint32Array;
  readonly chunksX: number;
  private terrainIds: Uint8Array;
  private obstacles: Uint8Array;
  private levels: Uint8Array;
  private fires: Uint8Array;
  /** How many smoke clouds cover each tile. Sight reads it; movement never does. */
  private smokes: Uint8Array;
  private costs: Record<MoveClass, Float64Array>;
  private changed = new Set<number>();
  private flipped = false;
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
    this.fires = new Uint8Array(n);
    this.smokes = new Uint8Array(n);
    this.costs = { infantry: new Float64Array(n), vehicle: new Float64Array(n) };
    this.chunksX = Math.ceil(width / CHUNK);
    this.chunkStamps = new Uint32Array(this.chunksX * Math.ceil(height / CHUNK));
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) this.recost(x, y);
    this.takeNavChanges();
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

  burning(x: number, y: number): boolean {
    return this.inBounds(x, y) && this.fires[this.index(x, y)] === 1;
  }

  smoky(x: number, y: number): boolean {
    return this.smokes[this.index(x, y)] > 0;
  }

  addSmoke(x: number, y: number, by: number): void {
    if (this.inBounds(x, y)) this.smokes[this.index(x, y)] = Math.max(0, this.smokes[this.index(x, y)] + by);
  }

  /** The raw layers, for code that walks a great many tiles. Read only. */
  get layers(): { levels: Uint8Array; obstacles: Uint8Array; terrain: Uint8Array; smokes: Uint8Array } {
    return { levels: this.levels, obstacles: this.obstacles, terrain: this.terrainIds, smokes: this.smokes };
  }

  setTerrain(x: number, y: number, id: TerrainId): void {
    this.set(this.terrainIds, x, y, TERRAIN_IDS.indexOf(id));
  }

  setObstacle(x: number, y: number, o: Obstacle): void {
    this.set(this.obstacles, x, y, OBSTACLES.indexOf(o));
  }

  setBurning(x: number, y: number, on: boolean): void {
    this.set(this.fires, x, y, on ? 1 : 0);
  }

  setLevel(x: number, y: number, level: number): void {
    if (!this.inBounds(x, y) || this.level(x, y) === level) return;
    this.set(this.levels, x, y, level);
    this.navVersion++;
    this.flipped = true;
  }

  private set(layer: Uint8Array, x: number, y: number, value: number): void {
    if (!this.inBounds(x, y)) return;
    const i = this.index(x, y);
    if (layer[i] === value) return;
    layer[i] = value;
    this.version++;
    // Vehicle clearance depends on the neighbours, so they are costed again too.
    for (let ny = y - 1; ny <= y + 1; ny++) {
      for (let nx = x - 1; nx <= x + 1; nx++) {
        if (!this.inBounds(nx, ny)) continue;
        this.recost(nx, ny);
        this.chunkStamps[Math.floor(ny / CHUNK) * this.chunksX + Math.floor(nx / CHUNK)]++;
      }
    }
  }

  private solid(x: number, y: number): boolean {
    if (!this.inBounds(x, y)) return true;
    const i = this.index(x, y);
    return this.obstacles[i] !== 0 || TERRAIN_IDS[this.terrainIds[i]] === 'water';
  }

  private recost(x: number, y: number): void {
    const i = this.index(x, y);
    const def = this.table[this.terrain(x, y)];
    let infantry = this.solid(x, y) ? Infinity : def.infantry ?? Infinity;
    if (this.fires[i]) infantry *= FIRE_COST;
    let vehicle = this.solid(x, y) ? Infinity : def.vehicle ?? Infinity;
    // Vehicles need a clear tile on every side so their hulls do not clip walls.
    for (let dy = -1; dy <= 1 && vehicle !== Infinity; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if ((dx || dy) && this.solid(x + dx, y + dy)) vehicle = Infinity;
      }
    }
    for (const [cls, cost] of [['infantry', infantry], ['vehicle', vehicle]] as const) {
      const old = this.costs[cls][i];
      if (old === cost) continue;
      this.costs[cls][i] = cost;
      this.changed.add(i);
      if ((old === Infinity) !== (cost === Infinity)) {
        this.flipped = true;
        this.navVersion++;
      }
    }
  }

  /** Movement cost of a tile (1 = open grass), or Infinity when impassable. */
  cost(x: number, y: number, cls: MoveClass): number {
    return this.inBounds(x, y) ? this.costs[cls][y * this.width + x] : Infinity;
  }

  /** What slows a unit that is already there: the ground alone, not the wish to avoid flames. */
  pace(x: number, y: number, cls: MoveClass): number {
    const cost = this.cost(x, y, cls);
    return this.burning(x, y) && cls === 'infantry' ? cost / FIRE_COST : cost;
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

  /** Tiles whose cost changed since the last call, and whether any ground opened or closed. */
  takeNavChanges(): { tiles: Set<number>; flipped: boolean } {
    const out = { tiles: this.changed, flipped: this.flipped };
    this.changed = new Set();
    this.flipped = false;
    return out;
  }

  /** Puts every tile back as in `source`, keeping this object. */
  copyFrom(source: Grid): void {
    this.terrainIds.set(source.terrainIds);
    this.obstacles.set(source.obstacles);
    this.levels.set(source.levels);
    this.fires.set(source.fires);
    this.smokes.set(source.smokes);
    this.costs.infantry.set(source.costs.infantry);
    this.costs.vehicle.set(source.costs.vehicle);
    this.version++;
    this.navVersion++;
    this.changed = new Set();
    this.flipped = false;
    for (let i = 0; i < this.chunkStamps.length; i++) this.chunkStamps[i]++;
  }

  /** Connected-area label per tile (-1 = impassable), rebuilt after ground opens or closes. */
  regions(cls: MoveClass): Int32Array {
    const cached = this.regionCache.get(cls);
    if (cached && cached.version === this.navVersion) return cached.labels;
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
    this.regionCache.set(cls, { version: this.navVersion, labels });
    return labels;
  }

  /** The area a unit at this point belongs to, taking the nearest if it stands on closed ground. */
  regionAt(px: number, py: number, cls: MoveClass): number {
    const labels = this.regions(cls);
    const x = Math.floor(px);
    const y = Math.floor(py);
    for (let r = 0; r < 4; r++) {
      for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, -r], [r, -r], [-r, r]]) {
        if (!this.inBounds(x + dx, y + dy)) continue;
        const label = labels[this.index(x + dx, y + dy)];
        if (label >= 0) return label;
      }
    }
    return -1;
  }
}
