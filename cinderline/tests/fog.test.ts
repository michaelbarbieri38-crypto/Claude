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

function arena(spawns: MapDef['spawns'], features: MapDef['features'] = []): World {
  return new World({ name: 't', width: 60, height: 60, seed: 2, features, spawns }, terrain, units, weapons);
}
const run = (w: World, seconds: number) => {
  for (let i = 0; i < seconds * TICK_RATE; i++) w.step();
};
const men = (w: World, t: number) => [...w.units.values()].filter((u) => u.team === t);
const squads = (w: World, t: number) => [...w.squads.values()].filter((s) => s.team === t).map((s) => s.id);
const sees = (w: World) => men(w, 1).some((u) => w.vision.sees(0, u));
const enemy = (y: number): MapDef['spawns'] => [
  { unit: 'rifle_squad', x: 30, y: 40 },
  { unit: 'rifle_squad', x: 30, y, team: 1 },
];

describe('fog of war', () => {
  it('hides enemies beyond sight and shows them within it', () => {
    expect(sees(arena(enemy(10)))).toBe(false);
    expect(sees(arena(enemy(28)))).toBe(true);
  });

  it('is blocked by buildings, hills and smoke, not by low walls', () => {
    const wide = { x: 22, w: 17 };
    expect(sees(arena(enemy(28), [{ type: 'building', ...wide, y: 34, h: 2 }]))).toBe(false);
    expect(sees(arena(enemy(28), [{ type: 'hill', x: 30, y: 34, r: 4, level: 2 }]))).toBe(false);
    expect(sees(arena(enemy(28), [{ type: 'wall', ...wide, y: 34, h: 1 }]))).toBe(true);
    const w = arena(enemy(28));
    for (let x = 22; x <= 38; x += 2) w.smoke.add({ x, y: 34 }, 3, 10);
    run(w, 0.5);
    expect(sees(w)).toBe(false);
  });

  it('keeps a tank from shooting past what its side can see', () => {
    // A short-sighted tank: the cannon reaches 13 tiles and it sees 10.
    const spawns: MapDef['spawns'] = [{ unit: 'battle_tank', x: 30, y: 40 }, { unit: 'recon_team', x: 30, y: 27.3, team: 1 }];
    const short = { ...units, battle_tank: { ...units.battle_tank, sight: 10 } };
    const w = new World({ name: 't', width: 60, height: 60, seed: 2, features: [], spawns }, terrain, short, weapons);
    for (const u of men(w, 1)) u.cooldown = 1000;
    run(w, 6);
    expect(men(w, 1).every((u) => u.hp === u.def.health)).toBe(true);
    // A scout beside it spots, and the gun opens up.
    w.spawn('recon_team', { x: 24, y: 34 });
    run(w, 6);
    expect(men(w, 1).some((u) => u.hp < u.def.health) || men(w, 1).length < 3).toBe(true);
  });

  it('gives away a unit that fires', () => {
    const w = arena(enemy(10));
    const [u] = men(w, 1);
    w.vision.reveal(u);
    expect(w.vision.sees(0, u)).toBe(true);
    run(w, 3);
    expect(w.vision.sees(0, u)).toBe(false);
  });

  it('sends an attack to where the enemy was last seen, then lets go', () => {
    const w = arena(enemy(27));
    for (const u of men(w, 1)) u.cooldown = 1000;
    w.orderAttack(squads(w, 0), squads(w, 1)[0]);
    for (const u of men(w, 1)) Object.assign(u, { x: 55, y: 3 });
    run(w, 25);
    expect(w.squads.get(squads(w, 0)[0])!.attack).toBeNull();
    expect(w.squadCentre(squads(w, 0)[0]).y).toBeLessThan(33);
  });

  it('starts the real map with the enemy hidden and forgets on a restart', () => {
    const w = new World(parseMap(mapJson), terrain, units, weapons);
    expect(men(w, 1).filter((u) => w.vision.sees(0, u))).toHaveLength(0);
    expect(w.vision.discovered.size).toBe(0);
    w.spawn('recon_team', { x: 56, y: 12 });
    run(w, 0.5);
    expect(w.vision.discovered.size).toBeGreaterThan(0);
    w.reset();
    expect(w.vision.discovered.size).toBe(0);
  });
});
