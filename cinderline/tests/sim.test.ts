import type { MoveClass } from '../src/sim/grid';
import { describe, expect, it } from 'vitest';
import mapJson from '../data/maps/crossing.json';
import terrainJson from '../data/terrain.json';
import unitsJson from '../data/units.json';
import weaponsJson from '../data/weapons.json';
import { parseMap, parseTerrain, parseUnits, parseWeapons, type MapDef } from '../src/sim/data';
import { findPath } from '../src/sim/pathfinding';
import { TICK_RATE, World } from '../src/sim/world';

const units = parseUnits(unitsJson);
const terrain = parseTerrain(terrainJson);
const weapons = parseWeapons(weaponsJson);
const fullMap = parseMap(mapJson);
// Movement tests walk the real map with nobody shooting.
const crossing = { ...fullMap, spawns: fullMap.spawns.filter((x) => !x.team) };

function flat(features: MapDef['features'] = [], spawns: MapDef['spawns'] = []): World {
  return new World({ name: 't', width: 32, height: 32, seed: 1, features, spawns }, terrain, units, weapons);
}

function run(w: World, seconds: number, each?: () => void) {
  for (let i = 0; i < seconds * TICK_RATE; i++) {
    w.step();
    each?.();
  }
}

function expectAllOnOpenGround(w: World) {
  for (const u of w.units.values()) {
    expect(w.grid.passable(Math.floor(u.x), Math.floor(u.y), u.def.kind as MoveClass)).toBe(true);
  }
}

describe('data files', () => {
  it('rejects a misspelled stat', () => {
    expect(() => parseUnits({ a: { ...unitsJson.rifle_squad, sped: 1 } })).toThrow();
  });

  it('spawns every full squad of the shipped map', () => {
    const w = new World(crossing, terrain, units, weapons);
    expect(w.squads.size).toBe(crossing.spawns.length);
    for (const s of w.squads.values()) expect(s.unitIds).toHaveLength(s.def.squadSize);
    expectAllOnOpenGround(w);
  });
});

/** Every squad that takes orders. */
const troops = (w: World) => [...w.squads.values()].filter((s) => s.def.weapon).map((s) => s.id);

describe('movement', () => {
  it('routes around a wall without ever entering it', () => {
    const w = flat([{ type: 'wall', x: 4, y: 16, w: 24, h: 1 }], [{ unit: 'rifle_squad', x: 16, y: 8 }]);
    const [squad] = w.squads.keys();
    w.orderMove([squad], { x: 16.5, y: 24.5 });
    run(w, 25, () => expectAllOnOpenGround(w));
    const c = w.squadCentre(squad);
    expect(Math.hypot(c.x - 16.5, c.y - 24.5)).toBeLessThan(2.5);
  });

  it('crosses the river by a bridge', () => {
    const w = new World(crossing, terrain, units, weapons);
    const all = troops(w);
    w.orderMove(all, { x: 30, y: 20 });
    let bridged = false;
    run(w, 50, () => {
      for (const u of w.units.values()) {
        const t = w.grid.terrain(Math.floor(u.x), Math.floor(u.y));
        expect(t).not.toBe('water');
        bridged ||= t === 'bridge';
      }
    });
    expect(bridged).toBe(true);
    for (const id of all) {
      const c = w.squadCentre(id);
      expect(Math.hypot(c.x - 30, c.y - 20)).toBeLessThan(8);
    }
  });

  it('gives each unit its own spot', () => {
    const w = new World(crossing, terrain, units, weapons);
    w.orderMove(troops(w), { x: 24, y: 68 });
    run(w, 20);
    const list = [...w.units.values()].filter((u) => u.def.weapon);
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const d = Math.hypot(list[i].x - list[j].x, list[i].y - list[j].y);
        expect(d).toBeGreaterThan((list[i].def.radius + list[j].def.radius) * 0.8);
      }
    }
    expect(list.every((u) => u.goal === null)).toBe(true);
  });

  it('keeps each squad together after a group order', () => {
    const w = new World(crossing, terrain, units, weapons);
    w.orderMove(troops(w), { x: 24, y: 68 });
    run(w, 20);
    for (const id of troops(w)) {
      const c = w.squadCentre(id);
      for (const u of w.squadUnits(id)) expect(Math.hypot(u.x - c.x, u.y - c.y)).toBeLessThan(2.5);
    }
  });

  it('keeps vehicles out of forest', () => {
    const w = flat([{ type: 'forest', x: 16, y: 16, r: 6, density: 1 }], [{ unit: 'scout_car', x: 16, y: 4 }]);
    w.orderMove([...w.squads.keys()], { x: 16.5, y: 28.5 });
    run(w, 15, () => {
      for (const u of w.units.values()) {
        expect(w.grid.terrain(Math.floor(u.x), Math.floor(u.y))).not.toBe('forest');
      }
    });
    expect([...w.units.values()][0].y).toBeGreaterThan(27);
  });

  it('replans when the ground changes mid-route', () => {
    const w = flat([], [{ unit: 'rifle_squad', x: 16, y: 4 }]);
    const [squad] = w.squads.keys();
    w.orderMove([squad], { x: 16.5, y: 28.5 });
    run(w, 2);
    for (let x = 0; x < 28; x++) w.grid.setObstacle(x, 16, 'wall');
    run(w, 30, () => expectAllOnOpenGround(w));
    expect(w.squadCentre(squad).y).toBeGreaterThan(26);
  });

  it('stops at the near bank when there is no way across', () => {
    const w = flat([{ type: 'river', width: 4, points: [[-2, 16], [34, 16]] }], [{ unit: 'rifle_squad', x: 16, y: 6 }]);
    const [squad] = w.squads.keys();
    w.orderMove([squad], { x: 16.5, y: 28.5 });
    run(w, 15, () => expectAllOnOpenGround(w));
    expect(w.squadCentre(squad).y).toBeGreaterThan(10);
    expect(w.squadCentre(squad).y).toBeLessThan(14.5);
  });

  it('halts on a stop order', () => {
    const w = flat([], [{ unit: 'rifle_squad', x: 4, y: 4 }]);
    const [squad] = w.squads.keys();
    w.orderMove([squad], { x: 28, y: 28 });
    run(w, 2);
    w.orderStop([squad]);
    const before = w.squadCentre(squad);
    run(w, 2);
    expect(Math.hypot(w.squadCentre(squad).x - before.x, w.squadCentre(squad).y - before.y)).toBeLessThan(0.5);
  });

  it('plays out identically every time', () => {
    const play = () => {
      const w = new World(crossing, terrain, units, weapons);
      w.orderMove([...w.squads.keys()], { x: 60, y: 20 });
      run(w, 20);
      return JSON.stringify([...w.units.values()].map((u) => [u.x, u.y]));
    };
    expect(play()).toBe(play());
  });

  it('refuses a path into a solid tile', () => {
    const w = flat([{ type: 'building', x: 10, y: 10, w: 3, h: 3 }]);
    expect(findPath(w.grid, { x: 1.5, y: 1.5 }, { x: 11.5, y: 11.5 }, 'infantry')).toBeNull();
  });
});
