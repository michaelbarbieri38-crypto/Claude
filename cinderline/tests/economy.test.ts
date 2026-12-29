import { describe, expect, it } from 'vitest';
import economyJson from '../data/economy.json';
import mapJson from '../data/maps/crossing.json';
import terrainJson from '../data/terrain.json';
import unitsJson from '../data/units.json';
import weaponsJson from '../data/weapons.json';
import { DEPOSIT_SIZE, parseEconomy, parseMap, parseTerrain, parseUnits, parseWeapons, type MapDef } from '../src/sim/data';
import { centreOf } from '../src/sim/economy';
import { TICK_RATE, World } from '../src/sim/world';

const units = parseUnits(unitsJson);
const terrain = parseTerrain(terrainJson);
const weapons = parseWeapons(weaponsJson);
const shipped = parseMap(mapJson);

const bases: MapDef['bases'] = [
  { team: 0, kind: 'hq', x: 6, y: 48 },
  { team: 1, kind: 'hq', x: 48, y: 4 },
];
const deposits: MapDef['deposits'] = [
  { kind: 'alloy', x: 24, y: 48 },
  { kind: 'fuel', x: 6, y: 30 },
];

/** A flat field with an HQ at each end and one deposit of each kind near ours. */
function field(spawns: MapDef['spawns'] = [], features: MapDef['features'] = [], extra: MapDef['bases'] = []): World {
  return new World(
    { name: 't', width: 60, height: 60, seed: 1, features, spawns, bases: [...bases!, ...extra!], deposits },
    terrain, units, weapons,
  );
}

function run(w: World, seconds: number, each?: () => void) {
  for (let i = 0; i < seconds * TICK_RATE; i++) {
    w.step();
    each?.();
    w.events.length = 0;
  }
}

const trucks = (w: World) => [...w.units.values()].filter((u) => !u.def.weapon);
const site = (w: World, kind: string) => [...w.economy.bases.values()].find((b) => b.kind === kind && b.team === 0)!;
const demolish = (w: World, b: { x: number; y: number }) => {
  for (let i = 0; i < 20; i++) w.destruction.hit({ x: b.x + 0.5, y: b.y + 0.5 }, weapons.cannon);
};
const mine = { team: 0 as const, kind: 'mine' as const, x: 24, y: 48 };
const truck = { unit: 'truck', x: 14, y: 52 };

describe('the shipped map', () => {
  const w = new World(shipped, terrain, units, weapons);

  it('gives every base and deposit room, and a truck a way to each', () => {
    const home = w.economy.dock(w.economy.hq(0)!);
    const region = w.grid.regionAt(home.x, home.y, 'vehicle');
    const boxes = [...w.economy.bases.values()];
    for (const b of boxes) {
      const dock = w.economy.dock(b);
      expect(w.grid.regionAt(dock.x, dock.y, 'vehicle'), `${b.team} ${b.kind}`).toBe(region);
      expect(Math.hypot(dock.x - centreOf(b).x, dock.y - centreOf(b).y)).toBeLessThan(6);
      for (const o of boxes) {
        if (o !== b) expect(o.x < b.x + b.w && o.x + o.w > b.x && o.y < b.y + b.h && o.y + o.h > b.y).toBe(false);
      }
    }
    for (const d of shipped.deposits!) {
      for (let y = d.y; y < d.y + DEPOSIT_SIZE; y++) {
        for (let x = d.x; x < d.x + DEPOSIT_SIZE; x++) {
          expect(['grass', 'burnt'], `${d.kind} at ${d.x},${d.y}`).toContain(w.grid.terrain(x, y));
          expect(w.grid.level(x, y)).toBe(0);
        }
      }
    }
    for (const u of w.units.values()) expect(w.economy.baseAt(u.x, u.y)).toBeUndefined();
  });

  it('pays in from mine and pump within a minute', () => {
    const s = new World(shipped, terrain, units, weapons);
    let delivered = { alloy: false, fuel: false };
    let last = { ...s.economy.teams[0] };
    run(s, 60, () => {
      const now = s.economy.teams[0];
      delivered = { alloy: delivered.alloy || now.alloy - last.alloy > 30, fuel: delivered.fuel || now.fuel - last.fuel > 20 };
      last = { ...now };
    });
    expect(delivered).toEqual({ alloy: true, fuel: true });
  });
});

describe('data', () => {
  it('rejects a misspelled economy field and an armed unit without ammo', () => {
    expect(() => parseEconomy({ ...economyJson, hqAlloyPerSecnd: 1 })).toThrow();
    const { ammo: _, ...dry } = unitsJson.rifle_squad;
    expect(() => parseUnits({ a: dry })).toThrow();
  });
});

describe('hauling', () => {
  it('raises stock only on delivery', () => {
    const w = field([truck], [], [mine]);
    let before = w.economy.teams[0].alloy;
    const jumps: number[] = [];
    run(w, 60, () => {
      const now = w.economy.teams[0].alloy;
      if (now - before > 1) jumps.push(now - before);
      before = now;
    });
    expect(jumps.length).toBeGreaterThan(1);
    for (const j of jumps) expect(j).toBeCloseTo(40, 0);
  });

  it('fills a cache only up to what it holds and what there is', () => {
    const w = field([truck], [], [{ team: 0, kind: 'cache', x: 24, y: 40 }]);
    const cache = site(w, 'cache');
    cache.ammo = cache.fuel = 0;
    run(w, 90);
    expect(cache.ammo).toBeGreaterThan(0);
    expect(cache.ammo).toBeLessThanOrEqual(200);
    expect(cache.fuel).toBeLessThanOrEqual(100);
    expect(w.economy.teams[0].fuel).toBeGreaterThanOrEqual(0);
    expect(w.economy.teams[0].ammo).toBeGreaterThanOrEqual(0);
  });

  it('brings the load home when the site is lost, then takes another', () => {
    const w = field([truck], [], [mine, { team: 0, kind: 'pump', x: 6, y: 30 }]);
    w.economy.teams[0].ammo = 600;
    run(w, 1);
    const [t] = w.logistics.trucks.values();
    for (let i = 0; i < 1200 && !(t.alloy > 0 && t.phase === 'toDrop'); i++) w.step();
    expect(t.alloy).toBe(40);
    const before = w.economy.teams[0].alloy;
    demolish(w, site(w, 'mine'));
    run(w, 30);
    expect(w.economy.teams[0].alloy).toBeGreaterThan(before + 39);
    expect(t.site).toBe(site(w, 'pump').id);
  });

  it('waits out a cut road and never counts a short delivery', () => {
    const w = field([truck], [{ type: 'river', width: 4, points: [[36, -2], [36, 62]] }], [{ ...mine, x: 46 }]);
    w.economy.teams[0].ammo = 600;
    const before = w.economy.teams[0].alloy;
    run(w, 60);
    // Only the HQ's own trickle.
    expect(w.economy.teams[0].alloy).toBeLessThan(before + 61);
    expect([...w.logistics.trucks.values()][0].alloy).toBe(0);
  });

  it('follows the chosen waypoints, and snaps bad ones to open ground', () => {
    const w = field([truck], [{ type: 'building', x: 14, y: 20, w: 4, h: 4 }], [mine]);
    const id = site(w, 'mine').id;
    w.logistics.setRoute(id, [{ x: 16, y: 22 }, { x: -50, y: 500 }, { x: 30, y: 30 }, { x: 40, y: 40 }, { x: 1, y: 1 }]);
    const route = w.logistics.routes.get(id)!;
    expect(route).toHaveLength(4);
    for (const p of route) expect(w.grid.passable(Math.floor(p.x), Math.floor(p.y), 'vehicle')).toBe(true);
    w.logistics.setRoute(id, [{ x: 20, y: 34 }]);
    let near = Infinity;
    run(w, 40, () => {
      const [u] = trucks(w);
      near = Math.min(near, Math.hypot(u.x - 20.5, u.y - 34.5));
    });
    expect(near).toBeLessThan(2);
    w.logistics.setRoute(id, []);
    expect(w.logistics.routes.has(id)).toBe(false);
  });

  it('can be raided by riflemen', () => {
    // With nothing to serve, the truck waits by its HQ.
    const w = field([{ unit: 'truck', x: 46, y: 9, team: 1 }, { unit: 'rifle_squad', x: 44, y: 16 }]);
    run(w, 20);
    expect([...w.units.values()].filter((u) => u.team === 1)).toHaveLength(0);
  });

  it('lets a lost mine be rebuilt even with nothing left', () => {
    const w = field([{ unit: 'rifle_squad', x: 26, y: 55 }]);
    w.economy.teams[0].alloy = 0;
    expect(w.economy.place(0, 'mine', { x: 25.5, y: 49.5 })).toBe('not enough alloy');
    // Even with the army drawing ammo the whole time.
    run(w, 220, () => (w.economy.teams[0].ammo = 0));
    expect(w.economy.place(0, 'mine', { x: 25.5, y: 49.5 })).toBeNull();
  });
});

describe('buying', () => {
  it('charges once, builds in turn and never goes below nothing', () => {
    const w = field();
    w.economy.teams[0].alloy = 150;
    expect(w.economy.buy(0, 'rifle_squad')).toBeNull();
    expect(w.economy.buy(0, 'rifle_squad')).toBe('not enough alloy');
    expect(w.economy.teams[0].alloy).toBeGreaterThanOrEqual(0);
    run(w, 9);
    expect(w.units.size).toBe(0);
    run(w, 2);
    expect([...w.squads.values()].map((s) => s.type)).toEqual(['rifle_squad']);
    expect([...w.units.values()][0].ammo).toBe(60);
  });

  it('refuses a full queue, a cap and a lost HQ', () => {
    const w = field();
    w.economy.teams[0].alloy = 1e6;
    w.economy.teams[0].fuel = 1e6;
    for (let i = 0; i < 5; i++) expect(w.economy.buy(0, 'recon_team')).toBeNull();
    expect(w.economy.buy(0, 'recon_team')).toBe('queue full');
    w.economy.teams[0].queue = [];
    for (let i = 0; i < 20; i++) w.spawn('scout_car', { x: 10 + i * 2, y: 25 });
    expect(w.economy.buy(0, 'battle_tank')).toBe('limit reached');
    expect(w.economy.buy(0, 'recon_team')).toBeNull();
    demolish(w, w.economy.hq(0)!);
    expect(w.economy.teams[0].queue).toEqual([]);
    expect(w.economy.buy(0, 'recon_team')).toBe('no HQ');
  });
});

describe('placing', () => {
  const spotter = { unit: 'rifle_squad', x: 26, y: 55 };

  it('puts a mine only on a free alloy deposit, with a truck', () => {
    const w = field([spotter]);
    const at = { x: 25.5, y: 49.5 };
    expect(w.economy.canPlace(0, 'pump', at).reason).toBe('needs a fuel deposit');
    expect(w.economy.canPlace(0, 'mine', { x: 40, y: 40 }).reason).toBe('needs an alloy deposit');
    expect(w.economy.place(0, 'mine', at)).toBeNull();
    expect(w.grid.obstacle(25, 49)).toBe('building');
    expect(trucks(w)).toHaveLength(1);
    expect(w.economy.canPlace(0, 'mine', at).reason).toBe('blocked');
  });

  it('refuses slopes, fire, roads, standing units and unseen ground', () => {
    const w = field([spotter], [
      { type: 'road', width: 2, points: [[30, 40], [30, 58]] },
      { type: 'hill', x: 20, y: 56, r: 3, level: 1 },
    ]);
    const why = (x: number, y: number) => w.economy.canPlace(0, 'cache', { x, y }).reason;
    expect(why(32, 54)).toBe('too close to the road');
    expect(why(23, 56)).toBe('ground is not flat');
    const [u] = w.units.values();
    expect(why(u.x, u.y)).toBe('units in the way');
    expect(why(50, 30)).toBe('no friendly unit nearby');
    for (let x = 21; x < 26; x++) for (let y = 52; y < 56; y++) w.grid.setBurning(x, y, true);
    expect(why(23, 54)).toBe('on fire');
    expect(why(0, 55)).toBe('off the map');
  });

  it('is undone by shells and by a restart', () => {
    const w = field([spotter], [], [{ team: 0, kind: 'pump', x: 6, y: 30 }]);
    const fresh = () => JSON.stringify([w.economy.teams, [...w.economy.bases.values()], [...w.logistics.routes]]);
    const start = fresh();
    w.economy.place(0, 'mine', { x: 25.5, y: 49.5 });
    w.economy.buy(0, 'recon_team');
    w.logistics.setRoute(site(w, 'mine').id, [{ x: 20, y: 40 }]);
    demolish(w, site(w, 'mine'));
    expect(w.grid.terrain(25, 49)).toBe('rubble');
    expect(site(w, 'mine')).toBeUndefined();
    w.reset();
    expect(fresh()).toBe(start);
    expect(w.grid.obstacle(25, 49)).toBe('none');
  });
});

describe('the armory', () => {
  it('keeps back enough alloy for a new mine or pump', () => {
    const { armory, bases: costs } = parseEconomy(economyJson);
    expect(armory.alloyFloor).toBeGreaterThanOrEqual(Math.max(costs.mine.cost, costs.pump.cost));
  });
});

describe('winning', () => {
  it('goes to whoever brings down the other HQ, not whoever runs out of units', () => {
    const w = field([{ unit: 'rifle_squad', x: 20, y: 40 }]);
    for (const u of [...w.units.values()]) w.remove(u);
    expect(w.outcome()).toBeNull();
    demolish(w, w.economy.hq(1)!);
    expect(w.outcome()).toBe('won');
    w.reset();
    demolish(w, w.economy.hq(0)!);
    expect(w.outcome()).toBe('lost');
    demolish(w, w.economy.hq(1)!);
    expect(w.outcome()).toBe('draw');
  });

  it('plays out identically with trucks, buying and placing', () => {
    const play = () => {
      const w = new World(shipped, terrain, units, weapons);
      w.economy.buy(0, 'recon_team');
      w.economy.place(0, 'cache', { x: 30, y: 72 });
      run(w, 150);
      return JSON.stringify([w.economy.teams, [...w.units.values()].map((u) => [u.x, u.y, u.hp, u.ammo, u.fuel])]);
    };
    expect(play()).toBe(play());
  });
});
