import { describe, expect, it } from 'vitest';
import mapJson from '../data/maps/crossing.json';
import terrainJson from '../data/terrain.json';
import unitsJson from '../data/units.json';
import weaponsJson from '../data/weapons.json';
import { damage } from '../src/sim/combat';
import { parseMap, parseTerrain, parseUnits, parseWeapons } from '../src/sim/data';
import { rankOf, rename, VETERANCY } from '../src/sim/veterancy';
import { TICK_RATE, World, type Squad } from '../src/sim/world';

function make(): World {
  const w = new World(parseMap(mapJson), parseTerrain(terrainJson), parseUnits(unitsJson), parseWeapons(weaponsJson));
  w.units.clear();
  w.squads.clear();
  w.vision.reset();
  return w;
}
const tank = (w: World, y: number, team = 0) => w.spawn('battle_tank', { x: 40, y }, team);
const unit = (w: World, s: Squad) => w.squadUnits(s.id)[0];

describe('veteran squads', () => {
  it('earns ranks and a name by harming the enemy, not its own side', () => {
    const w = make();
    const [mine, other, foe] = [tank(w, 70), tank(w, 74), tank(w, 30, 1)];
    damage(w, unit(w, other), 250, mine);
    expect(rankOf(mine)).toBe(0);
    damage(w, unit(w, foe), 250, mine);
    expect(rankOf(mine)).toBe(1);
    expect(mine.title).toBe(VETERANCY.names[0]);
    damage(w, unit(w, foe), 260, mine);
    expect(rankOf(mine)).toBe(2);
  });

  it('takes less damage with rank', () => {
    const w = make();
    const s = tank(w, 70);
    s.damageDone = 500;
    const u = unit(w, s);
    damage(w, u, 100);
    expect(u.hp).toBeCloseTo(u.def.health - 70);
  });

  it('gives each veteran its own name, and takes a typed one', () => {
    const w = make();
    const [a, b, foe, green] = [tank(w, 70), tank(w, 74), tank(w, 30, 1), tank(w, 78)];
    damage(w, unit(w, foe), 210, a);
    damage(w, unit(w, foe), 210, b);
    expect(b.title).not.toBe(a.title);
    expect(rename(a, '  The Long Name That Goes On Forever ')).toBe(true);
    expect(a.title).toBe('The Long Name That G');
    expect(rename(a, '   ')).toBe(false);
    expect(rename(green, 'Early')).toBe(false);
    expect(green.title).toBeNull();
  });

  it('is earned in a real fight', () => {
    const w = make();
    const s = w.spawn('battle_tank', { x: 40, y: 70 }, 0);
    w.spawn('rifle_squad', { x: 40, y: 64 }, 1);
    w.spawn('rifle_squad', { x: 43, y: 64 }, 1);
    for (let i = 0; i < 40 * TICK_RATE; i++) w.step();
    expect(rankOf(s)).toBeGreaterThan(0);
  });
});
