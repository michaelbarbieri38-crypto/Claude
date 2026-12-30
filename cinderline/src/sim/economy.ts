/** Stocks, bases, the armory, buying and placing. Trucks are in logistics.ts. */
import { DEPOSIT_SIZE, type BaseKind, type EconomyDef, type MapDef } from './data';
import { openNear } from './formation';
import type { Point } from './pathfinding';
import { DT, type World } from './world';

export interface Base {
  /** The same as its structure id, so a collapse finds it. */
  id: number;
  team: number;
  kind: BaseKind;
  x: number;
  y: number;
  w: number;
  h: number;
  /** What a cache holds. The HQ draws on the team's stock instead. */
  ammo: number;
  fuel: number;
}

export interface Stock {
  alloy: number;
  fuel: number;
  ammo: number;
  queue: { type: string; left: number }[];
}

export interface Placement {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Why it cannot go here, or null. */
  reason: string | null;
}

export const centreOf = (b: { x: number; y: number; w: number; h: number }): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

/** Distance from a point to the nearest edge of a footprint. */
export function distanceTo(b: Base, p: Point): number {
  return Math.hypot(Math.max(b.x - p.x, 0, p.x - b.x - b.w), Math.max(b.y - p.y, 0, p.y - b.y - b.h));
}

export class Economy {
  teams: Stock[] = [];
  readonly bases = new Map<number, Base>();
  /** Teams that started with an HQ; only they can run short. */
  private headquartered = [false, false];

  constructor(
    private world: World,
    private map: MapDef,
    readonly def: EconomyDef,
  ) {
    this.reset();
  }

  /** Call after the grid and the structures are back to the start. */
  reset(): void {
    this.teams = [0, 1].map(() => ({ ...this.def.start, queue: [] }));
    this.bases.clear();
    this.headquartered = [false, false];
    for (const b of this.map.bases ?? []) {
      const base = this.register(b.team, b.kind, b.x, b.y);
      // The caches a battle starts with are already stocked.
      if (b.kind === 'cache') {
        base.ammo = this.def.truck.cacheAmmo;
        base.fuel = this.def.truck.cacheFuel;
      }
      if (b.kind === 'hq') this.headquartered[b.team] = true;
    }
  }

  private register(team: number, kind: BaseKind, x: number, y: number): Base {
    const { grid, destruction } = this.world;
    const { w, h, hp } = this.def.bases[kind];
    const tiles: number[] = [];
    for (let ty = y; ty < y + h; ty++) for (let tx = x; tx < x + w; tx++) tiles.push(grid.index(tx, ty));
    const id = destruction.add('base', tiles, hp);
    const base: Base = { id, team, kind, x, y, w, h, ammo: 0, fuel: 0 };
    this.bases.set(id, base);
    return base;
  }

  /** True when the map gives both sides an HQ, so headquarters decide the battle. */
  get contested(): boolean {
    return this.headquartered[0] && this.headquartered[1];
  }

  supplied(team: number): boolean {
    return this.world.supplied && this.headquartered[team];
  }

  hq(team: number): Base | undefined {
    for (const b of this.bases.values()) if (b.team === team && b.kind === 'hq') return b;
    return undefined;
  }

  /** A team's mines, pumps, caches and pads, the places trucks serve, oldest first. */
  sites(team: number): Base[] {
    return [...this.bases.values()].filter((b) => b.team === team && b.kind !== 'hq' && b.kind !== 'turret');
  }

  /** Where a truck pulls up: the open ground closest to the building. */
  dock(b: Base): Point {
    return openNear(this.world.grid, centreOf(b), 'vehicle') ?? centreOf(b);
  }

  /** The base standing on a tile, if any. */
  baseAt(x: number, y: number): Base | undefined {
    return this.bases.get(this.world.destruction.structureAt(Math.floor(x), Math.floor(y)));
  }

  collapsed(id: number): void {
    const base = this.bases.get(id);
    if (!base) return;
    this.bases.delete(id);
    if (base.kind === 'hq') this.teams[base.team].queue = [];
  }

  /** Living units of a team, plus those still being built. */
  count(team: number): { soldiers: number; vehicles: number; trucks: number; aircraft: number } {
    const out = { soldiers: 0, vehicles: 0, trucks: 0, aircraft: 0 };
    const add = (type: string, n: number) => {
      const def = this.world.unitDef(type);
      if (def.kind === 'air') out.aircraft += n;
      else if (!def.weapon) out.trucks += n;
      else if (def.kind === 'vehicle') out.vehicles += n;
      else out.soldiers += n;
    };
    for (const s of this.world.squads.values()) if (s.team === team) add(s.type, s.unitIds.length);
    // Passengers still count toward the army.
    for (const u of this.world.units.values()) if (u.team === team && u.cargo) add(u.cargo.squad.type, u.cargo.units.length);
    for (const q of this.teams[team].queue) add(q.type, this.world.unitDef(q.type).squadSize);
    return out;
  }

  /** Why this unit cannot be ordered right now, or null. */
  refusal(team: number, type: string): string | null {
    const stock = this.teams[team];
    const def = this.world.unitDef(type);
    if (!this.hq(team)) return 'no HQ';
    if (stock.queue.length >= this.def.queueLength) return 'queue full';
    const { caps } = this.def;
    const have = this.count(team);
    if (def.kind === 'air' ? have.aircraft >= caps.aircraft
      : !def.weapon ? have.trucks >= caps.trucks
      : def.kind === 'vehicle' ? have.vehicles >= caps.vehicles
      : have.soldiers + def.squadSize > caps.soldiers) return 'limit reached';
    if (stock.alloy < def.cost.alloy) return 'not enough alloy';
    if (stock.fuel < (def.cost.fuel ?? 0)) return 'not enough fuel';
    return null;
  }

  buy(team: number, type: string): string | null {
    const reason = this.refusal(team, type);
    if (reason) return reason;
    const def = this.world.unitDef(type);
    const stock = this.teams[team];
    stock.alloy -= def.cost.alloy;
    stock.fuel -= def.cost.fuel ?? 0;
    stock.queue.push({ type, left: def.buildSeconds });
    return null;
  }

  /** Whether a team already has as many of these as it may. */
  full(team: number, kind: BaseKind): boolean {
    const { caps } = this.def;
    const cap = kind === 'cache' ? caps.caches : kind === 'pad' ? caps.pads : kind === 'turret' ? caps.turrets : Infinity;
    return [...this.bases.values()].filter((b) => b.team === team && b.kind === kind).length >= cap;
  }

  /** The footprint a building would take with the pointer at `at`, and what is wrong with it. */
  canPlace(team: number, kind: Exclude<BaseKind, 'hq'>, at: Point): Placement {
    const { grid } = this.world;
    const spec = this.def.bases[kind];
    const { w, h } = spec;
    let x = Math.round(at.x - w / 2);
    let y = Math.round(at.y - h / 2);
    const no = (reason: string) => ({ x, y, w, h, reason });
    // Caches, pads and turrets go on any open ground; mines and pumps need their deposit.
    const open = kind === 'cache' || kind === 'pad' || kind === 'turret';
    if (!open) {
      const wanted = kind === 'mine' ? 'alloy' : 'fuel';
      const deposit = (this.map.deposits ?? []).find(
        (d) => d.kind === wanted && at.x >= d.x && at.y >= d.y && at.x < d.x + DEPOSIT_SIZE && at.y < d.y + DEPOSIT_SIZE,
      );
      if (!deposit) return no(kind === 'mine' ? 'needs an alloy deposit' : 'needs a fuel deposit');
      ({ x, y } = deposit);
    }
    if (!this.hq(team)) return no('no HQ');
    if (this.teams[team].alloy < spec.cost) return no('not enough alloy');
    if (this.full(team, kind)) return no('limit reached');

    if (this.world.capture.covers(x, y, w, h)) return no('on a capture point');

    // These keep a clear ring round them, so it never pinches a road shut.
    const margin = open ? 1 : 0;
    for (let ty = y - margin; ty < y + h + margin; ty++) {
      for (let tx = x - margin; tx < x + w + margin; tx++) {
        if (!grid.inBounds(tx, ty)) return no('off the map');
        if (grid.obstacle(tx, ty) !== 'none') return no('blocked');
        const terrain = grid.terrain(tx, ty);
        const inside = tx >= x && ty >= y && tx < x + w && ty < y + h;
        if (terrain === 'water' || terrain === 'ford' || terrain === 'bridge') return no('too close to water');
        if (margin && terrain === 'road') return no('too close to the road');
        if (!inside) continue;
        if (grid.burning(tx, ty)) return no('on fire');
        if (terrain !== 'grass' && terrain !== 'burnt' && terrain !== 'crater') return no('needs open ground');
        if (grid.level(tx, ty) !== grid.level(x, y)) return no('ground is not flat');
      }
    }
    if (open && (this.map.deposits ?? []).some(
      (d) => x < d.x + DEPOSIT_SIZE && x + w > d.x && y < d.y + DEPOSIT_SIZE && y + h > d.y,
    )) return no('on a deposit');

    const centre = centreOf({ x, y, w, h });
    let seen = false;
    for (const u of this.world.units.values()) {
      if (u.x >= x - u.def.radius && u.x < x + w + u.def.radius && u.y >= y - u.def.radius && u.y < y + h + u.def.radius) return no('units in the way');
      seen ||= u.team === team && !u.down && Math.hypot(u.x - centre.x, u.y - centre.y) <= this.def.placeSight;
    }
    return seen ? { x, y, w, h, reason: null } : no('no friendly unit nearby');
  }

  place(team: number, kind: Exclude<BaseKind, 'hq'>, at: Point): string | null {
    const spot = this.canPlace(team, kind, at);
    if (spot.reason) return spot.reason;
    const { grid } = this.world;
    this.teams[team].alloy -= this.def.bases[kind].cost;
    for (let y = spot.y; y < spot.y + spot.h; y++) for (let x = spot.x; x < spot.x + spot.w; x++) grid.setObstacle(x, y, 'building');
    this.register(team, kind, spot.x, spot.y);
    // Every new site comes with a truck, while there is room for one.
    if (this.count(team).trucks < this.def.caps.trucks) this.arrive(team, 'truck');
    return null;
  }

  /** Puts a new squad on the map beside the HQ. */
  private arrive(team: number, type: string): void {
    const hq = this.hq(team);
    if (hq) this.world.spawn(type, this.dock(hq), team);
  }

  step(): void {
    const { armory, hqAlloyPerSecond } = this.def;
    for (let team = 0; team < 2; team++) {
      if (!this.supplied(team) || !this.hq(team)) continue;
      const stock = this.teams[team];
      stock.alloy += hqAlloyPerSecond * DT;
      const rounds = Math.max(0, Math.min(
        armory.ammoPerSecond * DT,
        armory.ammoCeiling - stock.ammo,
        (stock.alloy - armory.alloyFloor) * armory.ammoPerAlloy,
      ));
      stock.ammo += rounds;
      stock.alloy -= rounds / armory.ammoPerAlloy;
      const next = stock.queue[0];
      if (next && (next.left -= DT) <= 0) {
        stock.queue.shift();
        this.arrive(team, next.type);
      }
    }
  }
}
