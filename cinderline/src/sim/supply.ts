/** Units near their HQ or a cache top up ammo and fuel from it. */
import { distanceTo } from './economy';
import { DT, type World } from './world';

const EVERY = 10;

export function updateSupply(world: World): void {
  if (world.tick % EVERY) return;
  const { economy } = world;
  const { radius, refillPerSecond, fuelPerTank } = economy.def.supply;
  const share = refillPerSecond * DT * EVERY;
  for (const u of world.units.values()) {
    // Aircraft only fill up on a pad.
    if (u.down || u.def.kind === 'air' || !economy.supplied(u.team)) continue;
    const { ammo: rounds, tank } = u.def;
    const wantsAmmo = rounds !== undefined && u.ammo < rounds;
    const wantsFuel = tank !== undefined && u.fuel < tank;
    if (!wantsAmmo && !wantsFuel) continue;
    const depots = [...economy.bases.values()]
      .filter((b) => b.team === u.team && (b.kind === 'hq' || b.kind === 'cache') && distanceTo(b, u) <= radius)
      .sort((a, b) => distanceTo(a, u) - distanceTo(b, u))
      .map((b) => (b.kind === 'hq' ? economy.teams[u.team] : b));
    if (wantsAmmo) {
      const cost = world.weaponOf(u).roundCost;
      const depot = depots.find((d) => d.ammo > 0.01);
      if (depot) {
        const add = Math.min(rounds - u.ammo, rounds * share, depot.ammo / cost);
        u.ammo += add;
        depot.ammo -= add * cost;
        // Fractions from a near-empty depot must not leave a magazine a hair short of one round.
        if (u.ammo % 1 > 0.999) u.ammo = Math.ceil(u.ammo);
      }
    }
    if (wantsFuel) {
      const depot = depots.find((d) => d.fuel > 0.01);
      if (depot) {
        const add = Math.min(tank - u.fuel, tank * share, (depot.fuel / fuelPerTank) * tank);
        u.fuel += add;
        depot.fuel -= (add / tank) * fuelPerTank;
      }
    }
  }
}
