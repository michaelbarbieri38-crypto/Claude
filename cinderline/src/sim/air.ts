/** Aircraft going home to refill, and the turrets that shoot at them. */
import { damage } from './combat';
import type { Base } from './economy';
import type { Point } from './pathfinding';
import { DT, TICK_RATE, type Unit, type World } from './world';

/** An aircraft turns for a pad when this little of its tank is left. */
const LOW_FUEL = 0.3;
/** Speed left to an aircraft with a dry tank. */
export const GLIDE = 0.35;
/** Seconds on a pad to fill up from empty. */
const REFILL_SECONDS = 8;
const OVER = 1.2;

const centre = (b: Base): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export class Air {
  /** Tick each turret may fire again. */
  private ready = new Map<number, number>();

  constructor(private world: World) {}

  reset(): void {
    this.ready.clear();
  }

  step(): void {
    this.refit();
    this.turrets();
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
        u.refit = { back: u.goal ?? { x: u.x, y: u.y } };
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
