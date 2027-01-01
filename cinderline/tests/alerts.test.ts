import { describe, expect, it } from 'vitest';
import mapJson from '../data/maps/crossing.json';
import terrainJson from '../data/terrain.json';
import unitsJson from '../data/units.json';
import weaponsJson from '../data/weapons.json';
import { parseMap, parseTerrain, parseUnits, parseWeapons } from '../src/sim/data';
import { TICK_RATE, World, type GameEvent } from '../src/sim/world';

function make(): World {
  const w = new World(parseMap(mapJson), parseTerrain(terrainJson), parseUnits(unitsJson), parseWeapons(weaponsJson));
  w.units.clear();
  w.squads.clear();
  w.events.length = 0;
  return w;
}
const alerts = (w: World) => w.events.filter((e): e is Extract<GameEvent, { type: 'alert' }> => e.type === 'alert');
const first = (w: World, type: string, x: number, y: number, team = 0) => w.squadUnits(w.spawn(type, { x, y }, team).id)[0];

describe('attack alerts', () => {
  it('warns once for a fight, and again after it has gone quiet', () => {
    const w = make();
    const u = first(w, 'battle_tank', 40, 70);
    w.hurt(u, 1);
    w.hurt(u, 1);
    expect(alerts(w)).toHaveLength(1);
    for (let i = 0; i < 12 * TICK_RATE; i++) w.step();
    w.events.length = 0;
    w.hurt(u, 1);
    expect(alerts(w)).toHaveLength(1);
  });

  it('tells a truck from a squad, and ignores the enemy', () => {
    const w = make();
    w.hurt(first(w, 'truck', 40, 70), 1);
    w.hurt(first(w, 'rifle_squad', 40, 70), 1);
    w.hurt(first(w, 'rifle_squad', 40, 20, 1), 1);
    expect(alerts(w).map((e) => e.kind)).toEqual(['truck', 'squad']);
  });

  it('warns when a building of yours is shelled, not one of theirs', () => {
    const w = make();
    for (const team of [1, 0]) {
      const hq = w.economy.hq(team)!;
      w.destruction.hit({ x: hq.x + 1, y: hq.y + 1 }, { structure: 1, splash: 1, ignite: 0 });
    }
    expect(alerts(w).map((e) => e.kind)).toEqual(['base']);
  });
});
