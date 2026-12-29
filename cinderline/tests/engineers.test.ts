import { describe, expect, it } from 'vitest';
import mapJson from '../data/maps/crossing.json';
import terrainJson from '../data/terrain.json';
import unitsJson from '../data/units.json';
import weaponsJson from '../data/weapons.json';
import { protection, reachOf } from '../src/sim/combat';
import { parseMap, parseTerrain, parseUnits, parseWeapons, type MapDef } from '../src/sim/data';
import { TICK_RATE, World } from '../src/sim/world';

const units = parseUnits(unitsJson);
const terrain = parseTerrain(terrainJson);
const weapons = parseWeapons(weaponsJson);

function arena(spawns: MapDef['spawns'] = [{ unit: 'engineer_squad', x: 20, y: 30 }], features: MapDef['features'] = []): World {
  const w = new World({ name: 't', width: 40, height: 40, seed: 7, features, spawns }, terrain, units, weapons);
  w.economy.teams[0].alloy = 1000;
  return w;
}

function run(w: World, seconds: number) {
  for (let i = 0; i < seconds * TICK_RATE; i++) w.step();
}

const squads = (w: World, t = 0) => [...w.squads.values()].filter((s) => s.team === t).map((s) => s.id);
const men = (w: World, t = 0) => [...w.units.values()].filter((u) => u.team === t);
const alloy = (w: World) => Math.round(w.economy.teams[0].alloy);
/** Builds a garrison at (20, 20) and returns its id. */
function building(w: World): number {
  expect(w.engineering.order(0, squads(w), 'garrison', { x: 20, y: 20 })).toBeNull();
  run(w, 40);
  const [g] = w.engineering.garrisons.values();
  return g.id;
}

describe('building', () => {
  it('needs engineers and money, and takes nothing when refused', () => {
    const rifles = arena([{ unit: 'rifle_squad', x: 20, y: 30 }]);
    expect(rifles.engineering.order(0, squads(rifles), 'sandbags', { x: 20, y: 25 })).toBe('needs engineers');
    const w = arena();
    w.economy.teams[0].alloy = 10;
    expect(w.engineering.order(0, squads(w), 'sandbags', { x: 20, y: 25 })).toBe('not enough alloy');
    expect(alloy(w)).toBe(10);
  });

  it('lays sandbags that give heavy cover, only while an engineer is there', () => {
    const w = arena();
    const [id] = squads(w);
    expect(w.engineering.order(0, [id], 'sandbags', { x: 20.5, y: 20.5 })).toBeNull();
    expect(alloy(w)).toBe(975);
    expect(w.grid.terrain(20, 20)).toBe('grass');
    w.orderMove([id], { x: 5, y: 35 });
    run(w, 15);
    expect(w.grid.terrain(20, 20)).toBe('grass');
    // Picking the unfinished job up again costs nothing.
    expect(w.engineering.order(0, [id], 'sandbags', { x: 20.5, y: 20.5 })).toBeNull();
    expect(alloy(w)).toBe(975);
    run(w, 30);
    expect(w.grid.terrain(20, 20)).toBe('sandbags');
    expect(w.coverAt({ x: 20.5, y: 20.5 }, { x: 20.5, y: 5 })).toBe(0.6);
  });

  it('works through a list of jobs', () => {
    const w = arena();
    for (const x of [18.5, 19.5, 20.5]) w.engineering.order(0, squads(w), 'sandbags', { x, y: 25.5 });
    run(w, 40);
    expect(w.engineering.sandbags.size).toBe(3);
  });

  it('will not build on water, on itself or off the map', () => {
    const w = arena(undefined, [{ type: 'river', width: 3, points: [[0, 10], [39, 10]] }]);
    const ask = (x: number, y: number) => w.engineering.order(0, squads(w), 'garrison', { x, y });
    expect(ask(20, 10)).toBe('too close to water');
    expect(ask(0, 0)).toBe('off the map');
    expect(ask(20, 20)).toBeNull();
    expect(ask(20.6, 20.6)).toBeNull();
    expect(alloy(w)).toBe(850);
  });
});

describe('mines', () => {
  it('go off under the enemy and never under their own side', () => {
    const w = arena([{ unit: 'engineer_squad', x: 20, y: 30 }, { unit: 'scout_car', x: 30, y: 6, team: 1 }]);
    const [car] = men(w, 1);
    expect(w.engineering.order(0, squads(w), 'mine', { x: 20.5, y: 20.5 })).toBeNull();
    run(w, 15);
    expect(w.engineering.mines).toHaveLength(1);
    w.orderMove(squads(w), { x: 20.5, y: 20.5 });
    run(w, 5);
    expect(w.engineering.mines).toHaveLength(1);
    w.orderMove(squads(w), { x: 5, y: 35 });
    run(w, 8);
    Object.assign(car, { x: 20.5, y: 20.5 });
    w.step();
    expect(w.engineering.mines).toHaveLength(0);
    expect(w.units.has(car.id)).toBe(false);
  });
});

describe('bridge repair', () => {
  it('puts a fallen bridge back so vehicles can cross again', () => {
    const map = parseMap(mapJson);
    const w = new World({ ...map, spawns: [{ unit: 'engineer_squad', x: 26, y: 56 }] }, terrain, units, weapons);
    w.economy.teams[0].alloy = 500;
    const ask = () => w.engineering.order(0, squads(w), 'repair', { x: 26.5, y: 48.5 });
    expect(ask()).toBe('no fallen bridge there');
    for (let i = 0; i < 10; i++) w.destruction.hit({ x: 26.5, y: 48.5 }, weapons.cannon);
    expect(w.destruction.bridgesDown).toBe(1);
    expect(w.grid.passable(26, 48, 'vehicle')).toBe(false);
    expect(ask()).toBeNull();
    run(w, 60);
    expect(w.destruction.bridgesDown).toBe(0);
    expect(w.grid.terrain(26, 48)).toBe('bridge');
    expect(w.grid.passable(26, 48, 'vehicle')).toBe(true);
  });
});

describe('garrisons', () => {
  it('is entered by one infantry squad, which is then well protected and sees farther', () => {
    const w = arena([{ unit: 'engineer_squad', x: 20, y: 30 }, { unit: 'rifle_squad', x: 26, y: 30 }, { unit: 'battle_tank', x: 8, y: 34 }]);
    const id = building(w);
    const [engineers, rifles, tank] = squads(w);
    expect(w.engineering.enter([tank], id)).toBe('only soldiers fit');
    expect(w.engineering.enter([rifles], id)).toBeNull();
    expect(w.engineering.enter([engineers], id)).toBe('already held');
    run(w, 10);
    const inside = w.squadUnits(rifles);
    expect(inside.every((u) => u.inside === id)).toBe(true);
    expect(protection(w, inside[0], { x: 20, y: 5 })).toBe(0.75);
    expect(reachOf(w, inside[0], { x: 20, y: 5 })).toBe(weapons.rifle.range + 2);
    w.orderMove([rifles], { x: 30, y: 30 });
    expect(w.squadUnits(rifles).every((u) => u.inside === null && w.grid.passable(Math.floor(u.x), Math.floor(u.y), 'infantry'))).toBe(true);
  });

  it('shoots out of the windows and can be shot at', () => {
    const w = arena([{ unit: 'engineer_squad', x: 20, y: 30 }, { unit: 'recon_team', x: 35, y: 3, team: 1 }]);
    const id = building(w);
    w.engineering.enter(squads(w), id);
    run(w, 10);
    for (const u of men(w, 1)) Object.assign(u, { x: 20 + (u.id % 3), y: 12, cooldown: 0 });
    const before = men(w, 1).reduce((s, u) => s + u.hp, 0);
    run(w, 5);
    expect(men(w, 1).reduce((s, u) => s + u.hp, 0)).toBeLessThan(before);
  });

  it('tends the wounded inside', () => {
    const w = arena();
    const id = building(w);
    w.engineering.enter(squads(w), id);
    run(w, 10);
    const [hurt] = men(w);
    w.knockDown(hurt);
    run(w, 10);
    expect(hurt.down).toBe(false);
  });

  it('is not abandoned by a squad that breaks inside', () => {
    const w = arena();
    const id = building(w);
    w.engineering.enter(squads(w), id);
    run(w, 10);
    const squad = w.squads.get(squads(w)[0])!;
    for (const u of men(w)) Object.assign(u, { threat: { x: 20, y: 5 }, threatAge: 0 });
    squad.morale = 0.1;
    run(w, 1);
    expect(squad.broken).toBe(true);
    expect(men(w).every((u) => u.inside === id)).toBe(true);
  });

  it('comes down on whoever is inside', () => {
    const w = arena();
    const id = building(w);
    w.engineering.enter(squads(w), id);
    run(w, 10);
    const healthy = men(w).reduce((s, u) => s + u.hp, 0);
    for (let i = 0; i < 6; i++) w.destruction.hit({ x: 20, y: 20 }, weapons.cannon);
    expect(w.engineering.garrisons.size).toBe(0);
    expect(men(w).every((u) => u.inside === null && w.grid.passable(Math.floor(u.x), Math.floor(u.y), 'infantry'))).toBe(true);
    expect(men(w).reduce((s, u) => s + u.hp, 0)).toBeLessThan(healthy);
  });

  it('is gone after a restart', () => {
    const w = arena();
    building(w);
    w.reset();
    expect(w.engineering.garrisons.size).toBe(0);
    expect(w.engineering.works.size).toBe(0);
    expect(w.grid.obstacle(20, 20)).toBe('none');
  });
});
