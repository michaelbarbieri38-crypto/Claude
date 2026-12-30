/** Fog of war: which tiles each side can see right now. */
import { TERRAIN_IDS } from './data';
import type { Point } from './pathfinding';
import { TICK_RATE, type Unit, type World } from './world';

/** Ticks between looks; the two sides take turns. */
const EVERY = 10;
const EYE = 0.7;
const FOREST_SIGHT = 3.5;

export class Vision {
  /** Off shows everything, for tests and poking around. */
  enabled = true;
  private seen: Uint8Array[];
  /** Enemy aircraft each side has someone close enough to make out. */
  private spotted: Set<number>[] = [new Set(), new Set()];
  /** 1 stops sight dead, 2 is woods that thicken. Rebuilt before each look. */
  private cover: Uint8Array;
  /** Enemy bases the player has laid eyes on. */
  readonly discovered = new Set<number>();
  /** Bumped whenever a side looks again, so the view knows to redraw. */
  version = 0;

  constructor(private world: World) {
    const n = world.grid.width * world.grid.height;
    this.seen = [new Uint8Array(n), new Uint8Array(n)];
    this.cover = new Uint8Array(n);
  }

  reset(): void {
    this.discovered.clear();
    this.look(0);
    this.look(1);
  }

  step(): void {
    const turn = this.world.tick % EVERY;
    if (turn < 2) this.look(turn);
  }

  tile(team: number, at: Point): boolean {
    const { grid } = this.world;
    const x = Math.max(0, Math.min(grid.width - 1, Math.floor(at.x)));
    const y = Math.max(0, Math.min(grid.height - 1, Math.floor(at.y)));
    return !this.enabled || this.seen[team][y * grid.width + x] === 1;
  }

  /** Whether a team knows where this unit is. */
  sees(team: number, u: Unit): boolean {
    if (u.team === team || u.revealedUntil > this.world.tick) return true;
    // Up in the sky there is nothing to hide behind: being in range is enough.
    if (u.def.kind === 'air') return !this.enabled || this.spotted[team].has(u.id);
    return this.tile(team, u);
  }

  reveal(u: Unit): void {
    u.revealedUntil = this.world.tick + this.world.tactics.vision.revealSeconds * TICK_RATE;
  }

  private look(team: number): void {
    const { grid, units, economy, engineering, tactics, capture } = this.world;
    const seen = this.seen[team];
    seen.fill(0);
    const { obstacles, terrain, smokes } = grid.layers;
    const building = 1;
    const forest = TERRAIN_IDS.indexOf('forest');
    for (let i = 0; i < this.cover.length; i++) {
      this.cover[i] = obstacles[i] === building || smokes[i] ? 1 : terrain[i] === forest ? 2 : 0;
    }
    // Soldiers bunched together share a view.
    const done = new Set<string>();
    for (const u of units.values()) {
      if (u.team !== team || u.down) continue;
      if (u.def.kind === 'air') {
        this.overhead(seen, u, u.def.sight);
        continue;
      }
      const lift = u.inside === null ? 0 : tactics.engineering.garrison.lift;
      const key = `${Math.floor(u.x / 2)},${Math.floor(u.y / 2)},${u.def.sight},${lift}`;
      if (done.has(key)) continue;
      done.add(key);
      const house = u.inside === null ? undefined : engineering.garrisons.get(u.inside);
      this.cast(seen, u, u.def.sight + (house ? tactics.engineering.garrison.range : 0), lift, house);
    }
    for (const list of [economy.bases.values(), engineering.garrisons.values()]) {
      for (const b of list) {
        if (b.team === team) this.cast(seen, { x: b.x + b.w / 2, y: b.y + b.h / 2 }, tactics.vision.baseSight, 0, b);
      }
    }
    const towers = capture.points.filter((p) => p.kind === 'tower' && p.owner === team);
    for (const p of towers) this.overhead(seen, p, capture.def.towerSight);
    const sweeps = this.world.air.sweeps.filter((s) => s.team === team);
    for (const s of sweeps) this.overhead(seen, s, s.radius);
    const spotted = this.spotted[team];
    spotted.clear();
    for (const e of units.values()) {
      if (e.team === team || e.def.kind !== 'air') continue;
      const near = (at: Point, far: number) => Math.hypot(e.x - at.x, e.y - at.y) <= far;
      if (
        [...units.values()].some((u) => u.team === team && !u.down && near(u, u.def.sight)) ||
        [...economy.bases.values()].some((b) => b.team === team && near({ x: b.x + b.w / 2, y: b.y + b.h / 2 }, tactics.vision.baseSight)) ||
        towers.some((p) => near(p, capture.def.towerSight)) ||
        sweeps.some((s) => near(s, s.radius))
      ) spotted.add(e.id);
    }
    if (team === 0) {
      for (const b of economy.bases.values()) {
        if (b.team === 0 || this.discovered.has(b.id)) continue;
        for (let y = b.y; y < b.y + b.h; y++) {
          for (let x = b.x; x < b.x + b.w; x++) if (seen[grid.index(x, y)]) this.discovered.add(b.id);
        }
      }
    }
    this.version++;
  }

  /** Looking down from the air: everything in range that is not under smoke. */
  private overhead(seen: Uint8Array, at: Point, radius: number): void {
    const { width, height } = this.world.grid;
    const { smokes } = this.world.grid.layers;
    for (let y = Math.max(0, Math.floor(at.y - radius)); y <= Math.min(height - 1, at.y + radius); y++) {
      for (let x = Math.max(0, Math.floor(at.x - radius)); x <= Math.min(width - 1, at.x + radius); x++) {
        const i = y * width + x;
        if (!smokes[i] && Math.hypot(x + 0.5 - at.x, y + 0.5 - at.y) <= radius) seen[i] = 1;
      }
    }
  }

  /** Looks out from `at` along rays to every point of the circle, stopping at what blocks sight. */
  private cast(seen: Uint8Array, at: Point, radius: number, lift: number, own?: { x: number; y: number; w: number; h: number }): void {
    const { grid, tactics } = this.world;
    const { width, height: rows } = grid;
    const { levels } = grid.layers;
    const { cover } = this;
    const { range, maxRange } = tactics.highGround;
    const ox = Math.max(0, Math.min(width - 1, Math.floor(at.x)));
    const oy = Math.max(0, Math.min(rows - 1, Math.floor(at.y)));
    const height = levels[oy * width + ox];
    for (let y = oy - 1; y <= oy + 1; y++) for (let x = ox - 1; x <= ox + 1; x++) if (grid.inBounds(x, y)) seen[y * width + x] = 1;
    const far = radius + maxRange;
    const rays = Math.ceil(2 * Math.PI * far);
    const step = 0.7;
    for (let r = 0; r < rays; r++) {
      const a = (r / rays) * Math.PI * 2;
      const dx = Math.cos(a) * step;
      const dy = Math.sin(a) * step;
      let px = at.x;
      let py = at.y;
      let peak = 0;
      let woods = 0;
      for (let d = step; d <= far; d += step) {
        px += dx;
        py += dy;
        if (px < 0 || py < 0 || px >= width || py >= rows) break;
        const x = px | 0;
        const y = py | 0;
        if ((x === ox && y === oy) || (own && x >= own.x && y >= own.y && x < own.x + own.w && y < own.y + own.h)) continue;
        const i = y * width + x;
        const level = levels[i];
        // High ground sees farther down, and a crest hides what lies behind and below it.
        if (
          (d <= radius || (level < height && d <= radius + Math.min(maxRange, (height - level) * range))) &&
          peak <= height + EYE + lift + Math.max(0, level - height - lift)
        ) seen[i] = 1;
        if (level > peak) peak = level;
        if (cover[i] === 1) break;
        if (cover[i] === 2 && (woods += step) > FOREST_SIGHT) break;
      }
    }
  }
}
