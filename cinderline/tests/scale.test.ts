import { describe, expect, it } from 'vitest';
import mapJson from '../data/maps/crossing.json';
import terrainJson from '../data/terrain.json';
import unitsJson from '../data/units.json';
import weaponsJson from '../data/weapons.json';
import { parseMap, parseTerrain, parseUnits, parseWeapons } from '../src/sim/data';
import { fillStress, marchStress } from '../src/sim/stress';
import { TICK_RATE, World } from '../src/sim/world';

describe('design-size battle', () => {
  it('keeps steps short and gets every unit moving', () => {
    const map = parseMap(mapJson);
    const w = new World({ ...map, spawns: [] }, parseTerrain(terrainJson), parseUnits(unitsJson), parseWeapons(weaponsJson));
    fillStress(w);
    expect(w.units.size).toBe(240);
    marchStress(w);
    // Sixteen supply trucks on top, with their economy running.
    w.supplied = true;
    for (let i = 0; i < 16; i++) w.spawn('truck', { x: 20 + (i % 8) * 8, y: i < 8 ? 80 : 14 }, i < 8 ? 0 : 1);
    const ms: number[] = [];
    let lastPlanned = 0;
    for (let t = 0; t < 60 * TICK_RATE; t++) {
      const start = performance.now();
      w.step();
      ms.push(performance.now() - start);
      w.events.length = 0;
      if (!lastPlanned && ![...w.units.values()].some((u) => u.needsPath)) lastPlanned = t + 1;
    }
    ms.sort((a, b) => a - b);
    expect(ms.reduce((a, b) => a + b) / ms.length).toBeLessThan(5);
    expect(ms[Math.floor(ms.length * 0.99)]).toBeLessThan(16);
    expect(lastPlanned).toBeGreaterThan(0);
    expect(lastPlanned).toBeLessThan(5 * TICK_RATE);
  }, 60000);
});
