import { describe, expect, it } from 'vitest';
import destructionJson from '../data/destruction.json';
import terrainJson from '../data/terrain.json';
import unitsJson from '../data/units.json';
import weaponsJson from '../data/weapons.json';
import { coverAt, lineOfSight, PINNED, RUBBLE_COVER } from '../src/sim/combat';
import { parseDestruction, parseTerrain, parseUnits, parseWeapons, type MapDef } from '../src/sim/data';
import { findPath } from '../src/sim/pathfinding';
import { TICK_RATE, World } from '../src/sim/world';

const units = parseUnits(unitsJson);
const terrain = parseTerrain(terrainJson);
const weapons = parseWeapons(weaponsJson);
const { cannon, rocket, rifle } = weapons;

function arena(spawns: MapDef['spawns'], features: MapDef['features'] = [], seed = 1): World {
  return new World({ name: 't', width: 40, height: 40, seed, features, spawns }, terrain, units, weapons);
}

const run = (w: World, seconds: number) => {
  for (let i = 0; i < seconds * TICK_RATE; i++) w.step();
};
const team = (w: World, t: number) => [...w.units.values()].filter((u) => u.team === t);
const squads = (w: World, t = 0) => [...w.squads.values()].filter((s) => s.team === t).map((s) => s.id);
const shell = (w: World, x: number, y: number, times = 1, weapon = cannon) => {
  for (let i = 0; i < times; i++) w.destruction.hit({ x, y }, weapon);
};
const collapses = (w: World) => w.events.filter((e) => e.type === 'collapse').length;
const count = (w: World, id: string) => {
  let n = 0;
  for (let y = 0; y < w.grid.height; y++) for (let x = 0; x < w.grid.width; x++) if (w.grid.terrain(x, y) === id) n++;
  return n;
};

const house: MapDef['features'] = [{ type: 'building', x: 10, y: 18, w: 6, h: 4 }];
/** A river across the middle with a bridge, and a second bridge or a ford if asked for. */
const river: MapDef['features'] = [
  { type: 'river', width: 6, points: [[-2, 20], [42, 20]] },
  { type: 'bridge', x: 10, y: 15, w: 4, h: 10 },
];
const forest: MapDef['features'] = [{ type: 'forest', x: 20, y: 20, r: 8, density: 1 }];
const burning = (w: World) => w.destruction.fires.size;

describe('structures', () => {
  it('collapse once, and one blast damages each structure it reaches once', () => {
    const w = arena([], [{ type: 'wall', x: 10, y: 10, w: 2, h: 1 }]);
    shell(w, 11, 10.5);
    expect(collapses(w)).toBe(2);
    shell(w, 11, 10.5, 3);
    expect(collapses(w)).toBe(2);
  });

  it('take hits at the edge of the map without writing outside it', () => {
    const w = arena([], [{ type: 'wall', x: 0, y: 0, w: 1, h: 1 }]);
    shell(w, 0, 0);
    shell(w, 39.99, 39.99);
    shell(w, -0.7, 40.6);
    expect(w.grid.terrain(0, 0)).toBe('rubble');
    expect(w.grid.terrain(39, 39)).toBe('crater');
  });

  it('open sight and a path as soon as a building falls, and leave rubble cover', () => {
    const w = arena([], house);
    const a = { x: 13, y: 12.5 };
    const b = { x: 13, y: 27.5 };
    expect(lineOfSight(w.grid, a, b)).toBe(false);
    const length = () => findPath(w.grid, a, b, 'infantry')!.reduce((s, p, i, all) => s + Math.hypot(p.x - (all[i - 1] ?? a).x, p.y - (all[i - 1] ?? a).y), 0);
    const around = length();
    shell(w, 12.5, 18.5, 4);
    expect(lineOfSight(w.grid, a, b)).toBe(true);
    expect(length()).toBeLessThan(around);
    expect(coverAt(w.grid, { x: 12.5, y: 20.5 }, { x: 12.5, y: 30 })).toBe(RUBBLE_COVER);
  });

  it('let units through a breached wall and stop it giving cover', () => {
    const w = arena([], [{ type: 'wall', x: 0, y: 20, w: 40, h: 1 }]);
    const from = { x: 20.5, y: 17.5 };
    const to = { x: 20.5, y: 23.5 };
    expect(findPath(w.grid, from, to, 'infantry')).toBeNull();
    expect(coverAt(w.grid, { x: 20.5, y: 21.5 }, from)).toBeGreaterThan(0);
    shell(w, 20.5, 20.5);
    expect(findPath(w.grid, from, to, 'infantry')).not.toBeNull();
    expect(coverAt(w.grid, { x: 20.5, y: 21.5 }, from)).toBe(0);
  });

  it('drop a bridge with everyone on it, wounded and rescuers too', () => {
    const w = arena([{ unit: 'rifle_squad', x: 12, y: 20 }, { unit: 'rifle_squad', x: 30, y: 30 }], river);
    const onIt = team(w, 0).filter((u) => w.grid.terrain(Math.floor(u.x), Math.floor(u.y)) === 'bridge');
    expect(onIt.length).toBeGreaterThan(0);
    w.knockDown(onIt[0]);
    run(w, 1);
    shell(w, 12, 20.5, 6);
    expect(count(w, 'bridge')).toBe(0);
    for (const u of onIt) expect(w.units.has(u.id)).toBe(false);
    for (const u of w.units.values()) {
      if (u.rescue) expect(w.units.has(u.rescue.patient)).toBe(true);
      if (u.carriedBy !== null) expect(w.units.has(u.carriedBy)).toBe(true);
    }
    run(w, 5);
  });

  it('leave shallows that soldiers can wade across and vehicles cannot', () => {
    const w = arena([], river);
    const from = { x: 12, y: 8 };
    const to = { x: 12, y: 32 };
    shell(w, 12, 20.5, 6);
    expect(w.grid.terrain(12, 20)).toBe('ford');
    const path = findPath(w.grid, from, to, 'infantry')!;
    expect(path).not.toBeNull();
    expect(path.every((p) => Math.abs(p.x - 12) < 4)).toBe(true);
    expect(findPath(w.grid, from, to, 'vehicle')).toBeNull();
  });

  it('send vehicles to the other bridge when one falls, never through the ford', () => {
    const two: MapDef['features'] = [...river, { type: 'bridge', x: 30, y: 15, w: 4, h: 10 }, { type: 'ford', x: 19, y: 15, w: 3, h: 10 }];
    const w = arena([{ unit: 'scout_car', x: 12, y: 33 }], two);
    const car = team(w, 0)[0];
    w.orderMove(squads(w), { x: 12, y: 6 });
    run(w, 1);
    shell(w, 12, 20.5, 6);
    let wet = false;
    for (let i = 0; i < 30 * TICK_RATE; i++) {
      w.step();
      const t = w.grid.terrain(Math.floor(car.x), Math.floor(car.y));
      wet ||= t === 'water' || t === 'ford';
    }
    expect(wet).toBe(false);
    expect(Math.hypot(car.x - 12, car.y - 6)).toBeLessThan(2);
  });

  it('head for the nearest reachable ground when the goal is cut off', () => {
    const w = arena([{ unit: 'scout_car', x: 12, y: 33 }], river);
    w.orderMove(squads(w), { x: 12, y: 6 });
    run(w, 1);
    shell(w, 12, 20.5, 6);
    run(w, 20);
    const car = team(w, 0)[0];
    expect(car.y).toBeGreaterThan(22);
    expect(car.y).toBeLessThan(28);
    expect(car.goal).toBeNull();
  });

  it('keep the ford to infantry', () => {
    const w = arena([], [...river, { type: 'ford', x: 19, y: 15, w: 3, h: 10 }]);
    expect(w.grid.terrain(20, 20)).toBe('ford');
    expect(w.grid.passable(20, 20, 'infantry')).toBe(true);
    expect(w.grid.passable(20, 20, 'vehicle')).toBe(false);
  });

  it('crater open ground once and leave water, ford, rubble and bridges as they are', () => {
    const w = arena([], [...river, { type: 'ford', x: 19, y: 15, w: 3, h: 10 }]);
    shell(w, 5.5, 5.5, 3);
    expect(w.grid.terrain(5, 5)).toBe('crater');
    for (const [x, y] of [[30.5, 20.5], [20.5, 20.5], [11.5, 20.5]]) {
      const before = w.grid.terrain(Math.floor(x), Math.floor(y));
      shell(w, x, y);
      expect(w.grid.terrain(Math.floor(x), Math.floor(y))).toBe(before);
    }
    w.destruction.hit({ x: 8.5, y: 8.5 }, rifle);
    expect(w.grid.terrain(8, 8)).toBe('grass');
  });
});

describe('forest fire', () => {
  const light = (w: World, x = 20, y = 20) => w.destruction.ignite(x, y);

  it('spreads through forest only and burns out to bare ground', () => {
    const w = arena([], [...forest, { type: 'forest', x: 34, y: 6, r: 3, density: 1 }]);
    light(w);
    run(w, 3);
    expect(burning(w)).toBeGreaterThan(1);
    run(w, 300);
    expect(burning(w)).toBe(0);
    expect(count(w, 'burnt')).toBeGreaterThan(20);
    expect(w.grid.terrain(34, 6)).toBe('forest');
  });

  it('is started by shells hitting trees', () => {
    const w = arena([], forest);
    shell(w, 20.5, 20.5, 12, rocket);
    expect(burning(w)).toBeGreaterThan(0);
  });

  it('is walked round by a column already marching', () => {
    const travel = (fire: boolean) => {
      const w = arena([{ unit: 'rifle_squad', x: 20, y: 36 }], forest);
      w.orderMove(squads(w), { x: 20, y: 4 });
      run(w, 1);
      if (fire) for (let x = 17; x <= 23; x++) light(w, x, 20);
      run(w, 8);
      return team(w, 0).reduce((s, u) => s + 36 - u.y, 0) / team(w, 0).length;
    };
    expect(travel(true)).toBeGreaterThan(travel(false) * 0.85);
  });

  it('hurts soldiers in it; the idle and pinned get out, the ordered keep going', () => {
    const w = arena([{ unit: 'rifle_squad', x: 20, y: 20 }], forest);
    const [calm, pinned] = team(w, 0);
    for (const u of [calm, pinned]) light(w, Math.floor(u.x), Math.floor(u.y));
    pinned.suppression = 1;
    run(w, 4.5);
    for (const u of [calm, pinned]) {
      expect(w.units.has(u.id)).toBe(true);
      expect(u.hp).toBeLessThan(u.def.health);
      expect(w.grid.burning(Math.floor(u.x), Math.floor(u.y))).toBe(false);
    }
    expect(PINNED).toBeLessThan(1);

    const m = arena([{ unit: 'rifle_squad', x: 20, y: 20 }], forest);
    m.orderMove(squads(m), { x: 20, y: 4 });
    const u = team(m, 0)[0];
    light(m, Math.floor(u.x), Math.floor(u.y));
    run(m, 2);
    expect(u.ordered).toBe(true);
  });

  it('bleeds the wounded faster, and they can still be saved', () => {
    const w = arena([{ unit: 'rifle_squad', x: 20, y: 20 }], forest);
    const hurt = team(w, 0)[0];
    w.knockDown(hurt);
    light(w, Math.floor(hurt.x), Math.floor(hurt.y));
    run(w, 0.5);
    expect(hurt.bleed).toBeLessThan(30 - 1);
    run(w, 20);
    expect(hurt.down).toBe(false);
    expect(w.units.has(hurt.id)).toBe(true);
  });
});

describe('fire orders', () => {
  const tank: MapDef['spawns'] = [{ unit: 'battle_tank', x: 13, y: 36 }];

  it('brings the gun into range and shells a building until it falls, through its own walls', () => {
    const w = arena(tank, house);
    w.orderFireAt(squads(w), { x: 13, y: 19.5 });
    run(w, 30);
    expect(count(w, 'rubble')).toBe(24);
    expect(team(w, 0)[0].fireAt).toBeNull();
  });

  it('gets a rocket team a shot it did not have', () => {
    const w = arena([{ unit: 'rocket_team', x: 20, y: 30 }], [{ type: 'building', x: 16, y: 24, w: 8, h: 2 }, { type: 'wall', x: 20, y: 14, w: 1, h: 1 }]);
    w.orderFireAt(squads(w), { x: 20.5, y: 14.5 });
    run(w, 40);
    expect(w.grid.terrain(20, 14)).toBe('rubble');
  });

  it('is dropped when no ground gives a shot', () => {
    const w = arena([{ unit: 'battle_tank', x: 12, y: 35 }], [{ type: 'river', width: 6, points: [[-2, 20], [42, 20]] }]);
    w.orderFireAt(squads(w), { x: 12, y: 4 });
    run(w, 2);
    expect(team(w, 0)[0].fireAt).toBeNull();
    expect(team(w, 0)[0].goal).toBeNull();
  });

  it('clears for every gun once the target falls, and ignores squads with rifles', () => {
    const w = arena([...tank, { unit: 'battle_tank', x: 24, y: 36 }, { unit: 'rifle_squad', x: 30, y: 36 }], house);
    w.orderFireAt(squads(w), { x: 13, y: 19.5 });
    expect(team(w, 0).filter((u) => u.fireAt)).toHaveLength(2);
    run(w, 40);
    expect(team(w, 0).filter((u) => u.fireAt)).toHaveLength(0);
  });

  it('spends one round on open ground, and is cancelled by move, attack and stop', () => {
    const w = arena([...tank, { unit: 'rifle_squad', x: 30, y: 4, team: 1 }]);
    w.orderFireAt(squads(w), { x: 13, y: 26.5 });
    run(w, 5);
    expect(count(w, 'crater')).toBe(1);
    expect(team(w, 0)[0].fireAt).toBeNull();
    for (const cancel of [
      () => w.orderMove(squads(w), { x: 5, y: 35 }),
      () => w.orderAttack(squads(w), squads(w, 1)[0]),
      () => w.orderStop(squads(w)),
    ]) {
      w.orderFireAt(squads(w), { x: 13, y: 2 });
      cancel();
      expect(team(w, 0)[0].fireAt).toBeNull();
    }
  });
});

describe('the battle after damage', () => {
  it('restarts with every tile, structure and fire as new', () => {
    const w = arena([{ unit: 'battle_tank', x: 30, y: 36 }], [{ type: 'building', x: 22, y: 28, w: 6, h: 4 }, ...river, { type: 'forest', x: 30, y: 6, r: 4, density: 1 }]);
    const snapshot = () => {
      const tiles: string[] = [];
      for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) tiles.push(w.grid.terrain(x, y) + w.grid.obstacle(x, y) + w.grid.burning(x, y) + w.grid.cost(x, y, 'infantry') + w.grid.cost(x, y, 'vehicle'));
      return tiles.join();
    };
    const fresh = snapshot();
    shell(w, 24.5, 28.5, 4);
    shell(w, 12, 20.5, 6);
    shell(w, 4.5, 4.5);
    w.destruction.ignite(30, 6);
    w.orderFireAt(squads(w), { x: 30, y: 30 });
    expect(snapshot()).not.toBe(fresh);
    w.reset();
    expect(snapshot()).toBe(fresh);
    expect(burning(w)).toBe(0);
    expect(team(w, 0)[0].fireAt).toBeNull();
    shell(w, 24.5, 28.5, 4);
    expect(count(w, 'rubble')).toBe(24);
  });

  it('is a draw once only tanks are left and nothing is in reach, and not before', () => {
    const wide: MapDef['features'] = [{ type: 'river', width: 12, points: [[-2, 20], [42, 20]] }, { type: 'bridge', x: 10, y: 12, w: 4, h: 16 }, { type: 'building', x: 0, y: 8, w: 40, h: 3 }];
    const foe: MapDef['spawns'][number] = { unit: 'rifle_squad', x: 20, y: 3, team: 1 };
    const cut = (spawns: MapDef['spawns']) => {
      const w = arena(spawns, wide);
      run(w, 2);
      expect(w.outcome()).toBeNull();
      shell(w, 12, 20.5, 6);
      run(w, 2);
      return w;
    };
    expect(cut([{ unit: 'battle_tank', x: 20, y: 35 }, foe]).outcome()).toBe('draw');
    // Infantry with no way across is stuck too; with the wall of buildings gone and a ford, it is not.
    const forded = arena([{ unit: 'rifle_squad', x: 20, y: 35 }, foe], [...wide, { type: 'ford', x: 30, y: 12, w: 3, h: 16 }]);
    shell(forded, 12, 20.5, 6);
    run(forded, 2);
    expect(forded.outcome()).toBeNull();
  });

  it('is identical when played again', () => {
    const play = () => {
      const w = arena([{ unit: 'battle_tank', x: 13, y: 36 }, { unit: 'rocket_team', x: 20, y: 34 }, { unit: 'rifle_squad', x: 20, y: 6, team: 1 }], [...house, ...forest]);
      w.orderFireAt(squads(w), { x: 13, y: 19.5 });
      run(w, 10);
      w.orderFireAt(squads(w), { x: 20.5, y: 18.5 });
      run(w, 30);
      let tiles = '';
      for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) tiles += w.grid.terrain(x, y)[0];
      return JSON.stringify([tiles, [...w.units.values()].map((u) => [u.x, u.y, u.hp, u.down])]);
    };
    expect(play()).toBe(play());
  });

  it('rejects damage data that is missing or misspelled', () => {
    expect(() => parseDestruction({ ...destructionJson, fire: { ...destructionJson.fire, burnSecond: 1 } })).toThrow();
    expect(() => parseDestruction({ structures: destructionJson.structures })).toThrow();
    const { structure: _gone, ...bare } = weaponsJson.cannon;
    expect(() => parseWeapons({ cannon: bare })).toThrow();
  });
});
