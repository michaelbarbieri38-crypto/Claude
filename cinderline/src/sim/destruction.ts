/** What weapons do to the battlefield: collapsing structures, craters and forest fire. */
import { type DestructionDef, type MapDef, type TerrainId, type WeaponDef } from './data';
import type { Grid } from './grid';
import type { Point } from './pathfinding';
import { makeRng } from './rng';

export type StructureKind = 'building' | 'wall' | 'bridge' | 'base' | 'garrison';

interface Structure {
  kind: StructureKind;
  hp: number;
  tiles: number[];
}

/** Ground that a heavy hit digs up. */
const CRATERABLE: TerrainId[] = ['grass', 'road', 'burnt', 'sandbags'];
const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

export class Destruction {
  private structures: Structure[] = [];
  private structureOf: Int16Array;
  /** Burning tile index to seconds left. */
  readonly fires = new Map<number, number>();
  bridgesDown = 0;
  private rng: () => number;

  constructor(
    private grid: Grid,
    private map: MapDef,
    readonly def: DestructionDef,
    private onCollapse: (id: number, kind: StructureKind, tiles: number[]) => void,
    private onDamage: (id: number) => void = () => {},
  ) {
    this.structureOf = new Int16Array(grid.width * grid.height);
    this.rng = makeRng(map.seed ^ 0x5f17e);
    this.reset();
  }

  /** Reads the standing structures off a freshly built grid. */
  reset(): void {
    const { grid } = this;
    this.structures = [];
    this.structureOf.fill(-1);
    this.fires.clear();
    this.bridgesDown = 0;
    this.rng = makeRng(this.map.seed ^ 0x5f17e);
    const add = (kind: 'building' | 'wall' | 'bridge', tiles: number[]) => {
      if (tiles.length) this.add(kind, tiles, this.def.structures[kind]);
    };
    for (const f of this.map.features) {
      if (f.type !== 'building' && f.type !== 'wall' && f.type !== 'bridge') continue;
      const tiles: number[] = [];
      for (let y = f.y; y < f.y + f.h; y++) {
        for (let x = f.x; x < f.x + f.w; x++) {
          if (!grid.inBounds(x, y) || this.structureOf[grid.index(x, y)] >= 0) continue;
          const there = f.type === 'bridge' ? grid.terrain(x, y) === 'bridge' : grid.obstacle(x, y) === f.type;
          if (there) tiles.push(grid.index(x, y));
        }
      }
      // Every stretch of wall stands on its own; buildings and bridges fall whole.
      if (f.type === 'wall') for (const i of tiles) add('wall', [i]);
      else add(f.type, tiles);
    }
  }

  /** Registers something that can be shot down and returns its id. A reset forgets it. */
  add(kind: StructureKind, tiles: number[], hp: number): number {
    const id = this.structures.length;
    for (const i of tiles) this.structureOf[i] = id;
    this.structures.push({ kind, hp, tiles });
    return id;
  }

  /** The standing structure on a tile, or -1. */
  structureAt(x: number, y: number): number {
    if (!this.grid.inBounds(x, y)) return -1;
    const id = this.structureOf[this.grid.index(x, y)];
    return id >= 0 && this.structures[id].hp > 0 ? id : -1;
  }

  /** The fallen bridge a tile belonged to, or -1. */
  fallenBridgeAt(x: number, y: number): number {
    if (!this.grid.inBounds(x, y)) return -1;
    const id = this.structureOf[this.grid.index(x, y)];
    return id >= 0 && this.structures[id].kind === 'bridge' && this.structures[id].hp <= 0 ? id : -1;
  }

  /** Puts a fallen bridge back. */
  rebuild(id: number): void {
    const s = this.structures[id];
    if (!s || s.kind !== 'bridge' || s.hp > 0) return;
    s.hp = this.def.structures.bridge;
    for (const i of s.tiles) this.grid.setTerrain(i % this.grid.width, Math.floor(i / this.grid.width), 'bridge');
    this.bridgesDown--;
  }

  standing(id: number): boolean {
    return (this.structures[id]?.hp ?? 0) > 0;
  }

  tilesOf(id: number): number[] {
    return this.structures[id]?.tiles ?? [];
  }

  /** Applies one shot landing at `at`; `ground` is false when it burst on a target instead. */
  hit(at: Point, weapon: Pick<WeaponDef, 'structure' | 'splash' | 'ignite'>, ground = true): void {
    if (weapon.structure <= 0) return;
    const { grid } = this;
    const reach = Math.max(weapon.splash, 0.5);
    const struck = new Set<number>();
    for (let y = Math.floor(at.y - reach); y <= Math.floor(at.y + reach); y++) {
      for (let x = Math.floor(at.x - reach); x <= Math.floor(at.x + reach); x++) {
        const id = this.structureAt(x, y);
        if (id < 0) continue;
        // Distance from the impact to the nearest edge of the tile.
        const dx = Math.max(x - at.x, 0, at.x - x - 1);
        const dy = Math.max(y - at.y, 0, at.y - y - 1);
        if (Math.hypot(dx, dy) <= reach) struck.add(id);
      }
    }
    const tx = Math.floor(at.x);
    const ty = Math.floor(at.y);
    // Read the tile before anything falls, so a shell cannot collapse and crater at once.
    const terrain = grid.inBounds(tx, ty) && grid.obstacle(tx, ty) === 'none' ? grid.terrain(tx, ty) : null;
    for (const id of struck) {
      const s = this.structures[id];
      s.hp -= weapon.structure;
      this.onDamage(id);
      if (s.hp <= 0) this.collapse(id);
    }
    if (terrain === 'forest') {
      if (!grid.burning(tx, ty) && this.rng() < weapon.ignite) this.ignite(tx, ty);
    } else if (ground && terrain && CRATERABLE.includes(terrain)) grid.setTerrain(tx, ty, 'crater');
  }

  private collapse(id: number): void {
    const { grid } = this;
    const s = this.structures[id];
    for (const i of s.tiles) {
      const x = i % grid.width;
      const y = Math.floor(i / grid.width);
      // The wreck fills the river enough for soldiers to wade it.
      if (s.kind === 'bridge') grid.setTerrain(x, y, 'ford');
      else {
        grid.setObstacle(x, y, 'none');
        grid.setTerrain(x, y, 'rubble');
      }
    }
    if (s.kind === 'bridge') this.bridgesDown++;
    this.onCollapse(id, s.kind, s.tiles);
  }

  ignite(x: number, y: number): void {
    if (!this.grid.inBounds(x, y) || this.grid.terrain(x, y) !== 'forest' || this.grid.burning(x, y)) return;
    this.grid.setBurning(x, y, true);
    this.fires.set(this.grid.index(x, y), this.def.fire.burnSeconds);
  }

  /** Advances every fire by one second: it may spread, and old flames burn out. */
  burnSecond(): void {
    const { grid } = this;
    for (const [i, left] of [...this.fires]) {
      const x = i % grid.width;
      const y = Math.floor(i / grid.width);
      for (const [dx, dy] of NEIGHBOURS) {
        const nx = x + dx;
        const ny = y + dy;
        if (!grid.inBounds(nx, ny) || grid.terrain(nx, ny) !== 'forest' || grid.burning(nx, ny)) continue;
        if (this.rng() < this.def.fire.spreadPerSecond) this.ignite(nx, ny);
      }
      if (left > 1) this.fires.set(i, left - 1);
      else {
        this.fires.delete(i);
        grid.setBurning(x, y, false);
        grid.setTerrain(x, y, 'burnt');
      }
    }
  }
}
