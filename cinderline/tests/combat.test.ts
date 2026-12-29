import { describe, expect, it } from 'vitest';
import mapJson from '../data/maps/crossing.json';
import terrainJson from '../data/terrain.json';
import unitsJson from '../data/units.json';
import weaponsJson from '../data/weapons.json';
import { coverAt, HEAVY_COVER, holdReason, lineOfSight, PINNED, suppress } from '../src/sim/combat';
import { parseMap, parseTerrain, parseUnits, parseWeapons, type MapDef } from '../src/sim/data';
import { TICK_RATE, World } from '../src/sim/world';

const units = parseUnits(unitsJson);
const terrain = parseTerrain(terrainJson);
const weapons = parseWeapons(weaponsJson);

function arena(spawns: MapDef['spawns'], features: MapDef['features'] = [], seed = 1): World {
  return new World({ name: 't', width: 40, height: 40, seed, features, spawns }, terrain, units, weapons);
}

function run(w: World, seconds: number, each?: () => void) {
  for (let i = 0; i < seconds * TICK_RATE; i++) {
    w.step();
    each?.();
  }
}

const team = (w: World, t: number) => [...w.units.values()].filter((u) => u.team === t);
const squadsOf = (w: World, t: number) => [...w.squads.values()].filter((s) => s.team === t).map((s) => s.id);
const health = (w: World, t: number) => team(w, t).reduce((sum, u) => sum + u.hp, 0);

const duel: MapDef['spawns'] = [
  { unit: 'rifle_squad', x: 20, y: 24 },
  { unit: 'rifle_squad', x: 20, y: 16, team: 1 },
];

describe('sight and cover', () => {
  it('is blocked by buildings and hills but not by low walls', () => {
    const a = { x: 20.5, y: 30.5 };
    const b = { x: 20.5, y: 10.5 };
    expect(lineOfSight(arena([]).grid, a, b)).toBe(true);
    expect(lineOfSight(arena([], [{ type: 'building', x: 18, y: 20, w: 5, h: 2 }]).grid, a, b)).toBe(false);
    expect(lineOfSight(arena([], [{ type: 'hill', x: 20, y: 20, r: 5, level: 2 }]).grid, a, b)).toBe(false);
    expect(lineOfSight(arena([], [{ type: 'wall', x: 18, y: 20, w: 5, h: 1 }]).grid, a, b)).toBe(true);
  });

  it('only protects from the side the wall is on', () => {
    const g = arena([], [{ type: 'wall', x: 18, y: 19, w: 5, h: 1 }]).grid;
    const soldier = { x: 20.5, y: 20.5 };
    expect(coverAt(g, soldier, { x: 20.5, y: 10 })).toBe(HEAVY_COVER);
    expect(coverAt(g, soldier, { x: 20.5, y: 30 })).toBe(0);
  });

  it('cuts the damage taken', () => {
    const lost = (features: MapDef['features']) => {
      let total = 0;
      for (let seed = 1; seed <= 12; seed++) {
        const w = arena(duel, features, seed);
        const start = health(w, 0);
        run(w, 6);
        total += start - health(w, 0);
      }
      return total;
    };
    const open = lost([]);
    const sheltered = lost([{ type: 'wall', x: 17, y: 23, w: 7, h: 1 }]);
    expect(sheltered).toBeLessThan(open * 0.7);
  });
});

describe('soldier behaviour', () => {
  it('runs for nearby cover when shot at', () => {
    const wall: MapDef['features'] = [{ type: 'wall', x: 17, y: 26, w: 7, h: 1 }];
    const w = arena([{ unit: 'rifle_squad', x: 20, y: 24 }, { unit: 'recon_team', x: 20, y: 15, team: 1 }], [
      ...wall,
      { type: 'wall', x: 17, y: 22, w: 7, h: 1 },
    ]);
    const threat = { x: 20.5, y: 15.5 };
    const covered = () => team(w, 0).filter((u) => coverAt(w.grid, u, threat) === HEAVY_COVER).length;
    const before = covered();
    for (const u of team(w, 0)) suppress(u, 0.3, threat);
    run(w, 5);
    expect(covered()).toBeGreaterThan(before);
    expect(covered()).toBeGreaterThanOrEqual(3);
  });

  it('drops flat and stops when fire is overwhelming', () => {
    const w = arena([{ unit: 'rifle_squad', x: 20, y: 24 }]);
    w.orderMove(squadsOf(w, 0), { x: 20, y: 5 });
    run(w, 1);
    for (const u of team(w, 0)) suppress(u, 1, { x: 20, y: 5 });
    const y = team(w, 0).map((u) => u.y);
    w.step();
    expect(team(w, 0).map((u) => u.y)).toEqual(y);
    expect(team(w, 0)[0].suppression).toBeGreaterThan(PINNED);
    run(w, 8);
    expect(team(w, 0)[0].y).toBeLessThan(y[0]);
  });

  it('rescues and revives a wounded squadmate', () => {
    const w = arena([{ unit: 'rifle_squad', x: 20, y: 20 }]);
    const hurt = team(w, 0)[0];
    w.knockDown(hurt);
    run(w, 10);
    expect(hurt.down).toBe(false);
    expect(hurt.hp).toBeGreaterThan(0);
  });

  it('drags the wounded into cover before treating them', () => {
    const w = arena([{ unit: 'rifle_squad', x: 20, y: 24 }], [{ type: 'wall', x: 17, y: 25, w: 7, h: 1 }]);
    const hurt = team(w, 0).sort((a, b) => a.y - b.y)[0];
    const threat = { x: 20.5, y: 36.5 };
    hurt.y -= 2;
    w.knockDown(hurt);
    hurt.threat = threat;
    for (const u of team(w, 0)) if (!u.down) suppress(u, 0.2, threat);
    run(w, 20);
    expect(hurt.down).toBe(false);
    expect(coverAt(w.grid, hurt, threat)).toBe(HEAVY_COVER);
  });

  it('loses the wounded when nobody can help', () => {
    const w = arena([{ unit: 'rifle_squad', x: 20, y: 20 }]);
    for (const u of team(w, 0)) w.knockDown(u);
    run(w, 31);
    expect(w.units.size).toBe(0);
    expect(w.squads.size).toBe(0);
    expect(w.outcome()).toBe('lost');
  });

  it('puts a move order ahead of rescuing', () => {
    const w = arena([{ unit: 'rifle_squad', x: 20, y: 20 }]);
    const hurt = team(w, 0)[0];
    w.knockDown(hurt);
    w.orderMove(squadsOf(w, 0), { x: 20, y: 35 });
    run(w, 1);
    expect(team(w, 0).filter((u) => u.rescue)).toHaveLength(0);
  });
});

describe('why a squad holds fire', () => {
  const reason = (enemy: string, y: number, features: MapDef['features'] = []) => {
    const w = arena([{ unit: 'rifle_squad', x: 20, y: 30 }, { unit: enemy, x: 20, y, team: 1 }], features);
    return holdReason(w, squadsOf(w, 0)[0]);
  };

  it('names range, armor and a blocked view', () => {
    expect(reason('rifle_squad', 22)).toBeNull();
    expect(reason('rifle_squad', 16.5)).toBe('out of range');
    expect(reason('battle_tank', 22)).toBe('can\'t hurt armor');
    expect(reason('rifle_squad', 2)).toBeNull();
  });

  it('says the view is blocked when only a friend can see them', () => {
    const w = arena(
      [{ unit: 'rifle_squad', x: 20, y: 30 }, { unit: 'recon_team', x: 33, y: 21 }, { unit: 'rifle_squad', x: 20, y: 21, team: 1 }],
      [{ type: 'building', x: 16, y: 25, w: 9, h: 2 }],
    );
    expect(holdReason(w, squadsOf(w, 0)[0])).toBe('view blocked');
  });

  it('says nothing about an enemy nobody can see', () => {
    expect(reason('rifle_squad', 20, [{ type: 'building', x: 12, y: 25, w: 17, h: 2 }])).toBeNull();
  });
});

describe('orders and the enemy', () => {
  it('closes to firing range on an attack order', () => {
    const w = arena([{ unit: 'battle_tank', x: 20, y: 36 }, { unit: 'rifle_squad', x: 20, y: 4, team: 1 }]);
    const [enemy] = squadsOf(w, 1);
    w.vision.enabled = false; // This is about range; fog has its own tests.
    w.orderAttack(squadsOf(w, 0), enemy);
    run(w, 40);
    expect(w.outcome()).toBe('won');
    expect(team(w, 0)[0].y).toBeLessThan(25);
  });

  it('spreads attackers out instead of piling them up', () => {
    const w = arena([
      { unit: 'rifle_squad', x: 16, y: 36 },
      { unit: 'rifle_squad', x: 20, y: 36 },
      { unit: 'rifle_squad', x: 24, y: 36 },
      { unit: 'battle_tank', x: 20, y: 4, team: 1 },
    ]);
    w.orderAttack(squadsOf(w, 0), squadsOf(w, 1)[0]);
    run(w, 25);
    const mine = team(w, 0).filter((u) => !u.down && !u.moving);
    let stacked = 0;
    for (let i = 0; i < mine.length; i++) {
      for (let j = i + 1; j < mine.length; j++) {
        if (Math.hypot(mine[i].x - mine[j].x, mine[i].y - mine[j].y) < 0.55) stacked++;
      }
    }
    expect(mine.length).toBeGreaterThan(5);
    expect(stacked).toBe(0);
  });

  it('sends timed enemy squads to attack', () => {
    const w = arena([
      { unit: 'recon_team', x: 20, y: 36 },
      { unit: 'rifle_squad', x: 20, y: 4, team: 1, attackAfter: 5 },
    ]);
    const y = () => team(w, 1)[0].y;
    run(w, 4);
    const before = y();
    run(w, 6);
    expect(y()).toBeGreaterThan(before + 3);
  });

  it('plays the whole shipped battle identically each time', () => {
    const play = () => {
      const w = new World(parseMap(mapJson), terrain, units, weapons);
      w.orderMove(squadsOf(w, 0), { x: 27, y: 30 });
      run(w, 60);
      return { w, state: JSON.stringify([...w.units.values()].map((u) => [u.x, u.y, u.hp])) };
    };
    const a = play();
    expect(a.state).toBe(play().state);
    expect(a.w.units.size).toBeLessThan(new World(parseMap(mapJson), terrain, units, weapons).units.size);
    for (const u of a.w.units.values()) {
      expect(a.w.grid.passable(Math.floor(u.x), Math.floor(u.y), 'infantry')).toBe(true);
    }
    a.w.reset();
    expect(a.w.tick).toBe(0);
    expect(a.w.outcome()).toBeNull();
  });
});
