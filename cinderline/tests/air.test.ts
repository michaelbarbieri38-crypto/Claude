import { describe, expect, it } from 'vitest';
import mapJson from '../data/maps/crossing.json';
import terrainJson from '../data/terrain.json';
import unitsJson from '../data/units.json';
import weaponsJson from '../data/weapons.json';
import { parseMap, parseTerrain, parseUnits, parseWeapons } from '../src/sim/data';
import { TICK_RATE, World, type Unit } from '../src/sim/world';

/** The real map with nobody on it, so each test places what it needs. */
function make(): World {
  const w = new World(parseMap(mapJson), parseTerrain(terrainJson), parseUnits(unitsJson), parseWeapons(weaponsJson));
  w.units.clear();
  w.squads.clear();
  w.vision.reset();
  return w;
}

const run = (w: World, seconds: number) => {
  for (let i = 0; i < seconds * TICK_RATE; i++) w.step();
};
const one = (w: World, type: string, x: number, y: number, team = 0): Unit => w.squadUnits(w.spawn(type, { x, y }, team).id)[0];
const gap = (u: Unit, x: number, y: number) => Math.hypot(u.x - x, u.y - y);

/** A stocked pad near the player's base. */
function pad(w: World, x = 30, y = 72, team = 0) {
  const id = w.destruction.add('base', [w.grid.index(x, y)], 300);
  const b = { id, team, kind: 'pad' as const, x, y, w: 3, h: 3, ammo: 200, fuel: 100 };
  w.economy.bases.set(id, b);
  return b;
}

describe('flight', () => {
  it('goes straight over buildings and water', () => {
    const w = make();
    const u = one(w, 'gunship', 40, 80);
    w.orderMove([u.squadId], { x: 40, y: 20 });
    run(w, 8);
    expect(u.x).toBeCloseTo(40, 0);
    expect(u.y).toBeLessThan(48);
    run(w, 10);
    expect(gap(u, 40, 20)).toBeLessThan(0.5);
  });

  it('is left alone by ground explosions, and is destroyed outright', () => {
    const w = make();
    const u = one(w, 'gunship', 40, 60);
    w.hurt(u, 100);
    expect(u.hp).toBe(160);
    w.hurt(u, 500);
    expect(w.units.has(u.id)).toBe(false);
  });

  it('flies to a pad when low, fills up and goes back', () => {
    const w = make();
    const p = pad(w);
    const u = one(w, 'gunship', 40, 60);
    u.ammo = 0;
    run(w, 6);
    expect(u.refit).not.toBeNull();
    run(w, 20);
    expect(u.ammo).toBe(80);
    expect(p.ammo).toBeLessThan(200);
    expect(u.refit).toBeNull();
    run(w, 10);
    expect(gap(u, 40, 60)).toBeLessThan(1);
  });

  it('waits at HQ, dry, with no pad, and goes once one is stocked', () => {
    const w = make();
    const u = one(w, 'gunship', 40, 60);
    u.ammo = 0;
    run(w, 30);
    const hq = w.economy.hq(0)!;
    expect(gap(u, hq.x + hq.w / 2, hq.y + hq.h / 2)).toBeLessThan(2);
    expect(u.ammo).toBe(0);
    pad(w);
    run(w, 30);
    expect(u.ammo).toBe(80);
  });

  it('glides slowly on an empty tank', () => {
    const w = make();
    w.economy.bases.delete(w.economy.hq(0)!.id);
    const u = one(w, 'drone', 40, 60);
    u.fuel = 0;
    w.orderMove([u.squadId], { x: 10, y: 60 });
    run(w, 2);
    expect(40 - u.x).toBeGreaterThan(3);
    expect(40 - u.x).toBeLessThan(6);
  });

  it('serves one aircraft at a time on a pad', () => {
    const w = make();
    pad(w);
    const a = one(w, 'gunship', 31, 73);
    const b = one(w, 'gunship', 32, 73);
    a.ammo = b.ammo = 0;
    run(w, 4);
    expect(a.ammo).toBeGreaterThan(20);
    expect(b.ammo).toBe(0);
  });

  it('takes a move order given to a mixed group', () => {
    const w = make();
    const air = one(w, 'drone', 40, 60);
    const foot = one(w, 'rifle_squad', 40, 62);
    w.orderMove([air.squadId, foot.squadId], { x: 30, y: 60 });
    run(w, 8);
    expect(gap(air, 30, 60)).toBeLessThan(3);
    expect(gap(foot, 30, 60)).toBeLessThan(4);
  });
});

describe('anti-air', () => {
  it('lets a missile team shoot down an aircraft, which it cannot shoot back at from the ground', () => {
    const w = make();
    const g = one(w, 'gunship', 40, 60, 1);
    w.spawn('missile_team', { x: 40, y: 68 }, 0);
    run(w, 30);
    expect(w.units.has(g.id)).toBe(false);
  });

  it('keeps cannon and rockets off aircraft, and does not send them chasing one', () => {
    const w = make();
    const g = one(w, 'gunship', 40, 60, 1);
    const tank = w.spawn('battle_tank', { x: 40, y: 80 }, 0);
    w.orderAttack([tank.id], g.squadId);
    expect(w.squads.get(tank.id)!.attack).toBeNull();
    run(w, 5);
    expect(g.hp).toBe(260);
  });

  it('has a turret that shoots only aircraft', () => {
    const w = make();
    const id = w.destruction.add('base', [w.grid.index(30, 72)], 400);
    w.economy.bases.set(id, { id, team: 0, kind: 'turret', x: 30, y: 72, w: 2, h: 2, ammo: 0, fuel: 0 });
    const g = one(w, 'drone', 31, 66, 1);
    const foot = one(w, 'rifle_squad', 36, 72, 1);
    run(w, 20);
    expect(w.units.has(g.id)).toBe(false);
    expect(foot.hp).toBe(60);
  });

  it('hides a distant aircraft in the fog and shows a near one', () => {
    const w = make();
    const far = one(w, 'drone', 40, 10, 1);
    const near = one(w, 'drone', 40, 66, 1);
    w.spawn('rifle_squad', { x: 40, y: 72 }, 0);
    run(w, 1);
    expect(w.vision.sees(0, far)).toBe(false);
    expect(w.vision.sees(0, near)).toBe(true);
  });

  it('lets a gunship hit a tank', () => {
    const w = make();
    const tank = one(w, 'battle_tank', 40, 60, 1);
    w.spawn('gunship', { x: 40, y: 66 }, 0);
    run(w, 15);
    expect(tank.hp).toBeLessThan(520);
  });
});
