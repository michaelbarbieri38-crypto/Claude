import { describe, expect, it } from 'vitest';
import mapJson from '../data/maps/crossing.json';
import terrainJson from '../data/terrain.json';
import unitsJson from '../data/units.json';
import weaponsJson from '../data/weapons.json';
import { reachOf } from '../src/sim/combat';
import { parseMap, parseTerrain, parseUnits, parseWeapons, type MapDef } from '../src/sim/data';
import { TICK_RATE, World } from '../src/sim/world';

const units = parseUnits(unitsJson);
const terrain = parseTerrain(terrainJson);
const weapons = parseWeapons(weaponsJson);

function arena(spawns: MapDef['spawns'], features: MapDef['features'] = [], bases?: MapDef['bases']): World {
  return new World({ name: 't', width: 60, height: 60, seed: 5, features, spawns, bases }, terrain, units, weapons);
}
const hqs: MapDef['bases'] = [{ team: 0, kind: 'hq', x: 2, y: 54 }, { team: 1, kind: 'hq', x: 53, y: 2 }];

function run(w: World, seconds: number, each?: () => void) {
  for (let i = 0; i < seconds * TICK_RATE; i++) {
    each?.();
    w.step();
  }
}

const squads = (w: World, t = 0) => [...w.squads.values()].filter((s) => s.team === t).map((s) => s.id);
const men = (w: World, t = 0) => [...w.units.values()].filter((u) => u.team === t);
const health = (w: World, t: number) => men(w, t).reduce((s, u) => s + u.hp, 0);

describe('high ground', () => {
  const hill: MapDef['features'] = [{ type: 'hill', x: 30, y: 40, r: 5, level: 2 }];

  it('lets a squad shoot farther downhill, but not uphill', () => {
    const w = arena([{ unit: 'rifle_squad', x: 30, y: 40 }, { unit: 'rifle_squad', x: 30, y: 20, team: 1 }], hill);
    const [high] = men(w, 0);
    const [low] = men(w, 1);
    expect(reachOf(w, high, low)).toBe(weapons.rifle.range + 3);
    expect(reachOf(w, low, high)).toBe(weapons.rifle.range);
  });

  it('shoots first at something only the hill can reach', () => {
    const w = arena([{ unit: 'rifle_squad', x: 30, y: 39 }, { unit: 'rifle_squad', x: 30, y: 26, team: 1 }], hill);
    run(w, 6);
    expect(health(w, 1)).toBeLessThan(health(w, 0));
  });
});

describe('overwatch', () => {
  const ambush = () => arena([{ unit: 'rifle_squad', x: 30, y: 40 }, { unit: 'recon_team', x: 30, y: 20, team: 1 }]);

  it('holds fire until an enemy walks into range', () => {
    const w = ambush();
    w.orderOverwatch(squads(w));
    // Standing inside rifle range but past half of it does not set it off.
    for (const u of men(w, 1)) u.y = 31;
    for (const u of men(w, 1)) u.cooldown = 1000;
    run(w, 3);
    expect(w.squads.get(squads(w)[0])!.overwatch).toBe(true);
    expect(health(w, 1)).toBe(150);
    w.orderMove(squads(w, 1), { x: 24, y: 33 });
    run(w, 3);
    expect(w.squads.get(squads(w)[0])!.overwatch).toBe(false);
    expect(health(w, 1)).toBeLessThan(150);
  });

  it('gives way when fired on', () => {
    const w = ambush();
    for (const u of men(w, 1)) u.y = 32;
    w.orderOverwatch(squads(w));
    run(w, 3);
    expect(w.squads.get(squads(w)[0])!.overwatch).toBe(false);
  });

  it('is dropped by any other order', () => {
    const w = ambush();
    const [id] = squads(w);
    w.orderOverwatch([id]);
    w.orderMove([id], { x: 10, y: 50 });
    expect(w.squads.get(id)!.overwatch).toBe(false);
  });
});

describe('strikes', () => {
  const field = (bases = hqs) => arena(
    [{ unit: 'recon_team', x: 30, y: 36 }, { unit: 'rifle_squad', x: 30, y: 20, team: 1 }, { unit: 'recon_team', x: 55, y: 55 }],
    [],
    bases,
  );
  const target = { x: 30, y: 20 };

  it('costs stock, lands after a delay and hurts, then needs to reload', () => {
    const w = field();
    w.economy.teams[0].alloy = 500;
    const before = health(w, 1);
    expect(w.support.call(0, 'mortar', target)).toBeNull();
    expect(w.economy.teams[0].alloy).toBe(420);
    expect(w.support.call(0, 'mortar', target)).toBe('reloading');
    run(w, 3.5);
    expect(health(w, 1)).toBe(before);
    run(w, 4);
    expect(health(w, 1)).toBeLessThan(before);
    expect(w.support.pending).toHaveLength(0);
  });

  it('spends nothing when refused', () => {
    const w = field();
    const stock = w.economy.teams[0];
    expect(w.support.call(0, 'mortar', { x: 5, y: 5 })).toBe('no unit can see it');
    stock.alloy = 10;
    expect(w.support.call(0, 'artillery', target)).toBe('not enough alloy');
    stock.alloy = 500;
    stock.ammo = 0;
    expect(w.support.call(0, 'artillery', target)).toBe('not enough ammo');
    expect(stock.alloy).toBe(500);
    expect(field([]).support.call(0, 'mortar', target)).toBe('no HQ');
  });

  it('survives a shell falling off the map, and clears on a restart', () => {
    const w = field();
    for (const u of men(w, 0)) Object.assign(u, { x: 3, y: 3 });
    expect(w.support.call(0, 'mortar', { x: -5, y: -5 })).toBeNull();
    run(w, 7);
    w.support.call(0, 'artillery', { x: 1, y: 1 });
    w.reset();
    expect(w.support.pending).toHaveLength(0);
    expect(w.support.cooling(0, 'mortar')).toBe(0);
  });

  it('brings down a building with artillery', () => {
    const map = parseMap(mapJson);
    const w = new World({ ...map, spawns: [{ unit: 'recon_team', x: 70, y: 35 }] }, terrain, units, weapons);
    w.economy.teams[0].alloy = 500;
    const id = w.destruction.structureAt(75, 35);
    expect(id).toBeGreaterThanOrEqual(0);
    expect(w.support.call(0, 'artillery', { x: 75.5, y: 35.5 })).toBeNull();
    run(w, 12);
    expect(w.destruction.standing(id)).toBe(false);
  });
});
