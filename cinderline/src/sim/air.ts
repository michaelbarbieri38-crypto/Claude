/** Aircraft going home to refill, and the turrets that shoot at them. */
import airJson from '../../data/air.json';
import { blast, damage } from './combat';
import { parseAir, type AirDef } from './data';
import { findSlots, openNear } from './formation';
import type { Base } from './economy';
import type { Point } from './pathfinding';
import { DT, TICK_RATE, type Squad, type Unit, type World } from './world';

/** An aircraft turns for a pad when this little of its tank is left. */
const LOW_FUEL = 0.3;
/** Speed left to an aircraft with a dry tank. */
export const GLIDE = 0.35;
/** Seconds on a pad to fill up from empty. */
const REFILL_SECONDS = 8;
const OVER = 1.2;

const centre = (b: Base): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** A squad riding in a transport: off the map until it is set down. */
export interface Cargo {
  squad: Squad;
  units: Unit[];
}

export interface Sweep {
  team: number;
  x: number;
  y: number;
  radius: number;
  until: number;
}

export class Air {
  readonly def: AirDef = parseAir(airJson);
  /** Fog lifted by drone sweeps, while it lasts. */
  sweeps: Sweep[] = [];
  /** Tick each turret may fire again. */
  private ready = new Map<number, number>();

  constructor(private world: World) {}

  reset(): void {
    this.ready.clear();
    this.sweeps = [];
  }

  step(): void {
    this.sweeps = this.sweeps.filter((s) => s.until > this.world.tick);
    this.errands();
    this.refit();
    this.turrets();
  }

  /** Sends a drone to lift the fog over a spot. Returns why not, or null. */
  sweep(squadId: number, at: Point): string | null {
    const squad = this.world.squads.get(squadId);
    if (!squad || squad.type !== 'drone') return 'needs a drone';
    const { economy } = this.world;
    if (economy.supplied(squad.team) && economy.teams[squad.team].fuel < this.def.sweep.fuel) return 'not enough fuel';
    const to = this.inside(at);
    this.world.orderMove([squadId], to);
    for (const u of this.world.squadUnits(squadId)) u.errand = { kind: 'sweep', at: to };
    return null;
  }

  private inside(at: Point): Point {
    const { width, height } = this.world.grid;
    return { x: Math.max(0.5, Math.min(width - 0.5, at.x)), y: Math.max(0.5, Math.min(height - 0.5, at.y)) };
  }

  /** Sends a transport to pick up one of these squads, or the nearest one. Returns why not, or null. */
  load(transportId: number, squadIds: number[] = [], ask = false): string | null {
    const { world } = this;
    const ship = world.squadUnits(transportId)[0];
    if (!ship?.def.carrier) return 'needs a transport';
    if (ship.cargo) return 'already full';
    const free = (s: Squad) => s.team === ship.team && s.def.kind === 'infantry' && !s.broken &&
      world.squadUnits(s.id).every((u) => u.inside === null) && world.squadUnits(s.id).some((u) => !u.down);
    const chosen = squadIds.map((id) => world.squads.get(id)).find((s) => s && free(s));
    const near = chosen ?? [...world.squads.values()]
      .filter((s) => free(s) && gap(world.squadCentre(s.id), ship) <= this.def.boardReach)
      .sort((a, b) => gap(world.squadCentre(a.id), ship) - gap(world.squadCentre(b.id), ship))[0];
    if (!near) return 'no soldiers near';
    if (ask) return null;
    world.orderStop([near.id]);
    world.orderMove([transportId], world.squadCentre(near.id));
    ship.errand = { kind: 'load', squad: near.id };
    return null;
  }

  /** Sets the passengers down where the transport is. Returns why not, or null. */
  unload(transportId: number, ask = false): string | null {
    const { world } = this;
    const ship = world.squadUnits(transportId)[0];
    if (!ship?.cargo) return 'nobody aboard';
    const open = openNear(world.grid, ship, 'infantry');
    if (!open || gap(open, ship) > 2) return 'cannot land here';
    const region = world.grid.regionAt(open.x, open.y, 'infantry');
    const { squad, units } = ship.cargo;
    const slots = findSlots(world.grid, open, units.length, squad.def.radius * 2, region, 'infantry', []);
    if (slots.length < units.length) return 'cannot land here';
    if (ask) return null;
    units.forEach((u, i) => {
      Object.assign(u, { x: slots[i].x, y: slots[i].y, px: slots[i].x, py: slots[i].y, home: slots[i], carriedBy: null, rescue: null, targetId: null, threat: null });
      world.units.set(u.id, u);
    });
    world.squads.set(squad.id, squad);
    ship.cargo = null;
    return null;
  }

  private board(ship: Unit, squadId: number): void {
    const { world } = this;
    const squad = world.squads.get(squadId);
    if (!squad || ship.cargo) return;
    const units = world.squadUnits(squadId);
    for (const u of units) {
      world.halt(u);
      u.fireAt = null;
      u.moving = false;
      world.units.delete(u.id);
    }
    world.squads.delete(squadId);
    squad.attack = null;
    squad.jobs = [];
    squad.entering = null;
    squad.overwatch = false;
    ship.cargo = { squad, units };
  }

  /** Flights with a job at the end: bombing, sweeping and picking up. */
  private errands(): void {
    const { world } = this;
    for (const u of world.units.values()) {
      if (u.def.kind !== 'air' || u.refit) continue;
      if (u.def.bomber) this.bomb(u);
      const errand = u.errand;
      if (!errand) continue;
      if (errand.kind === 'sweep') {
        if (gap(u, errand.at) > OVER) continue;
        u.errand = null;
        const { economy } = world;
        const { fuel, radius, seconds } = this.def.sweep;
        if (economy.supplied(u.team)) {
          if (economy.teams[u.team].fuel < fuel) continue;
          economy.teams[u.team].fuel -= fuel;
        }
        this.sweeps.push({ team: u.team, x: errand.at.x, y: errand.at.y, radius, until: world.tick + seconds * TICK_RATE });
      } else {
        const squad = world.squads.get(errand.squad);
        if (!squad) {
          u.errand = null;
          continue;
        }
        const at = world.squadCentre(squad.id);
        if (gap(u, at) <= OVER) {
          u.errand = null;
          world.halt(u);
          this.board(u, squad.id);
        } else if (!u.goal || gap(u.goal, at) > 1) world.walkTo(u, at);
      }
    }
  }

  /** A bomber flies to its target and lets everything go at once. */
  private bomb(u: Unit): void {
    const { world } = this;
    const aim = u.fireAt;
    if (!aim || u.ammo < 1 || u.fuel <= 0) return;
    if (gap(u, aim) > world.weaponOf(u).range) {
      if (!u.goal || gap(u.goal, aim) > 0.5) world.walkTo(u, aim);
      return;
    }
    const w = world.weaponOf(u);
    u.ammo--;
    u.fireAt = null;
    world.halt(u);
    world.emit({ type: 'burst', at: { x: aim.x, y: aim.y }, radius: w.splash });
    blast(world, aim, w, world.squads.get(u.squadId));
    // Home to rearm, and afterwards to where it was waiting, not back over the target.
    if (u.ammo < 1 && world.units.has(u.id)) u.refit = { back: { ...u.home } };
  }

  private needsAmmo(u: Unit): boolean {
    return u.def.ammo !== undefined && u.ammo < u.def.ammo;
  }

  /** The nearest pad holding what this aircraft is short of. */
  private padFor(u: Unit): Base | undefined {
    let best: Base | undefined;
    for (const b of this.world.economy.bases.values()) {
      if (b.team !== u.team || b.kind !== 'pad') continue;
      const useful = (u.fuel < u.def.tank! && b.fuel > 0.01) || (this.needsAmmo(u) && b.ammo > 0.01);
      if (useful && (!best || gap(centre(b), u) < gap(centre(best), u))) best = b;
    }
    return best;
  }

  private refit(): void {
    const { world } = this;
    // A pad refills one aircraft at a time; the others wait their turn.
    const taken = new Set<number>();
    for (const u of world.units.values()) {
      if (u.def.kind !== 'air' || !world.economy.supplied(u.team)) continue;
      const tank = u.def.tank!;
      if (!u.refit) {
        if (u.fuel >= tank * LOW_FUEL && !(u.def.weapon && u.ammo < 1)) continue;
        u.refit = { back: (!u.def.bomber && u.goal) || { x: u.x, y: u.y } };
      }
      const pad = this.padFor(u);
      const hq = world.economy.hq(u.team);
      // With no stocked pad it waits over the HQ, landed, until there is one.
      const home = pad ? centre(pad) : hq ? centre(hq) : null;
      if (!home) continue;
      if (gap(u, home) > OVER) {
        if (!u.goal || gap(u.goal, home) > 0.1) world.walkTo(u, home);
        continue;
      }
      world.halt(u);
      if (!pad || taken.has(pad.id)) continue;
      taken.add(pad.id);
      this.fill(u, pad);
      if (u.fuel >= tank - 0.01 && !this.needsAmmo(u)) {
        const { back } = u.refit;
        u.refit = null;
        world.walkTo(u, back);
      }
    }
  }

  private fill(u: Unit, pad: Base): void {
    const tank = u.def.tank!;
    const perTank = this.world.economy.def.supply.fuelPerTank;
    const fuel = Math.min(tank - u.fuel, (tank * DT) / REFILL_SECONDS, (pad.fuel / perTank) * tank);
    u.fuel += fuel;
    pad.fuel -= (fuel / tank) * perTank;
    if (!this.needsAmmo(u)) return;
    const rounds = u.def.ammo!;
    const cost = this.world.weaponOf(u).roundCost;
    const add = Math.min(rounds - u.ammo, (rounds * DT) / REFILL_SECONDS, pad.ammo / cost);
    u.ammo += add;
    pad.ammo -= add * cost;
    if (u.ammo % 1 > 0.999) u.ammo = Math.ceil(u.ammo);
  }

  private turrets(): void {
    const { world } = this;
    const gun = world.weapons.sam;
    for (const b of world.economy.bases.values()) {
      if (b.kind !== 'turret' || world.tick < (this.ready.get(b.id) ?? 0)) continue;
      const at = centre(b);
      let target: Unit | null = null;
      for (const u of world.units.values()) {
        if (u.def.kind !== 'air' || u.team === b.team || gap(u, at) > gun.range || !world.vision.sees(b.team, u)) continue;
        if (!target || gap(u, at) < gap(target, at)) target = u;
      }
      if (!target) continue;
      this.ready.set(b.id, world.tick + Math.round(gun.cooldown * TICK_RATE));
      const hit = world.rng() < gun.accuracy;
      world.emit({ type: 'shot', from: at, to: { x: target.x, y: target.y }, splash: 0, heavy: true, skyTo: true });
      if (hit) damage(world, target, gun.damage * gun.vsAir);
    }
  }
}
