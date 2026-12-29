import { describe, expect, it } from 'vitest';
import terrainJson from '../data/terrain.json';
import unitsJson from '../data/units.json';
import weaponsJson from '../data/weapons.json';
import { lineOfSight, PINNED, suppress } from '../src/sim/combat';
import { parseTerrain, parseUnits, parseWeapons, type MapDef } from '../src/sim/data';
import { TICK_RATE, World } from '../src/sim/world';

const units = parseUnits(unitsJson);
const terrain = parseTerrain(terrainJson);
/** Nobody here can hurt anyone, so only what a test does happens. */
const blanks = parseWeapons(Object.fromEntries(Object.entries(weaponsJson).map(([k, w]) => [k, { ...w, accuracy: 0, suppression: 0 }])));

function arena(spawns: MapDef['spawns'], guns = blanks, features: MapDef['features'] = []): World {
  return new World({ name: 't', width: 60, height: 60, seed: 3, features, spawns }, terrain, units, guns);
}

function run(w: World, seconds: number, each?: () => void) {
  for (let i = 0; i < seconds * TICK_RATE; i++) {
    each?.();
    w.step();
  }
}

const squads = (w: World, t = 0) => [...w.squads.values()].filter((s) => s.team === t);
const men = (w: World, t = 0) => [...w.units.values()].filter((u) => u.team === t);
const rifles: MapDef['spawns'] = [{ unit: 'rifle_squad', x: 30, y: 30 }];

describe('pinned', () => {
  it('stays flat until the fire has properly eased', () => {
    const w = arena(rifles);
    w.orderMove([squads(w)[0].id], { x: 30, y: 10 });
    for (const u of men(w)) suppress(u, 1, { x: 30, y: 5 });
    const y = men(w)[0].y;
    run(w, 2);
    const u = men(w)[0];
    expect(u.suppression).toBeLessThan(PINNED);
    expect(u.pinned).toBe(true);
    expect(u.y).toBe(y);
    run(w, 3);
    expect(u.pinned).toBe(false);
    expect(u.y).toBeLessThan(y);
  });

  it('still gets out of the flames', () => {
    const w = arena(rifles, blanks, [{ type: 'forest', x: 30, y: 30, r: 2, density: 1 }]);
    const u = men(w)[0];
    u.pinned = true;
    u.suppression = 1;
    w.destruction.ignite(Math.floor(u.x), Math.floor(u.y));
    expect(w.grid.burning(Math.floor(u.x), Math.floor(u.y))).toBe(true);
    run(w, 4);
    expect(w.grid.burning(Math.floor(u.x), Math.floor(u.y))).toBe(false);
  });
});

describe('morale', () => {
  it('breaks a squad after heavy losses, and it rallies once left alone', () => {
    const w = arena(rifles);
    const squad = squads(w)[0];
    for (const u of men(w).slice(0, 3)) w.remove(u);
    expect(squad.morale).toBeLessThan(w.tactics.morale.shaken);
    w.remove(men(w)[0]);
    run(w, 0.5);
    expect(squad.broken).toBe(true);
    w.orderMove([squad.id], { x: 5, y: 5 });
    expect(men(w)[0].goal).toBeNull();
    run(w, 14);
    expect(squad.broken).toBe(false);
  });

  it('wears down faster under fire from two sides than from one', () => {
    const after = (second: { x: number; y: number }) => {
      const w = arena(rifles);
      run(w, 2, () => men(w).forEach((u, i) => suppress(u, 0.01, i % 2 ? second : { x: 30, y: 10 })));
      return squads(w)[0].morale;
    };
    expect(after({ x: 30, y: 10 })).toBe(1);
    expect(after({ x: 30, y: 50 })).toBeLessThan(0.8);
  });

  it('runs away from the threat when it breaks', () => {
    const w = arena(rifles);
    const squad = squads(w)[0];
    const threat = { x: 30, y: 18 };
    for (const u of men(w)) suppress(u, 0.1, threat);
    squad.morale = 0.2;
    const before = w.squadCentre(squad.id);
    run(w, 4);
    expect(w.squadCentre(squad.id).y).toBeGreaterThan(before.y + 4);
  });

  it('is nothing to vehicles', () => {
    const w = arena([{ unit: 'battle_tank', x: 30, y: 30 }]);
    run(w, 3, () => men(w).forEach((u) => suppress(u, 1, { x: 30, y: 10 })));
    expect(squads(w)[0].morale).toBe(1);
  });
});

describe('fall back', () => {
  const setup = () => {
    const w = arena(rifles);
    const squad = squads(w)[0];
    const threat = { x: 30.5, y: 18.5 };
    return { w, squad, threat };
  };

  it('does nothing when nobody is shooting', () => {
    const { w, squad } = setup();
    expect(w.canFallBack(squad.id)).toBe(false);
    w.orderFallBack([squad.id]);
    expect(w.smoke.clouds).toHaveLength(0);
  });

  it('throws smoke, unpins and runs back, then needs a rest', () => {
    const { w, squad, threat } = setup();
    for (const u of men(w)) suppress(u, 1, threat);
    const before = w.squadCentre(squad.id);
    expect(lineOfSight(w.grid, threat, before)).toBe(true);
    w.orderFallBack([squad.id]);
    expect(w.smoke.clouds).toHaveLength(1);
    expect(lineOfSight(w.grid, threat, before)).toBe(false);
    expect(men(w).some((u) => u.pinned)).toBe(false);
    run(w, 4);
    expect(w.squadCentre(squad.id).y).toBeGreaterThan(before.y + 4);
    for (const u of men(w)) suppress(u, 1, threat);
    expect(w.canFallBack(squad.id)).toBe(false);
  });

  it('clears with time and on a restart', () => {
    const { w, squad, threat } = setup();
    const here = w.squadCentre(squad.id);
    w.smoke.add({ x: 30, y: 25 }, 3, 2);
    expect(lineOfSight(w.grid, threat, here)).toBe(false);
    run(w, 2.2);
    expect(lineOfSight(w.grid, threat, here)).toBe(true);
    w.smoke.add({ x: 30, y: 25 }, 3, 20);
    w.reset();
    expect(w.smoke.clouds).toHaveLength(0);
    expect(lineOfSight(w.grid, threat, here)).toBe(true);
  });
});
