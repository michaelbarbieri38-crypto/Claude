import { describe, expect, it } from 'vitest';
import mapJson from '../data/maps/crossing.json';
import terrainJson from '../data/terrain.json';
import unitsJson from '../data/units.json';
import weaponsJson from '../data/weapons.json';
import { parseMap, parseTerrain, parseUnits, parseWeapons, type Level } from '../src/sim/data';
import { centreOf } from '../src/sim/economy';
import { musterStress } from '../src/sim/stress';
import { TICK_RATE, World } from '../src/sim/world';

const make = (level: Level | null) => {
  const w = new World(parseMap(mapJson), parseTerrain(terrainJson), parseUnits(unitsJson), parseWeapons(weaponsJson));
  w.difficulty = level;
  w.reset();
  return w;
};
/** Runs until the time is up or the battle is over; returns the seconds taken. */
const run = (w: World, seconds: number) => {
  let t = 0;
  while (t < seconds * TICK_RATE && !w.outcome()) {
    w.step();
    w.events.length = 0;
    t++;
  }
  return t / TICK_RATE;
};
const armed = (w: World, team: number) => [...w.squads.values()].filter((s) => s.team === team && s.def.weapon);
const remove = (w: World, team: number) => {
  for (const u of [...w.units.values()]) if (u.team === team) w.remove(u);
};

describe('computer opponent', () => {
  it('is off unless asked for, and takes over the scripted attackers when on', () => {
    expect(make(null).commanders).toHaveLength(0);
    const w = make('normal');
    expect(w.commanders).toHaveLength(1);
    expect(armed(w, 1).every((s) => s.attackAfter === null)).toBe(true);
    w.reset(() => w.spawn('rifle_squad', { x: 30, y: 70 }));
    expect(w.commanders).toHaveLength(0);
  });

  it('knows nothing of a player it has never seen, and does not shell them', () => {
    const w = make('hard');
    run(w, 10);
    const ai = w.commanders[0];
    expect([...ai.squads.keys()].filter((id) => w.squads.get(id)!.team === 0)).toHaveLength(0);
    expect(ai.bases.size).toBe(0);
    expect(w.support.pending).toHaveLength(0);
  });

  it('forgets a squad that is no longer where it was', () => {
    const w = make('normal');
    const ai = w.commanders[0];
    const spy = w.spawn('recon_team', { x: 55, y: 20 }, 0);
    for (const u of w.squadUnits(spy.id)) u.cooldown = 1000;
    run(w, 4);
    expect(ai.squads.has(spy.id)).toBe(true);
    for (const u of w.squadUnits(spy.id)) Object.assign(u, { x: 5, y: 90, goal: null, path: [] });
    run(w, 10);
    expect(ai.squads.has(spy.id)).toBe(false);
  });

  it('spends its income on an army and keeps a scout out', () => {
    const w = make('normal');
    const before = armed(w, 1).length;
    remove(w, 0);
    for (let i = 0; i < 150 * TICK_RATE; i++) w.step();
    expect(armed(w, 1).length).toBeGreaterThan(before);
    expect(w.commanders[0].bases.size).toBeGreaterThan(0);
  });

  it('rebuilds a lost mine', () => {
    const w = make('normal');
    const mine = w.economy.sites(1).find((b) => b.kind === 'mine')!;
    w.destruction.hit(centreOf(mine), { structure: 1e6, splash: 1, ignite: 0 });
    expect(w.economy.sites(1).filter((b) => b.kind === 'mine')).toHaveLength(0);
    w.economy.teams[1].alloy = 600;
    run(w, 90);
    expect(w.economy.sites(1).filter((b) => b.kind === 'mine').length).toBeGreaterThan(0);
  });

  it('plays the same battle again after a restart', () => {
    const w = make('hard');
    const snapshot = () => {
      run(w, 240);
      return JSON.stringify([w.economy.teams, [...w.units.values()].map((u) => [u.x.toFixed(3), u.y.toFixed(3), u.hp])]);
    };
    const first = snapshot();
    w.reset();
    expect(snapshot()).toBe(first);
  }, 60000);

  it('rebuilds somewhere else when a deposit is blocked', () => {
    const w = make('normal');
    const mine = w.economy.sites(1).find((b) => b.kind === 'mine')!;
    w.destruction.hit(centreOf(mine), { structure: 1e6, splash: 1, ignite: 0 });
    for (let y = mine.y; y < mine.y + mine.h; y++) for (let x = mine.x; x < mine.x + mine.w; x++) w.grid.setObstacle(x, y, 'rock');
    w.economy.teams[1].alloy = 600;
    run(w, 120);
    const next = w.economy.sites(1).find((b) => b.kind === 'mine');
    expect(next).toBeDefined();
    expect([next!.x, next!.y]).not.toEqual([mine.x, mine.y]);
  });

  it('does not choose a target it cannot walk to', () => {
    const w = make('normal');
    const ai = w.commanders[0];
    const at = { x: 30, y: 60 };
    for (let d = -8; d <= 8; d++) {
      for (const [x, y] of [[at.x + d, at.y - 8], [at.x + d, at.y + 8], [at.x - 8, at.y + d], [at.x + 8, at.y + d]]) w.grid.setObstacle(x, y, 'rock');
    }
    ai.squads.set(999, { at, type: 'truck', tick: 0 });
    const wave = { squads: [armed(w, 1)[0].id], phase: 'attack' as const, since: 0, strength: 100, target: null, chosen: 0 };
    expect(ai.choose(wave, 100)?.squad).toBeUndefined();
  });

  it('answers a raid on its buildings', () => {
    const w = make('normal');
    const pump = centreOf(w.economy.sites(1).find((b) => b.kind === 'pump')!);
    const raider = w.spawn('rifle_squad', { x: pump.x - 6, y: pump.y + 4 }, 0);
    run(w, 8);
    expect(armed(w, 1).some((s) => s.attack === raider.id)).toBe(true);
  });

  it('keeps broken squads out of its attacks', () => {
    const w = make('hard');
    for (const s of armed(w, 1)) Object.assign(s, { broken: true, morale: 0 });
    w.tick = 200 * TICK_RATE;
    w.commanders[0].step();
    expect(w.commanders[0].wave).toBeNull();
  });

  it('stops giving orders once its HQ is gone', () => {
    const w = make('hard');
    w.destruction.hit(centreOf(w.economy.hq(1)!), { structure: 1e6, splash: 1, ignite: 0 });
    w.commanders[0].step();
    expect(w.commanders[0].squads.size).toBe(0);
    expect(w.outcome()).toBe('won');
  });

  for (const [strong, side] of [['hard on the far bank', 1], ['hard on the near bank', 0]] as const) {
    it(`beats easy with ${strong}`, () => {
      // Not every seed finishes: of eight matches, Hard won six, Easy one, and one ran out of time.
      const w = make(null);
      w.command(side, 'hard');
      w.command(1 - side, 'easy');
      const took = run(w, 1800);
      console.log(strong, Math.round(took), 's', w.outcome());
      expect(w.outcome()).toBe(side === 0 ? 'won' : 'lost');
    }, 180000);
  }

  it('thinks quickly', () => {
    const w = make('hard');
    musterStress(w);
    const ai = w.commanders[0];
    let spent = 0;
    for (let i = 0; i < 20; i++) {
      w.tick = (i + 1) * 100;
      const before = performance.now();
      ai.step();
      spent += performance.now() - before;
    }
    expect(spent / 20).toBeLessThan(20);
  });

  for (const level of ['easy', 'normal', 'hard'] as const) {
    it(`beats a player who does nothing, on ${level}`, () => {
      const w = make(level);
      // Easy takes its time; the point is that it gets there.
      const took = run(w, level === 'easy' ? 2700 : 1500);
      console.log(level, 'took', Math.round(took), 's, waves', w.commanders[0].wavesSent, 'outcome', w.outcome());
      expect(w.outcome()).toBe('lost');
    }, 120000);
  }
});

describe('computer opponent in the air', () => {
  const rich = (w: World) => Object.assign(w.economy.teams[1], { alloy: 3000, fuel: 1500, ammo: 600 });
  const has = (w: World, type: string) => [...w.squads.values()].some((s) => s.team === 1 && s.type === type);
  const built = (w: World, kind: string) => [...w.economy.bases.values()].some((b) => b.team === 1 && b.kind === kind);
  /** A game past its first wave, with money to spare and army enough to guard it. */
  const late = (level: Level) => {
    const w = make(level);
    w.commanders[0].wavesSent = 1;
    for (let i = 0; i < 5; i++) w.spawn('rifle_squad', { x: 30 + i * 3, y: 14 }, 1);
    return w;
  };

  it('builds a pad and flies a drone and a gunship on normal', () => {
    const w = late('normal');
    for (let i = 0; i < 12; i++) {
      rich(w);
      run(w, 10);
    }
    expect(built(w, 'pad')).toBe(true);
    expect(has(w, 'drone')).toBe(true);
    expect(has(w, 'gunship')).toBe(true);
  });

  it('bombs a building it has seen, on normal', () => {
    const w = late('normal');
    for (let i = 0; i < 24; i++) {
      rich(w);
      run(w, 10);
    }
    expect(has(w, 'bomber')).toBe(true);
  });

  it('does not fly on easy', () => {
    const w = late('easy');
    for (let i = 0; i < 8; i++) {
      rich(w);
      run(w, 10);
    }
    expect(built(w, 'pad')).toBe(false);
    expect(has(w, 'gunship')).toBe(false);
  });

  it('buys anti-air only once it has seen an aircraft', () => {
    const w = late('easy');
    rich(w);
    run(w, 30);
    expect(has(w, 'missile_team')).toBe(false);
    // A drone over its own HQ is hard to miss.
    const hq = w.economy.hq(1)!;
    w.spawn('drone', { x: hq.x + 2, y: hq.y + 8 }, 0);
    for (let i = 0; i < 6; i++) {
      rich(w);
      run(w, 10);
    }
    expect(w.commanders[0].seenAir).toBe(true);
    expect(has(w, 'missile_team')).toBe(true);
    expect(built(w, 'turret')).toBe(true);
  });
});

describe('computer opponent and capture points', () => {
  it('sends soldiers to take the fuel station on its side and the tower', () => {
    const w = make('normal');
    for (const u of [...w.units.values()]) if (u.team === 0) w.remove(u);
    // Keeps the battle going with nobody of the player's to fight.
    w.spawn('truck', { x: 30, y: 92 }, 0);
    run(w, 150);
    expect(w.capture.points.filter((p) => p.owner === 1).length).toBeGreaterThan(0);
  });
});
