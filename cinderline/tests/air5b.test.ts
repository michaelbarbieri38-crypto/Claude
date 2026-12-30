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
const gap = (u: { x: number; y: number }, x: number, y: number) => Math.hypot(u.x - x, u.y - y);

describe('bomber', () => {
  it('drops its load on an attack order, once, and hurts both sides', () => {
    const w = make();
    const b = one(w, 'bomber', 40, 80);
    const foe = w.spawn('rifle_squad', { x: 40, y: 66 }, 1);
    for (const u of w.units.values()) if (u.def.kind === 'infantry') u.ammo = 0;
    w.orderAttack([b.squadId], foe.id);
    run(w, 6);
    expect(b.ammo).toBe(0);
    expect(w.squadUnits(foe.id).filter((u) => !u.down).length).toBeLessThan(3);
    expect(b.fireAt).toBeNull();
  });

  it('knocks down a building it is told to fire on', () => {
    const w = make();
    const b = one(w, 'bomber', 36, 80);
    const hq = w.economy.hq(1)!;
    const before = (w.destruction as unknown as { structures: { hp: number }[] }).structures[hq.id].hp;
    w.orderFireAt([b.squadId], { x: hq.x + 2, y: hq.y + 2 });
    run(w, 20);
    expect((w.destruction as unknown as { structures: { hp: number }[] }).structures[hq.id].hp).toBeLessThan(before);
  });

  it('rearms at a pad and returns to where it waited', () => {
    const w = make();
    const id = w.destruction.add('base', [w.grid.index(30, 72)], 300);
    w.economy.bases.set(id, { id, team: 0, kind: 'pad', x: 30, y: 72, w: 3, h: 3, ammo: 200, fuel: 100 });
    const b = one(w, 'bomber', 40, 80);
    w.orderFireAt([b.squadId], { x: 40, y: 40 });
    run(w, 45);
    expect(b.ammo).toBe(1);
    expect(gap(b, 40, 80)).toBeLessThan(2);
  });

  it('does not bomb on its own', () => {
    const w = make();
    const b = one(w, 'bomber', 40, 66);
    w.spawn('rifle_squad', { x: 40, y: 66 }, 1);
    run(w, 5);
    expect(b.ammo).toBe(1);
  });
});

describe('transport', () => {
  const load = () => {
    const w = make();
    const t = one(w, 'transport', 40, 80);
    const squad = w.spawn('rifle_squad', { x: 40, y: 76 }, 0);
    expect(w.air.load(t.squadId)).toBeNull();
    run(w, 4);
    return { w, t, squad };
  };

  it('picks up a squad, carries it over the river and sets it down', () => {
    const { w, t, squad } = load();
    expect(t.cargo?.squad.id).toBe(squad.id);
    expect(w.squads.has(squad.id)).toBe(false);
    expect(w.economy.count(0).soldiers).toBe(5);
    w.orderMove([t.squadId], { x: 45, y: 48 });
    run(w, 10);
    expect(w.air.unload(t.squadId)).toBeNull();
    expect(w.squadUnits(squad.id)).toHaveLength(5);
    for (const u of w.squadUnits(squad.id)) expect(gap(u, 45, 48)).toBeLessThan(4);
    expect(t.cargo).toBeNull();
  });

  it('will not set soldiers down in deep water', () => {
    const { w, t } = load();
    Object.assign(t, { x: 10, y: 49 });
    expect(w.air.unload(t.squadId)).toBe('cannot land here');
    expect(t.cargo).not.toBeNull();
  });

  it('takes its passengers with it when shot down', () => {
    const { w, t, squad } = load();
    w.hurt(t, 999);
    expect(w.squads.has(squad.id)).toBe(false);
    expect([...w.units.values()].filter((u) => u.team === 0)).toHaveLength(0);
  });

  it('says when there is nobody to take', () => {
    const w = make();
    const t = one(w, 'transport', 40, 80);
    expect(w.air.load(t.squadId)).toBe('no soldiers near');
    expect(w.air.unload(t.squadId)).toBe('nobody aboard');
  });
});

describe('recon sweep', () => {
  it('flies a drone out, lifts the fog for a while and charges fuel', () => {
    const w = make();
    const d = one(w, 'drone', 40, 70);
    const foe = one(w, 'rifle_squad', 56, 12, 1);
    const fuel = w.economy.teams[0].fuel;
    expect(w.air.sweep(d.squadId, { x: 56, y: 20 })).toBeNull();
    run(w, 10);
    expect(w.vision.sees(0, foe)).toBe(true);
    expect(w.economy.teams[0].fuel).toBeLessThan(fuel - 25);
    w.orderMove([d.squadId], { x: 40, y: 80 });
    run(w, 14);
    expect(w.vision.sees(0, foe)).toBe(false);
  });

  it('needs a drone and fuel', () => {
    const w = make();
    const d = one(w, 'drone', 40, 70);
    w.economy.teams[0].fuel = 5;
    expect(w.air.sweep(d.squadId, { x: 56, y: 20 })).toBe('not enough fuel');
    expect(w.air.sweep(one(w, 'gunship', 40, 72).squadId, { x: 56, y: 20 })).toBe('needs a drone');
  });
});
