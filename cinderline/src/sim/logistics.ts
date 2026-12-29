/** Supply trucks: each serves one site, shuttling between it and the HQ. */
import { centreOf, type Base } from './economy';
import { nearestInRegion, openNear } from './formation';
import { findPath, type Point } from './pathfinding';
import { DT, type Unit, type World } from './world';

export const MAX_WAYPOINTS = 4;
/** How long a truck that cannot get through waits before trying again. */
const RETRY_TICKS = 100;

export interface Truck {
  /** The site served, or null. */
  site: number | null;
  phase: 'idle' | 'toLoad' | 'loading' | 'toDrop' | 'unloading';
  timer: number;
  /** Places still to drive to on this leg; the last is the dock itself. */
  stops: Point[];
  /** Whether the drive to the first stop has been ordered. */
  sent: boolean;
  retryAt: number;
  alloy: number;
  fuel: number;
  ammo: number;
}

export class Logistics {
  readonly trucks = new Map<number, Truck>();
  /** Player-chosen points each site's trucks pass through, ordered from the HQ. */
  readonly routes = new Map<number, Point[]>();

  /** The drawn line of one site's route, worked out again only when something changes. */
  private drawn: { key: string; line: Point[] } | null = null;

  constructor(private world: World) {}

  reset(): void {
    this.trucks.clear();
    this.routes.clear();
    this.drawn = null;
  }

  /** Sets the way to a site. Points are moved onto ground a truck can use; none means automatic. */
  setRoute(siteId: number, points: Point[]): void {
    const { grid, economy } = this.world;
    const site = economy.bases.get(siteId);
    const hq = site && economy.hq(site.team);
    if (!site || site.kind === 'hq' || !hq) return;
    const home = economy.dock(hq);
    const region = grid.regionAt(home.x, home.y, 'vehicle');
    const snapped: Point[] = [];
    for (const p of points.slice(0, MAX_WAYPOINTS)) {
      const inside = {
        x: Math.max(0.5, Math.min(grid.width - 0.5, p.x)),
        y: Math.max(0.5, Math.min(grid.height - 0.5, p.y)),
      };
      const open = nearestInRegion(grid, inside, region, 'vehicle') ?? openNear(grid, inside, 'vehicle');
      if (open) snapped.push(open);
    }
    if (snapped.length) this.routes.set(siteId, snapped);
    else this.routes.delete(siteId);
  }

  /**
   * The way a site's trucks drive, from the HQ out. `marking` previews waypoints
   * that are still being chosen.
   */
  routeLine(site: Base, marking?: Point[]): Point[] {
    const { grid, economy } = this.world;
    const hq = economy.hq(site.team);
    if (!hq) return [];
    const via = marking?.length ? marking : this.routes.get(site.id) ?? [];
    const key = `${site.id}:${grid.navVersion}:${via.map((p) => `${p.x},${p.y}`).join(' ')}`;
    if (this.drawn?.key !== key) {
      let from = economy.dock(hq);
      const line = [from];
      for (const stop of [...via, economy.dock(site)]) {
        const leg = findPath(grid, from, stop, 'vehicle');
        // A stop that cannot be reached is skipped, as the trucks will.
        if (!leg?.length) continue;
        line.push(...leg);
        from = leg[leg.length - 1];
      }
      line.push(centreOf(site));
      this.drawn = { key, line };
    }
    return this.drawn.line;
  }

  /** The site with the fewest trucks, the oldest on a tie. */
  private neediest(team: number): Base | undefined {
    const served = new Map<number, number>();
    for (const t of this.trucks.values()) if (t.site !== null) served.set(t.site, (served.get(t.site) ?? 0) + 1);
    return this.world.economy.sites(team).sort((a, b) => (served.get(a.id) ?? 0) - (served.get(b.id) ?? 0))[0];
  }

  private head(t: Truck, phase: 'toLoad' | 'toDrop', end: Base, outbound: boolean | null): void {
    const route = (t.site !== null && outbound !== null && this.routes.get(t.site)) || [];
    t.phase = phase;
    t.stops = [...(outbound ? route : [...route].reverse()), this.world.economy.dock(end)];
    t.sent = false;
    t.retryAt = 0;
  }

  /** Drives toward the next stop; true once the dock is reached. */
  private drive(u: Unit, t: Truck): boolean {
    const next = t.stops[0];
    if (!next) return true;
    const last = t.stops.length === 1;
    if (Math.hypot(u.x - next.x, u.y - next.y) < (last ? 2.2 : 1.5)) {
      t.stops.shift();
      t.sent = false;
      if (last) this.world.halt(u);
      return last;
    }
    if (!t.sent) {
      this.world.approach(u, { x: next.x, y: next.y });
      t.sent = true;
    } else if (!u.goal && !u.needsPath) {
      // Arrived somewhere else: the way was cut.
      if (!last) {
        t.stops.shift();
        t.sent = false;
      } else if (!t.retryAt) t.retryAt = this.world.tick + RETRY_TICKS;
      else if (this.world.tick >= t.retryAt) {
        t.retryAt = 0;
        t.sent = false;
      }
    }
    return false;
  }

  private run(u: Unit, t: Truck): void {
    const { economy } = this.world;
    const hq = economy.hq(u.team);
    if (!hq) return this.world.halt(u);
    const def = economy.def.truck;
    const stock = economy.teams[u.team];
    let site = t.site === null ? undefined : economy.bases.get(t.site);
    const carrying = t.alloy > 0 || t.fuel > 0 || t.ammo > 0;
    if (t.site !== null && !site) {
      // The site is gone: bring the load home.
      this.routes.delete(t.site);
      t.site = null;
      if (carrying) this.head(t, 'toDrop', hq, null);
      else t.phase = 'idle';
    }
    if (t.site === null && !(t.phase === 'toDrop' || t.phase === 'unloading')) {
      site = this.neediest(u.team);
      t.site = site?.id ?? null;
      t.phase = 'idle';
    }
    const supplier = site?.kind === 'cache' || site?.kind === 'pad';

    switch (t.phase) {
      case 'idle':
        if (site) this.head(t, 'toLoad', supplier ? hq : site, !supplier);
        else if (Math.hypot(u.x - economy.dock(hq).x, u.y - economy.dock(hq).y) > 6 && !u.goal) this.head(t, 'toDrop', hq, null);
        break;
      case 'toLoad':
      case 'toDrop':
        if (this.drive(u, t)) {
          t.phase = t.phase === 'toLoad' ? 'loading' : 'unloading';
          t.timer = 0;
        }
        break;
      case 'loading':
        if (!site || (t.timer += DT) < def.loadSeconds) break;
        if (supplier) {
          t.ammo = Math.max(0, Math.min(def.cacheAmmo - site.ammo, stock.ammo));
          t.fuel = Math.max(0, Math.min(def.cacheFuel - site.fuel, stock.fuel));
          // Nothing to take: wait at the HQ.
          if (t.ammo < 1 && t.fuel < 1) {
            t.ammo = t.fuel = 0;
            break;
          }
          stock.ammo -= t.ammo;
          stock.fuel -= t.fuel;
          this.head(t, 'toDrop', site, true);
        } else {
          if (site.kind === 'mine') t.alloy = def.mineLoad;
          else t.fuel = def.pumpLoad;
          this.head(t, 'toDrop', hq, false);
        }
        break;
      case 'unloading':
        if ((t.timer += DT) < def.unloadSeconds) break;
        if (supplier) {
          const ammo = Math.min(t.ammo, def.cacheAmmo - site!.ammo);
          const fuel = Math.min(t.fuel, def.cacheFuel - site!.fuel);
          site!.ammo += ammo;
          site!.fuel += fuel;
          stock.ammo += t.ammo - ammo;
          stock.fuel += t.fuel - fuel;
        } else {
          stock.alloy += t.alloy;
          stock.fuel += t.fuel;
          stock.ammo += t.ammo;
        }
        t.alloy = t.fuel = t.ammo = 0;
        t.phase = 'idle';
        break;
    }
  }

  step(): void {
    for (const id of this.trucks.keys()) if (!this.world.units.has(id)) this.trucks.delete(id);
    for (const u of this.world.units.values()) {
      if (u.def.weapon || u.def.kind === 'air' || !this.world.economy.supplied(u.team)) continue;
      let t = this.trucks.get(u.id);
      if (!t) {
        t = { site: null, phase: 'idle', timer: 0, stops: [], sent: false, retryAt: 0, alloy: 0, fuel: 0, ammo: 0 };
        this.trucks.set(u.id, t);
      }
      this.run(u, t);
    }
  }
}
