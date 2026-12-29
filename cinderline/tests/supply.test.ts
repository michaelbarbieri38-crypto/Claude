import { describe, expect, it } from 'vitest';
import mapJson from '../data/maps/crossing.json';
import terrainJson from '../data/terrain.json';
import unitsJson from '../data/units.json';
import weaponsJson from '../data/weapons.json';
import { parseMap, parseTerrain, parseUnits, parseWeapons, type MapDef } from '../src/sim/data';
import { TICK_RATE, World } from '../src/sim/world';

const units = parseUnits(unitsJson);
const terrain = parseTerrain(terrainJson);
const weapons = parseWeapons(weaponsJson);

function field(spawns: MapDef['spawns'], extra: MapDef['bases'] = []): World {
  return new World(
    {
      name: 't', width: 60, height: 60, seed: 1, features: [], spawns,
      bases: [{ team: 0, kind: 'hq', x: 6, y: 48 }, { team: 1, kind: 'hq', x: 48, y: 4 }, ...extra!],
    },
    terrain, units, weapons,
  );
}

function run(w: World, seconds: number, each?: () => void) {
  for (let i = 0; i < seconds * TICK_RATE; i++) {
    w.step();
    each?.();
    w.events.length = 0;
  }
}

const of = (w: World, type: string, team = 0) =>
  [...w.units.values()].filter((u) => u.team === team && w.squads.get(u.squadId)!.type === type);
const foe = { unit: 'rifle_squad', x: 30, y: 22, team: 1 as const };

describe('ammo', () => {
  it('falls silent at zero, keeps its order and fires again after a refill', () => {
    const w = field([{ unit: 'rifle_squad', x: 30, y: 30 }, foe]);
    for (const u of w.units.values()) if (u.team === 0) u.ammo = 0;
    const mine = [...w.squads.values()][0].id;
    const theirs = [...w.squads.values()][1].id;
    w.orderAttack([mine], theirs);
    run(w, 5);
    expect(of(w, 'rifle_squad', 1).every((u) => u.hp === u.def.health)).toBe(true);
    expect(w.squads.get(mine)!.attack).toBe(theirs);
    for (const u of of(w, 'rifle_squad')) u.ammo = 10;
    run(w, 5);
    expect(of(w, 'rifle_squad').some((u) => u.ammo < 10)).toBe(true);
  });

  it('holds a shelling order while empty', () => {
    const w = field([{ unit: 'battle_tank', x: 30, y: 30 }]);
    const [tank] = w.units.values();
    tank.ammo = 0;
    w.orderFireAt([tank.squadId], { x: 50, y: 6 });
    run(w, 3);
    expect(tank.fireAt).not.toBeNull();
    expect(tank.x).toBeCloseTo(30.5, 0);
  });

  it('refills from the HQ and pays for it', () => {
    const w = field([{ unit: 'battle_tank', x: 16, y: 52 }]);
    const [tank] = w.units.values();
    tank.ammo = 0;
    const before = w.economy.teams[0].ammo;
    w.economy.teams[0].alloy = 0;
    run(w, 12);
    expect(tank.ammo).toBe(20);
    expect(before - w.economy.teams[0].ammo).toBeCloseTo(20 * 8, 0);
  });

  it('takes only what a cache holds and keeps it when the cache goes', () => {
    const w = field([{ unit: 'battle_tank', x: 36, y: 33 }], [{ team: 0, kind: 'cache', x: 30, y: 30 }]);
    const [tank] = w.units.values();
    const cache = [...w.economy.bases.values()].find((b) => b.kind === 'cache')!;
    tank.ammo = 0;
    cache.ammo = 24;
    run(w, 10);
    expect(tank.ammo).toBe(3);
    expect(cache.ammo).toBeCloseTo(0, 5);
    for (let i = 0; i < 20; i++) w.destruction.hit({ x: 30.5, y: 30.5 }, weapons.cannon);
    run(w, 2);
    expect(tank.ammo).toBe(3);
  });

  it('takes from the nearer depot that has stock', () => {
    const w = field([{ unit: 'battle_tank', x: 36, y: 33 }], [
      { team: 0, kind: 'cache', x: 33, y: 30 },
      { team: 0, kind: 'cache', x: 40, y: 34 },
    ]);
    const [tank] = w.units.values();
    const [near, far] = [...w.economy.bases.values()].filter((b) => b.kind === 'cache');
    tank.ammo = 0;
    near.ammo = 0;
    far.ammo = 80;
    run(w, 2);
    expect(tank.ammo).toBeGreaterThan(0);
    expect(near.ammo).toBe(0);
    expect(far.ammo).toBeLessThan(80);
  });
});

describe('fuel', () => {
  it('stalls a dry tank where it is, and a cache beside it gets it moving', () => {
    const w = field([{ unit: 'battle_tank', x: 16, y: 20 }], []);
    const [tank] = w.units.values();
    tank.fuel = 3;
    w.orderMove([tank.squadId], { x: 45, y: 20 });
    run(w, 20);
    expect(tank.x).toBeGreaterThan(18);
    expect(tank.x).toBeLessThan(20.5);
    expect(tank.goal).not.toBeNull();
    expect(w.economy.place(0, 'cache', { x: 19, y: 24 })).toBeNull();
    [...w.economy.bases.values()].find((b) => b.kind === 'cache')!.fuel = 100;
    run(w, 30);
    expect(tank.x).toBeGreaterThan(30);
  });

  it('is never burned by soldiers or trucks', () => {
    const w = field([{ unit: 'rifle_squad', x: 16, y: 20 }, { unit: 'truck', x: 20, y: 20 }]);
    w.orderMove([...w.squads.keys()], { x: 40, y: 20 });
    run(w, 5);
    for (const u of w.units.values()) expect(u.fuel).toBe(Infinity);
  });
});

describe('the enemy', () => {
  const tank = { unit: 'battle_tank', x: 14, y: 30, team: 1 as const, attackAfter: 0 };

  it('shells an undefended HQ until the battle is lost', () => {
    const w = field([tank]);
    for (let i = 0; i < 200 * TICK_RATE && w.outcome() === null; i++) w.step();
    // Twenty rounds cannot finish 1500 hit points, so it needs its own supply.
    const [t] = w.units.values();
    expect(t.ammo).toBeLessThan(20);
    for (let i = 0; i < 100 * TICK_RATE && w.outcome() === null; i++) {
      t.ammo = 20;
      w.step();
    }
    expect(w.outcome()).toBe('lost');
  });

  it('stops attacking when it has nothing to fire', () => {
    const w = field([tank]);
    const [t] = w.units.values();
    t.ammo = 0;
    run(w, 10);
    expect(t.x).toBeCloseTo(14.5, 0);
    expect(t.y).toBeCloseTo(30.5, 0);
  });

  it('has a shipped wave that reaches an undefended HQ', () => {
    const map = parseMap(mapJson);
    const w = new World({ ...map, spawns: map.spawns.filter((s) => s.team === 1) }, terrain, units, weapons);
    for (let i = 0; i < 400 * TICK_RATE && w.economy.hq(0); i++) {
      w.step();
      w.events.length = 0;
      // Resupply is not what is on trial here.
      for (const u of w.units.values()) if (u.def.weapon) u.ammo = u.def.ammo!;
    }
    expect(w.outcome()).toBe('lost');
  });
});

describe('the player', () => {
  it('can win on the shipped map with one tank load on the enemy HQ', () => {
    const map = parseMap(mapJson);
    const spawns = [{ unit: 'battle_tank', x: 44, y: 16 }];
    const w = new World({ ...map, spawns }, terrain, units, weapons);
    const [t] = w.units.values();
    const hq = w.economy.hq(1)!;
    w.orderFireAt([t.squadId], { x: hq.x + hq.w / 2, y: hq.y + hq.h / 2 });
    for (let i = 0; i < 120 * TICK_RATE && w.outcome() === null; i++) w.step();
    expect(w.outcome()).toBe('won');
    expect(t.ammo).toBeGreaterThanOrEqual(0);
  });
});

describe('without bases', () => {
  it('nobody ever runs short', () => {
    const w = new World({ name: 't', width: 30, height: 30, seed: 1, features: [], spawns: [{ unit: 'battle_tank', x: 8, y: 8 }] }, terrain, units, weapons);
    const [t] = w.units.values();
    expect([t.ammo, t.fuel]).toEqual([Infinity, Infinity]);
  });
});
