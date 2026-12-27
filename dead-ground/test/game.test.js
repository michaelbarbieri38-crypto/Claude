// Rule tests:  node --test dead-ground/test/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const DG = require('../tools/load');

const { T, TILE } = DG;

// An open, featureless field with the two sides' squads placed by hand.
function arena(factions = ['compact', 'cantons'], opts = {}) {
  const g = DG.createGame({ seed: 5, factions, empty: true, recordEvents: true, ...opts });
  g.map.tiles.fill(T.GROUND);
  g.map.buildingAt.fill(-1);
  g.map.buildings.length = 0;
  g.points.forEach((p) => { p.x = -100; });
  for (const t of g.teams) t.supportCd = 0;
  return g;
}
const run = (g, seconds) => { for (let i = 0; i < seconds * 10; i++) DG.step(g); };
const alive = (s) => DG.aliveMen(s);

test('maps are rotationally symmetric and every objective is reachable', () => {
  for (const theme of DG.THEMES) for (let seed = 1; seed <= 12; seed++) {
    const m = DG.createMap(seed, theme);
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
      assert.strictEqual(m.tiles[y * m.w + x], m.tiles[(m.h - 1 - y) * m.w + (m.w - 1 - x)], `${theme} ${seed} at ${x},${y}`);
    }
    for (const goal of [...m.points, m.hq[1]]) {
      for (const vehicle of [false, true]) {
        assert.ok(DG.findPath(m, m.hq[0].x, m.hq[0].y, goal.x, goal.y, vehicle), `${theme} ${seed} unreachable`);
      }
    }
  }
});

test('the same seed replays the same match', () => {
  const play = () => {
    const g = DG.runMatch({ seed: 42, factions: ['cantons', 'directorate'] });
    return [g.winner, g.time, g.teams[0].tickets, g.teams[1].tickets, g.teams[0].stats.killed];
  };
  assert.deepStrictEqual(play(), play());
});

test('walls only protect against fire from their side', () => {
  const g = arena();
  g.map.tiles[20 * g.map.w + 10] = T.WALL;
  const fromNorth = DG.coverAt(g.map, 10.5, 21.5, 10.5, 10);
  const fromSouth = DG.coverAt(g.map, 10.5, 21.5, 10.5, 40);
  assert.ok(fromNorth > 0.5);
  assert.strictEqual(fromSouth, 0);
});

test('buildings block sight, but not from inside them', () => {
  const g = arena();
  const m = g.map;
  m.buildings.push({ id: 0, x: 10, y: 20, w: 3, h: 3, hp: 500, maxHp: 500, ruined: false });
  for (let y = 20; y < 23; y++) for (let x = 10; x < 13; x++) { m.tiles[y * m.w + x] = T.BUILDING; m.buildingAt[y * m.w + x] = 0; }
  assert.strictEqual(DG.lineOfSight(m, 11.5, 15, 11.5, 28), 0);
  assert.ok(DG.lineOfSight(m, 11.5, 21.5, 11.5, 28) > 0);
});

test('soldiers choose the cover near where they are sent', () => {
  const g = arena();
  for (let x = 18; x < 24; x++) g.map.tiles[40 * g.map.w + x] = T.TRENCH;
  const s = DG.spawnSquad(g, 0, 'c_rifles', 21, 48);
  DG.order(g, 0, { type: 'move', squad: s.id, x: 21, y: 40.5 });
  run(g, 14);
  const inTrench = s.men.filter((m) => g.map.tiles[(m.y | 0) * g.map.w + (m.x | 0)] === T.TRENCH).length;
  assert.ok(inTrench >= 4, `only ${inTrench} took the trench`);
});

test('machine gun fire suppresses and a squad in the open breaks', () => {
  const g = arena(['directorate', 'cantons']);
  const mg = DG.spawnSquad(g, 0, 'd_mg', 26, 45);
  const mob = DG.spawnSquad(g, 1, 'f_militia', 26, 35);
  let pinned = false, broke = false;
  for (let i = 0; i < 300; i++) {
    DG.step(g);
    pinned = pinned || mob.supp > 60;
    broke = broke || mob.broken;
  }
  assert.ok(pinned, 'never pinned');
  assert.ok(broke, 'never broke');
  assert.ok(alive(mg) >= 2);
});

test('rifles cannot scratch a tank, anti-armour weapons can', () => {
  const g = arena(['compact', 'directorate']);
  const tank = DG.spawnSquad(g, 1, 'd_mauler', 26, 30);
  for (const w of tank.men[0].weapons) w.left = 0; // disarmed
  DG.spawnSquad(g, 0, 'c_rifles', 26, 39);
  run(g, 25);
  assert.ok(tank.men[0].hp > tank.def.hp - 40, `rifles did ${tank.def.hp - tank.men[0].hp}`);
  DG.spawnSquad(g, 0, 'c_javelin', 30, 40);
  run(g, 25);
  assert.ok(tank.men[0].hp < tank.def.hp - 150, 'javelin had no effect');
});

test('explosions damage and eventually collapse buildings', () => {
  const g = arena();
  const m = g.map;
  m.buildings.push({ id: 0, x: 20, y: 20, w: 2, h: 2, hp: 300, maxHp: 300, ruined: false });
  for (let y = 20; y < 22; y++) for (let x = 20; x < 22; x++) { m.tiles[y * m.w + x] = T.BUILDING; m.buildingAt[y * m.w + x] = 0; }
  const s = DG.spawnSquad(g, 1, 'f_militia', 21, 24);
  DG.order(g, 1, { type: 'move', squad: s.id, x: 21, y: 21, building: 0 });
  run(g, 6);
  assert.strictEqual(s.building, 0, 'squad should be inside');
  for (let i = 0; i < 4; i++) DG.explode(g, 21, 21, { dmg: 130, blast: 2.5, ap: 0, supp: 40, key: 'fieldgun' }, 0, null);
  assert.ok(m.buildings[0].ruined);
  assert.strictEqual(s.building, -1);
  assert.strictEqual(m.tiles[20 * m.w + 20], T.RUBBLE);
});

test('flags are captured and drain the other side', () => {
  const g = arena();
  Object.assign(g.points[0], { x: 26, y: 40 });
  DG.spawnSquad(g, 0, 'c_rifles', 26, 40);
  run(g, 14);
  assert.strictEqual(g.points[0].owner, 0);
  const before = g.teams[1].tickets;
  run(g, 10);
  assert.ok(g.teams[1].tickets < before);
  assert.strictEqual(g.teams[0].tickets, DG.RULES.tickets);
});

test('recruiting costs supply, respects the population cap and deploys at base', () => {
  const g = arena();
  g.teams[0].req = 10000;
  assert.strictEqual(DG.order(g, 0, { type: 'buy', unit: 'f_militia' }), false, 'wrong faction');
  let bought = 0;
  for (let i = 0; i < 40; i++) {
    if (DG.order(g, 0, { type: 'buy', unit: 'c_rifles' })) bought++;
    run(g, 9);
  }
  assert.strictEqual(bought, Math.floor(DG.popCap(g, 0) / DG.UNITS.c_rifles.pop));
  assert.ok(DG.popUsed(g, 0) <= DG.popCap(g, 0));
});

test('squads refill only near a supply site', () => {
  const g = arena();
  const s = DG.spawnSquad(g, 0, 'c_rifles', 26, 40);
  for (let i = 0; i < 3; i++) DG.removeSoldier(g, s.men.filter((m) => m.alive)[0], null, true);
  run(g, 1);
  DG.order(g, 0, { type: 'reinforce', squad: s.id });
  run(g, 10);
  assert.strictEqual(alive(s), 3);
  DG.order(g, 0, { type: 'retreat', squad: s.id });
  run(g, 40);
  assert.strictEqual(alive(s), 6);
});

test('a squad wiped out with wounded left behind is removed', () => {
  const g = arena();
  const s = DG.spawnSquad(g, 0, 'c_rifles', 26, 40);
  for (const m of s.men) { m.alive = false; m.down = 20; }
  run(g, 1);
  assert.ok(!g.squads.includes(s));
  assert.strictEqual(DG.popUsed(g, 0), 0);
});

test('engineers build a forward post that raises the cap and accepts recruits', () => {
  const g = arena();
  const e = DG.spawnSquad(g, 0, 'c_engineers', 26, 55);
  const cap = DG.popCap(g, 0);
  assert.ok(DG.order(g, 0, { type: 'build', squad: e.id, what: 'fob', x: 26, y: 48 }));
  run(g, 45);
  assert.strictEqual(DG.popCap(g, 0), cap + DG.RULES.fobPopBonus);
  assert.strictEqual(DG.supplySites(g, 0).length, 2);
});

test('mines go off under the enemy', () => {
  const g = arena();
  g.mines.push({ team: 0, x: 26.5, y: 40.5, spotted: false });
  const s = DG.spawnSquad(g, 1, 'f_militia', 26, 36);
  DG.order(g, 1, { type: 'move', squad: s.id, x: 26.5, y: 46 });
  run(g, 8);
  assert.strictEqual(g.mines.length, 0);
  assert.ok(s.men.some((m) => !m.alive || m.hp < m.maxHp));
});

test('support strikes cost supply, cool down and cannot hit the enemy base', () => {
  const g = arena();
  g.teams[0].req = 1000;
  const hq = g.map.hq[1];
  assert.strictEqual(DG.order(g, 0, { type: 'support', x: hq.x, y: hq.y }), false);
  assert.strictEqual(DG.order(g, 0, { type: 'support', x: 26, y: 38 }), true);
  assert.strictEqual(DG.order(g, 0, { type: 'support', x: 26, y: 38 }), false);
  assert.ok(g.teams[0].req < 1000);
});

test('every unit and faction entry refers to things that exist', () => {
  for (const [key, u] of Object.entries(DG.UNITS)) {
    assert.ok(DG.FACTIONS[u.faction], key);
    assert.ok(DG.FACTIONS[u.faction].units.includes(key), `${key} cannot be recruited`);
    for (const w of u.men.concat(u.extra || []).join('+').split('+')) assert.ok(DG.WEAPONS[w], `${key}: ${w}`);
    for (const b of u.builds || []) assert.ok(DG.STRUCTURES[b], `${key}: ${b}`);
  }
  assert.ok(TILE.length >= 13);
});

test('every squad type can be fielded, ordered and fought without errors', () => {
  const ids = Object.keys(DG.FACTIONS);
  for (const a of ids) for (const b of ids) {
    const g = arena([a, b]);
    DG.FACTIONS[a].units.forEach((u, i) => DG.spawnSquad(g, 0, u, 8 + i * 4.5, 42));
    DG.FACTIONS[b].units.forEach((u, i) => DG.spawnSquad(g, 1, u, 8 + i * 4.5, 32));
    for (const s of g.squads) DG.order(g, s.team, { type: 'move', squad: s.id, x: s.x, y: 37 });
    run(g, 40);
    for (const s of g.squads) for (const m of s.men) {
      assert.ok(Number.isFinite(m.x) && Number.isFinite(m.y) && Number.isFinite(m.hp), `${s.key} has a bad number`);
    }
  }
});
