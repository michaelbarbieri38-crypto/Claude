import { describe, expect, it } from 'vitest';
import mapJson from '../data/maps/crossing.json';
import terrainJson from '../data/terrain.json';
import unitsJson from '../data/units.json';
import weaponsJson from '../data/weapons.json';
import { parseMap, parseTerrain, parseUnits, parseWeapons } from '../src/sim/data';
import { TICK_RATE, World } from '../src/sim/world';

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
const station = (w: World) => w.capture.points[0];
const tower = (w: World) => w.capture.points[2];

describe('capture points', () => {
  it('has two fuel stations and a tower that nobody owns, on ground soldiers can reach', () => {
    const w = make();
    expect(w.capture.points.map((p) => [p.kind, p.owner])).toEqual([['fuel', null], ['fuel', null], ['tower', null]]);
    for (const p of w.capture.points) expect(w.grid.passable(Math.floor(p.x), Math.floor(p.y), 'infantry')).toBe(true);
  });

  it('goes to infantry that stands by it, and stays theirs after they leave', () => {
    const w = make();
    const p = station(w);
    const s = w.spawn('rifle_squad', { x: p.x, y: p.y + 2 }, 0);
    run(w, 4);
    expect(p.owner).toBeNull();
    expect(p.progress).toBeGreaterThan(0.3);
    run(w, 6);
    expect(p.owner).toBe(0);
    for (const u of w.squadUnits(s.id)) w.remove(u);
    run(w, 20);
    expect(p.owner).toBe(0);
  });

  it('runs the count back down when they leave half way', () => {
    const w = make();
    const p = station(w);
    const s = w.spawn('rifle_squad', { x: p.x, y: p.y + 2 }, 0);
    run(w, 4);
    for (const u of w.squadUnits(s.id)) w.remove(u);
    run(w, 6);
    expect(p.progress).toBe(0);
    expect(p.claim).toBeNull();
    expect(p.owner).toBeNull();
  });

  it('holds still with both sides there, and ignores vehicles and aircraft', () => {
    const w = make();
    const p = station(w);
    w.spawn('battle_tank', { x: p.x, y: p.y + 3 }, 0);
    w.spawn('drone', { x: p.x, y: p.y }, 0);
    run(w, 12);
    expect(p.progress).toBe(0);
    w.spawn('engineer_squad', { x: p.x - 3, y: p.y }, 0);
    w.spawn('engineer_squad', { x: p.x + 3, y: p.y }, 1);
    for (const u of w.units.values()) u.ammo = 0;
    run(w, 12);
    expect(p.owner).toBeNull();
    expect(p.progress).toBeLessThan(0.2);
  });

  it('pays fuel to whoever holds a station', () => {
    const w = make();
    station(w).owner = 0;
    const before = w.economy.teams[0].fuel;
    run(w, 30);
    expect(w.economy.teams[0].fuel).toBeCloseTo(before + 30, 0);
  });

  it('lets the tower see far around it', () => {
    const w = make();
    const foe = w.squadUnits(w.spawn('rifle_squad', { x: 45, y: 32 }, 1).id)[0];
    run(w, 1);
    expect(w.vision.sees(0, foe)).toBe(false);
    tower(w).owner = 0;
    run(w, 1);
    expect(w.vision.sees(0, foe)).toBe(true);
  });

  it('keeps buildings off a point, and starts over unowned', () => {
    const w = make();
    const p = station(w);
    expect(w.economy.canPlace(0, 'cache', p).reason).toBe('on a capture point');
    p.owner = 1;
    w.reset();
    expect(station(w).owner).toBeNull();
  });
});
