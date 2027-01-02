// Plays the built game in a real browser: select, move, camera and pause.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build, preview } from 'vite';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

/** Centres the camera on an enemy rifle squad and returns where one soldier is drawn. */
function enemyOnScreen(page) {
  return page.evaluate(() => {
    const { world, rig, input } = window.game;
    const u = [...world.units.values()].find((x) => x.team === 1 && !x.down && x.def.kind === 'infantry');
    rig.moveTo(u.x, u.y);
    // As if a scout had eyes on them; fog of war has its own checks.
    u.revealedUntil = Number.MAX_SAFE_INTEGER;
    const p = rig.target.clone().set(u.x, world.grid.level(Math.floor(u.x), Math.floor(u.y)) * 0.55 + 0.4, u.y);
    return input.toScreen(p);
  });
}

/** Normal is the default, the choice is kept, and the enemy acts on its own. */
async function difficulty(page, name) {
  await page.reload();
  await page.waitForFunction(() => window.game?.world.tick > 5);
  const level = () => page.evaluate(() => window.game.world.difficulty);
  assert.equal(await level(), 'normal', `${name}: normal by default`);
  assert.equal(await page.evaluate(() => window.game.world.commanders.length), 1, `${name}: computer opponent`);
  if (await page.locator('#help').isHidden()) await page.locator('#help-toggle').click();
  await page.locator('#levels button[data-level="hard"]').click();
  assert.equal(await level(), 'hard', `${name}: picks hard`);
  const box = await page.locator('#levels button[data-level="hard"]').boundingBox();
  const view = page.viewportSize();
  assert.ok(box && box.x >= 0 && box.x + box.width <= view.width && box.y + box.height <= view.height, `${name}: picker on screen`);
  await page.screenshot({ path: `e2e/${name}-levels.png` });
  await page.reload();
  await page.waitForFunction(() => window.game?.world.tick > 5);
  assert.equal(await level(), 'hard', `${name}: choice is kept`);
  await page.evaluate(() => localStorage.setItem('cinderline.difficulty', 'nonsense'));
  await page.reload();
  await page.waitForFunction(() => window.game?.world.tick > 5);
  assert.equal(await level(), 'normal', `${name}: a bad saved choice means normal`);
  const sent = await page.evaluate(() => {
    const { world } = window.game;
    for (let i = 0; i < 200 * 20; i++) world.step();
    world.events.length = 0;
    return world.commanders[0].wavesSent;
  });
  assert.ok(sent >= 1, `${name}: the enemy attacks`);
  // The other checks place things by hand, so the enemy goes back to its script.
  await page.evaluate(() => {
    window.game.world.difficulty = null;
    window.game.world.reset();
    if (!document.getElementById('help').hidden) document.getElementById('help-toggle').click();
  });
}

/** The enemy starts hidden; a scout finds their base. */
async function fog(page, name) {
  const start = await page.evaluate(() => {
    const { world, rig } = window.game;
    world.reset();
    rig.moveTo(24, 74);
    const enemies = [...world.units.values()].filter((u) => u.team === 1);
    return { shown: enemies.filter((u) => world.vision.sees(0, u)).length, bases: world.vision.discovered.size };
  });
  assert.deepEqual(start, { shown: 0, bases: 0 }, `${name}: the enemy starts hidden`);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `e2e/${name}-fog.png` });
  await page.evaluate(() => {
    const { world, rig } = window.game;
    world.spawn('recon_team', { x: 58, y: 16 });
    rig.moveTo(58, 14);
  });
  await page.waitForFunction(() => window.game.world.vision.discovered.size > 0);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `e2e/${name}-scouting.png` });
  await page.evaluate(() => window.game.world.reset());
}

/** Attack by right-click, watch a firefight, then finish the battle and start again. */
async function combat(page) {
  const mustered = await page.evaluate(() => {
    window.game.world.reset();
    return window.game.world.units.size;
  });
  await page.evaluate(() => {
    const { world, input } = window.game;
    input.selectAll();
    world.orderMove([...input.selected], { x: 27, y: 58 });
    for (let i = 0; i < 400; i++) world.step();
  });
  const foe = await enemyOnScreen(page);
  await page.waitForTimeout(150);
  await page.mouse.click(foe.x, foe.y, { button: 'right' });
  assert.ok(await page.evaluate(() => [...window.game.world.squads.values()].some((s) => s.team === 0 && s.attack !== null)), 'right-click attacks');
  const wounded = await page.evaluate(() => {
    const { world, rig } = window.game;
    for (let i = 0; i < 1200; i++) {
      world.step();
      const units = [...world.units.values()];
      if (i > 200 && units.some((u) => u.down) && units.some((u) => u.suppression > 0.4)) break;
    }
    const down = [...world.units.values()].find((u) => u.down);
    if (down) rig.moveTo(down.x, down.y);
    return world.units.size;
  });
  assert.ok(wounded < mustered, 'there were casualties');
  await page.evaluate(() => window.game.rig.zoomBy(0.7));
  await page.waitForTimeout(250);
  await page.screenshot({ path: 'e2e/fight.png' });

  await page.evaluate(() => {
    const { world } = window.game;
    const hq = world.economy.hq(1);
    for (let i = 0; i < 20; i++) world.destruction.hit({ x: hq.x + 0.5, y: hq.y + 0.5 }, { structure: 100, ignite: 0, splash: 1.4 });
  });
  await page.locator('#result').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#result-title').textContent(), 'VICTORY');
  await page.locator('#again').click();
  await page.locator('#result').waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => window.game.world.units.size), mustered, 'restart restores everyone');
}

/** Puts the first rifle squad under heavy fire from the north, selected and in view. */
function underFire(page) {
  return page.evaluate(() => {
    const { world, rig, input } = window.game;
    world.reset();
    input.cancelModes();
    const squad = [...world.squads.values()].find((s) => s.type === 'rifle_squad' && s.team === 0);
    input.select([squad.id]);
    const c = world.squadCentre(squad.id);
    for (const u of world.squadUnits(squad.id)) {
      Object.assign(u, { suppression: 1, pinned: true, threat: { x: c.x, y: c.y - 10 }, threatAge: 0 });
    }
    rig.moveTo(c.x, c.y);
    return squad.id;
  });
}

/** The orders that come with being shot at. */
async function tactics(page) {
  await underFire(page);
  await page.locator('#a-fallback').waitFor({ state: 'visible' });
  await page.keyboard.press('KeyR');
  assert.equal(await page.evaluate(() => window.game.world.smoke.clouds.length), 1, 'fall back throws smoke');
  await page.evaluate(() => { for (let i = 0; i < 30; i++) window.game.world.step(); });
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'e2e/smoke-cloud.png' });

  await page.keyboard.press('KeyV');
  assert.ok(await page.evaluate(() => [...window.game.input.selected].every((id) => window.game.world.squads.get(id).overwatch)), 'V sets overwatch');
  assert.equal(await page.locator('#a-overwatch').getAttribute('aria-pressed'), 'true');

  // A mortar strike on an enemy the recon team can see.
  await page.evaluate(() => {
    const { world, input } = window.game;
    world.reset();
    input.selected.clear();
    world.spawn('recon_team', { x: 30, y: 71 });
    world.economy.teams[0].alloy = 500;
  });
  await page.keyboard.press('KeyM');
  await page.locator('#mode').waitFor({ state: 'visible' });
  const spot = await onScreen(page, 30, 64);
  await page.mouse.click(spot.x, spot.y);
  assert.equal(await page.evaluate(() => window.game.world.support.pending.length), 1, 'mortar called');
  await page.locator('#mode').waitFor({ state: 'hidden' });
  await page.screenshot({ path: 'e2e/strike-warning.png' });
  await page.evaluate(() => { for (let i = 0; i < 100; i++) window.game.world.step(); });
  await page.waitForTimeout(150);
  await page.screenshot({ path: 'e2e/strike.png' });

  // Engineers lay sandbags and put up a building, then soldiers move in.
  await page.evaluate(() => {
    const { world, input, rig } = window.game;
    world.reset();
    world.economy.teams[0].alloy = 900;
    const squad = world.spawn('engineer_squad', { x: 30, y: 72 });
    input.select([squad.id]);
    rig.moveTo(30, 70);
  });
  await page.keyboard.press('KeyJ');
  for (const x of [28.5, 29.5, 30.5]) {
    const tile = await onScreen(page, x, 68.5);
    await page.mouse.click(tile.x, tile.y);
  }
  await page.locator('#mode-done').click();
  await page.keyboard.press('KeyK');
  const mine = await onScreen(page, 33.5, 68.5);
  await page.mouse.click(mine.x, mine.y);
  await page.keyboard.press('Escape');
  await page.keyboard.press('KeyU');
  const plot = await onScreen(page, 29, 74);
  await page.mouse.click(plot.x, plot.y);
  assert.equal(await page.evaluate(() => window.game.world.engineering.works.size), 5, 'five jobs ordered');
  await page.evaluate(() => { for (let i = 0; i < 1600; i++) window.game.world.step(); });
  assert.deepEqual(
    await page.evaluate(() => {
      const e = window.game.world.engineering;
      return [e.works.size, e.sandbags.size, e.mines.length, e.garrisons.size];
    }),
    [0, 3, 1, 1],
    'everything got built',
  );
  await page.evaluate(() => {
    const { world, input } = window.game;
    input.select([[...world.squads.values()].find((s) => s.type === 'rifle_squad' && s.team === 0).id]);
  });
  const door = await onScreen(page, 28.6, 73.6, 2.15);
  await page.mouse.click(door.x, door.y, { button: 'right' });
  await page.evaluate(() => { for (let i = 0; i < 300; i++) window.game.world.step(); });
  assert.ok(await page.evaluate(() => window.game.world.squadUnits([...window.game.input.selected][0]).every((u) => u.inside !== null)), 'right-click moves in');
  await page.locator('#a-leave').waitFor({ state: 'visible' });
  await onScreen(page, 30, 71);
  await page.screenshot({ path: 'e2e/engineers.png' });
  await page.keyboard.press('KeyO');
  assert.ok(await page.evaluate(() => window.game.world.squadUnits([...window.game.input.selected][0]).every((u) => u.inside === null)), 'O moves out');
}

/** Where a spot on flat ground is drawn, after centring the camera on it. */
async function onScreen(page, x, y, height = 0) {
  await page.evaluate(([x, y]) => window.game.rig.moveTo(x, y), [x, y]);
  await page.waitForTimeout(500);
  return page.evaluate(([x, y, h]) => {
    const { rig, input } = window.game;
    return input.toScreen(rig.target.clone().set(x, h, y));
  }, [x, y, height]);
}

/** Buy, place and route with the mouse. */
async function economy(page) {
  await page.evaluate(() => {
    window.game.world.reset();
    window.game.input.selected.clear();
  });
  const hq = await onScreen(page, 37.5, 88, 2.1);
  await page.mouse.click(hq.x, hq.y);
  await page.locator('#base').waitFor({ state: 'visible' });
  const squads = await page.evaluate(() => window.game.world.squads.size);
  await page.locator('#buy button', { hasText: 'Rifles' }).click();
  await page.screenshot({ path: 'e2e/shop.png' });
  await page.evaluate(() => { for (let i = 0; i < 220; i++) window.game.world.step(); });
  assert.equal(await page.evaluate(() => window.game.world.squads.size), squads + 1, 'bought squad arrives');

  await page.locator('#place button', { hasText: 'Cache' }).click();
  await page.locator('#mode').waitFor({ state: 'visible' });
  const spot = await onScreen(page, 30, 68);
  await page.evaluate(() => window.game.world.spawn('recon_team', { x: 30, y: 71 }));
  await page.mouse.click(spot.x, spot.y);
  const caches = () => page.evaluate(() => [...window.game.world.economy.bases.values()].filter((b) => b.kind === 'cache' && b.team === 0).length);
  assert.equal(await caches(), 2, 'cache placed');
  await page.locator('#mode').waitFor({ state: 'hidden' });

  const site = await onScreen(page, 30, 68, 2.1);
  await page.mouse.click(site.x, site.y);
  await page.locator('#site').waitFor({ state: 'visible' });
  await page.locator('#route-edit').click();
  const via = await onScreen(page, 26, 68);
  await page.mouse.click(via.x, via.y);
  await page.locator('#mode-done').click();
  assert.equal(await page.evaluate(() => window.game.world.logistics.routes.size), 1, 'route set');
  await page.screenshot({ path: 'e2e/route.png' });
  await page.locator('#route-auto').click();
  assert.equal(await page.evaluate(() => window.game.world.logistics.routes.size), 0, 'route cleared');

  // One mode at a time, and Esc backs out. Alloy arrives in real time, so don't count on it.
  await page.evaluate(() => (window.game.world.economy.teams[0].alloy = 500));
  await page.keyboard.press('KeyB');
  await page.locator('#place button', { hasText: 'Mine' }).click();
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => window.game.input.placing), null, 'Esc cancels placing');

  // Enemy base and supply, for the eye.
  await page.evaluate(() => window.game.rig.moveTo(58, 10));
  await page.waitForTimeout(800);
  await page.screenshot({ path: 'e2e/enemy-base.png' });
}

/** Selects the player's tank and returns where the face of the lone building is drawn. */
function aimAtBuilding(page) {
  return page.evaluate(() => {
    const { world, rig, input } = window.game;
    input.select([...world.squads.values()].filter((s) => s.type === 'battle_tank' && s.team === 0).map((s) => s.id));
    rig.moveTo(76, 35.5);
    return input.toScreen(rig.target.clone().set(75.5, 1.2, 35.5));
  });
}

const tankAim = () => [...window.game.world.units.values()].find((u) => u.team === 0 && u.def.weapon === 'cannon').fireAt;

/** Fire orders by mouse, then damage of every kind for the screenshots. */
async function destruction(page) {
  await page.evaluate(() => window.game.world.reset());
  for (let turn = 0; turn < 4; turn++) {
    const face = await aimAtBuilding(page);
    await page.waitForTimeout(150);
    await page.keyboard.press('KeyG');
    await page.mouse.click(face.x, face.y);
    const aim = await page.evaluate(tankAim);
    assert.ok(aim && aim.structure >= 0, `rotation ${turn}: clicking a building face targets it`);
    await page.evaluate(() => window.game.rig.rotate(1));
    await page.waitForTimeout(600);
  }
  await page.keyboard.press('KeyG');
  await page.keyboard.press('KeyG');
  assert.equal(await page.evaluate(() => window.game.input.aiming), false, 'G twice stops aiming');
  await page.keyboard.press('KeyG');
  await page.evaluate(() => window.game.input.selected.clear());
  await page.waitForFunction(() => !window.game.input.aiming);

  await page.evaluate(() => {
    const { world, rig } = window.game;
    const cannon = { structure: 100, ignite: 1, splash: 1.4 };
    const hit = (x, y, times = 1) => { for (let i = 0; i < times; i++) world.destruction.hit({ x, y }, cannon); };
    hit(36.5, 61.5, 4); // A building near the player.
    hit(26, 48, 6); // The western bridge.
    for (const [x, y] of [[30, 66], [32, 68], [28, 70], [34, 67], [31, 72]]) hit(x + 0.5, y + 0.5);
    hit(30.5, 76.5);
    hit(33.5, 76.5);
    for (let y = 74; y < 79; y++) for (let x = 46; x < 55; x++) world.destruction.ignite(x, y);
    rig.moveTo(34, 60);
    rig.zoomBy(2);
  });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'e2e/damage.png' });
  await page.evaluate(() => window.game.rig.moveTo(48, 74));
  await page.waitForTimeout(800);
  await page.screenshot({ path: 'e2e/fire.png' });
  await page.evaluate(() => window.game.rig.moveTo(45, 50));
  await page.waitForTimeout(800);
  await page.screenshot({ path: 'e2e/ford.png' });
}

/** The design-size battle on a phone stays within the draw-call budget. */
async function stress(page, name) {
  await page.locator('#help-toggle').tap();
  await page.locator('#perf-toggle').tap();
  await page.locator('#stress').tap();
  await page.locator('#help-toggle').tap();
  assert.ok((await page.evaluate(() => window.game.world.units.size)) > 200, `${name}: stress battle`);
  await page.evaluate(() => {
    const { world, rig } = window.game;
    for (let i = 0; i < 500; i++) world.step();
    for (let y = 70; y < 80; y++) for (let x = 46; x < 55; x++) world.destruction.ignite(x, y);
    rig.moveTo(48, 48);
    rig.zoomBy(20);
  });
  await page.waitForTimeout(2500);
  const draws = await page.evaluate(() => window.game.renderer.info.render.calls);
  console.log(`${name}: ${draws} draw calls in the stress battle`);
  assert.ok(draws <= 160, `${name}: ${draws} draw calls`);
  assert.match(await page.locator('#perf').textContent(), /fps .* draws .* quality/);
  await page.screenshot({ path: `e2e/${name}-stress.png` });
}

/** The shop fits the screen, and a cache goes down by finger. */
/** Aircraft: a dozen over the big battle, then buy one, tap it above a soldier and send it off. */
async function air(page, name) {
  await page.evaluate(() => {
    const { world, rig } = window.game;
    for (let i = 0; i < 12; i++) {
      world.spawn(i % 2 ? 'drone' : 'gunship', { x: rig.target.x - 6 + i, y: rig.target.z + (i % 3) }, i < 6 ? 0 : 1);
    }
  });
  await page.waitForTimeout(1500);
  const draws = await page.evaluate(() => window.game.renderer.info.render.calls);
  console.log(`${name}: ${draws} draw calls with 12 aircraft`);
  assert.ok(draws <= 160, `${name}: ${draws} draw calls with aircraft`);

  await page.evaluate(() => {
    const { world, input } = window.game;
    world.difficulty = null;
    world.reset();
    input.selected.clear();
    world.economy.teams[0].alloy = 1000;
    world.economy.teams[0].fuel = 500;
  });
  await page.locator('#base-toggle').tap();
  await page.locator('#buy button', { hasText: 'Gunship' }).tap();
  await page.locator('#base-close').tap();
  await page.evaluate(() => { for (let i = 0; i < 520; i++) window.game.world.step(); });
  // Park it right over a soldier: the tap should take the aircraft, not the man under it.
  const at = await page.evaluate(() => {
    const { world, input, rig } = window.game;
    const ship = [...world.units.values()].find((u) => u.def.kind === 'air');
    const man = [...world.units.values()].find((u) => u.team === 0 && u.def.kind === 'infantry');
    Object.assign(ship, { x: man.x, y: man.y, px: man.x, py: man.y, goal: null, path: [] });
    rig.moveTo(ship.x, ship.y);
    return { id: ship.id, squad: ship.squadId };
  });
  await page.waitForTimeout(1500);
  const spot = await page.evaluate((id) => window.game.input.unitScreen(id), at.id);
  await page.touchscreen.tap(spot.x, spot.y);
  assert.deepEqual(await page.evaluate(() => [...window.game.input.selected]), [at.squad], `${name}: tap picks the aircraft`);
  await page.screenshot({ path: `e2e/${name}-air.png` });
  const before = await page.evaluate((id) => ({ ...window.game.world.units.get(id) }).y, at.id);
  await page.evaluate((squad) => window.game.world.orderMove([squad], { x: 40, y: 50 }), at.squad);
  await page.evaluate(() => { for (let i = 0; i < 60; i++) window.game.world.step(); });
  assert.ok(await page.evaluate((id) => window.game.world.units.get(id).y, at.id) < before - 8, `${name}: the aircraft flies`);
}

async function capture(page, name) {
  await page.evaluate(() => {
    const { world, input, rig } = window.game;
    world.difficulty = null;
    world.reset();
    input.selected.clear();
    const p = world.capture.points[0];
    world.spawn('rifle_squad', { x: p.x, y: p.y + 2 }, 0);
    rig.moveTo(p.x, p.y);
    for (let i = 0; i < 100; i++) world.step();
  });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `e2e/${name}-capturing.png` });
  await page.evaluate(() => { for (let i = 0; i < 150; i++) window.game.world.step(); });
  assert.equal(await page.evaluate(() => window.game.world.capture.points[0].owner), 0, `${name}: the station is taken`);
}

/** A hit off screen raises a warning, and pressing it goes there. */
async function alarm(page, name) {
  const raise = () => page.evaluate(() => {
    const { world, input, rig } = window.game;
    world.difficulty = null;
    world.reset();
    input.selected.clear();
    rig.moveTo(20, 85);
    const squad = world.spawn('rifle_squad', { x: 80, y: 12 }, 0);
    world.hurt(world.squadUnits(squad.id)[0], 1);
  });
  await raise();
  await page.locator('#alert').waitFor({ state: 'visible' });
  await page.screenshot({ path: `e2e/${name}-alert.png` });
  // The screenshot can outlast the warning on a slow machine, so raise a fresh one,
  // then measure and press it in one step: frames here are too slow for a timed tap.
  await raise();
  const pressed = await (await page.waitForFunction(() => {
    const el = document.querySelector('#alert');
    if (el.hidden) return false;
    const r = el.getBoundingClientRect();
    const clear = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el;
    el.click();
    const { x, z } = window.game.rig.target;
    return { height: r.height, clear, x, z, hidden: el.hidden };
  })).jsonValue();
  assert.ok(pressed.height >= 40 && pressed.clear, `${name}: alert size, with nothing over it`);
  assert.ok(Math.abs(pressed.x - 80) < 2 && Math.abs(pressed.z - 12) < 2, `${name}: alert jumps there`);
  assert.ok(pressed.hidden, `${name}: alert goes once pressed`);
}

/** A veteran squad can be named from the list or by typing, and typing gives no orders. */
async function veteran(page, name) {
  await page.evaluate(() => {
    const { world, input, rig } = window.game;
    world.difficulty = null;
    world.reset();
    input.selected.clear();
    const squad = world.spawn('rifle_squad', { x: 30, y: 74 }, 0);
    squad.damageDone = 250;
    input.selected.add(squad.id);
    rig.moveTo(30, 74);
  });
  await page.locator('#a-name').tap();
  await page.locator('#namer').waitFor({ state: 'visible' });
  const size = page.viewportSize();
  for (const el of await page.locator('#namer button, #namer input').all()) {
    const b = await el.boundingBox();
    assert.ok(b && b.x >= 0 && b.y >= 0 && b.x + b.width <= size.width && b.y + b.height <= size.height, `${name}: namer on screen`);
    assert.ok(b.height >= 40, `${name}: namer target size`);
  }
  await page.screenshot({ path: `e2e/${name}-naming.png` });
  const title = () => page.evaluate(() => window.game.world.squads.get([...window.game.input.selected][0]).title);
  await page.locator('#namer-list button', { hasText: 'Ravens' }).tap();
  assert.equal(await title(), 'Ravens', `${name}: picked a name`);
  await page.locator('#a-name').tap();
  await page.locator('#namer-input').pressSequentially('grit map');
  await page.locator('#namer-input').press('Enter');
  assert.equal(await title(), 'grit map', `${name}: typed a name`);
  assert.equal(await page.evaluate(() => [...window.game.input.selected].length), 1, `${name}: typing leaves the selection`);
  await page.locator('#squads .card', { hasText: 'grit map' }).waitFor();
}

/** Bomber, transport and sweep, by their buttons. */
async function heavies(page, name) {
  await page.evaluate(() => {
    const { world, input, rig } = window.game;
    world.difficulty = null;
    world.reset();
    input.selected.clear();
    const ship = world.spawn('transport', { x: 30, y: 74 }, 0);
    world.spawn('rifle_squad', { x: 30, y: 72 }, 0);
    input.selected.add(ship.id);
    rig.moveTo(30, 74);
  });
  const run = (seconds) => page.evaluate((n) => { for (let i = 0; i < n * 20; i++) window.game.world.step(); }, seconds);
  await page.locator('#a-load').tap();
  await run(4);
  assert.equal(await page.evaluate(() => [...window.game.world.units.values()].filter((u) => u.cargo).length), 1, `${name}: loaded`);
  await page.locator('#a-unload').tap();
  assert.equal(await page.evaluate(() => [...window.game.world.units.values()].filter((u) => u.cargo).length), 0, `${name}: unloaded`);
  await page.evaluate(() => {
    const { world, input, rig } = window.game;
    input.selected.clear();
    input.selected.add(world.spawn('drone', { x: 34, y: 74 }, 0).id);
    world.spawn('bomber', { x: 26, y: 74 }, 0);
    rig.moveTo(30, 74);
  });
  await page.locator('#a-sweep').tap();
  await page.locator('#mode').waitFor({ state: 'visible' });
  await page.waitForTimeout(500);
  await page.touchscreen.tap(page.viewportSize().width * 0.5, page.viewportSize().height * 0.45);
  // Trucks deliver fuel all the while, so look for the sweep itself, not the bill.
  await run(3);
  assert.equal(await page.evaluate(() => window.game.world.air.sweeps.length), 1, `${name}: swept`);
  await page.screenshot({ path: `e2e/${name}-heavies.png` });
}

async function shop(page, name, viewport) {
  await page.evaluate(() => { window.game.world.reset(); window.game.input.selected.clear(); window.game.input.cancelModes(); });
  await page.locator('#base-toggle').tap();
  await page.locator('#base').waitFor({ state: 'visible' });
  for (const el of await page.locator('#base button').all()) {
    const b = await el.boundingBox();
    assert.ok(b && b.x >= 0 && b.y >= 0 && b.x + b.width <= viewport.width && b.y + b.height <= viewport.height, `${name}: shop button on screen`);
    assert.ok(b.height >= 40 && b.width >= 40, `${name}: shop button size`);
  }
  await page.screenshot({ path: `e2e/${name}-shop.png` });
  await page.locator('#place button', { hasText: 'Cache' }).tap();
  await page.evaluate(() => window.game.world.spawn('recon_team', { x: 30, y: 71 }));
  const spot = await onScreen(page, 30, 68);
  await page.touchscreen.tap(spot.x, spot.y);
  assert.equal(await page.evaluate(() => window.game.world.economy.sites(0).filter((b) => b.kind === 'cache').length), 2, `${name}: cache placed by tap`);
}

/** The same game driven only by fingers on an emulated phone. */
async function phone(url, viewport, name) {
  const context = await browser.newContext({ ...devices['iPhone 13'], viewport });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForFunction(() => window.game?.world.tick > 5);
  await difficulty(page, name);
  const cdp = await context.newCDPSession(page);
  const touch = (type, points) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  const swipe = async (from, to) => {
    await touch('touchStart', from);
    for (let i = 1; i <= 6; i++) {
      await touch('touchMove', from.map(([x, y], k) => [x + ((to[k][0] - x) * i) / 6, y + ((to[k][1] - y) * i) / 6]));
    }
    await touch('touchEnd', []);
  };
  const read = (fn) => page.evaluate(fn);
  const selected = () => read(() => window.game.input.selected.size);
  const camera = () => read(() => ({ x: window.game.rig.target.x, z: window.game.rig.target.z, zoom: window.game.rig.zoom }));
  const { width: w, height: h } = viewport;
  await page.screenshot({ path: `e2e/${name}.png` });

  // Every control sits fully on screen, and the buttons are finger sized.
  for (const sel of ['#toolbar button', '#minimap', '#help-toggle', '#base-toggle', '#clock', '#stocks']) {
    for (const el of await page.locator(sel).all()) {
      const b = await el.boundingBox();
      assert.ok(b && b.x >= 0 && b.y >= 0 && b.x + b.width <= w && b.y + b.height <= h, `${name}: ${sel} on screen`);
      if (sel === '#toolbar button') assert.ok(b.height >= 44 && b.width >= 40, `${name}: ${sel} size`);
    }
  }

  // Tap a squad, then tap the ground to send it there.
  const at = await read(() => {
    const { world, rig, input } = window.game;
    const u = [...world.units.values()].find((x) => world.squads.get(x.squadId).type === 'recon_team');
    rig.moveTo(u.x, u.y);
    const p = rig.target.clone().set(u.x, 0, u.y);
    p.y = world.grid.level(Math.floor(u.x), Math.floor(u.y)) * 0.55 + 0.4;
    return { ...input.toScreen(p), squad: u.squadId };
  });
  await page.waitForTimeout(100);
  await page.touchscreen.tap(at.x, at.y);
  assert.equal(await selected(), 1, `${name}: tap selects`);
  // A second, slower tap lets go; slow enough not to count as a double-tap.
  await page.waitForTimeout(600);
  await page.touchscreen.tap(at.x, at.y);
  assert.equal(await selected(), 0, `${name}: tap deselects`);
  await page.waitForTimeout(600);
  await page.touchscreen.tap(at.x, at.y);
  assert.equal(await selected(), 1, `${name}: and selects again`);
  await page.touchscreen.tap(w * 0.7, h * 0.4);
  assert.ok(await read(() => [...window.game.world.units.values()].some((u) => u.def.weapon && u.goal)), `${name}: tap orders a move`);
  await page.locator('#t-stop').tap();
  assert.ok(await read(() => [...window.game.world.units.values()].every((u) => !u.def.weapon || !u.goal)), `${name}: stop`);

  // One finger pans without ordering anyone.
  let before = await camera();
  await swipe([[w * 0.5, h * 0.5]], [[w * 0.3, h * 0.4]]);
  let after = await camera();
  assert.ok(Math.hypot(after.x - before.x, after.z - before.z) > 2, `${name}: drag pans`);
  assert.ok(await read(() => [...window.game.world.units.values()].every((u) => !u.def.weapon || !u.goal)), `${name}: drag is not a tap`);

  // Pinching in zooms out.
  before = await camera();
  await swipe([[w * 0.2, h * 0.45], [w * 0.8, h * 0.45]], [[w * 0.4, h * 0.45], [w * 0.6, h * 0.45]]);
  after = await camera();
  assert.ok(after.zoom > before.zoom * 1.3, `${name}: pinch zooms`);

  // Box mode: drag across the battlefield to take several squads.
  await page.locator('#t-none').tap();
  await read(() => window.game.rig.moveTo(24, 83));
  await read(() => window.game.rig.zoomBy(2));
  await page.waitForTimeout(100);
  await page.locator('#t-box').tap();
  await swipe([[2, 50]], [[w - 2, h - 130]]);
  assert.ok((await selected()) > 1, `${name}: box selects several`);
  await page.locator('#t-all').tap();
  assert.equal(await selected(), 7, `${name}: all`);
  await page.screenshot({ path: `e2e/${name}-selected.png` });

  // Tapping an enemy with squads selected orders an attack.
  const foe = await enemyOnScreen(page);
  await page.waitForTimeout(100);
  await page.touchscreen.tap(foe.x, foe.y);
  assert.ok(await read(() => [...window.game.world.squads.values()].some((s) => s.team === 0 && s.attack !== null)), `${name}: tap attacks`);

  // The Fire button, then a tap, orders the tank to shell a building.
  await read(() => { window.game.world.reset(); window.game.input.selected.clear(); window.game.rig.zoomBy(0.5); });
  await page.waitForFunction(() => document.getElementById('t-fire').disabled);
  const face = await aimAtBuilding(page);
  await page.waitForTimeout(300);
  await page.locator('#t-fire').tap();
  await page.touchscreen.tap(face.x, face.y);
  assert.ok((await read(tankAim))?.structure >= 0, `${name}: fire button`);
  await shop(page, name, viewport);
  await fog(page, name);
  await underFire(page);
  const fallBack = await page.locator('#a-fallback').boundingBox();
  assert.ok(fallBack && fallBack.y >= 0 && fallBack.y + fallBack.height <= h && fallBack.height >= 44, `${name}: fall back button`);
  await page.screenshot({ path: `e2e/${name}-orders.png` });
  await page.locator('#a-fallback').tap();
  assert.equal(await read(() => window.game.world.smoke.clouds.length), 1, `${name}: fall back by tap`);
  await read(() => {
    const { world, input, rig } = window.game;
    world.reset();
    const squad = world.spawn('engineer_squad', { x: 30, y: 72 });
    input.select([squad.id]);
    rig.moveTo(30, 70);
  });
  await page.locator('#a-garrison').waitFor({ state: 'visible' });
  for (const el of await page.locator('#actions button:visible').all()) {
    const b = await el.boundingBox();
    assert.ok(b && b.x >= 0 && b.y >= 0 && b.x + b.width <= w && b.y + b.height <= h && b.height >= 44, `${name}: order button`);
  }
  await page.screenshot({ path: `e2e/${name}-engineers.png` });
  await page.locator('#a-sandbags').tap();
  const bag = await onScreen(page, 30.5, 68.5);
  await page.touchscreen.tap(bag.x, bag.y);
  assert.equal(await read(() => window.game.world.engineering.works.size), 1, `${name}: sandbags by tap`);
  await page.locator('#mode-done').tap();
  await stress(page, name);
  await air(page, name);
  await capture(page, name);
  await heavies(page, name);
  await alarm(page, name);
  await veteran(page, name);
  assert.deepEqual(errors, []);
  await context.close();
}

await build({ logLevel: 'warn' });
const server = await preview({ logLevel: 'warn', preview: { port: 4321 } });
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(`${m.text()} ${m.location().url}`));
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForFunction(() => window.game?.world.tick > 5);
  // The scripted steps place things by hand, so the computer opponent stays out of them.
  await page.evaluate(() => {
    window.game.world.difficulty = null;
    window.game.world.reset();
  });
  const selected = () => page.evaluate(() => window.game.input.selected.size);
  const state = (fn) => page.evaluate(fn);

  await page.screenshot({ path: 'e2e/start.png' });
  await page.keyboard.press('KeyH'); // close help

  // Drag a box over the whole view: every starting squad is there.
  await page.mouse.move(20, 60);
  await page.mouse.down();
  await page.mouse.move(1260, 780, { steps: 5 });
  await page.mouse.up();
  assert.equal(await selected(), 7, 'box selects all of your squads and no enemies');

  // Right-click moves them.
  const before = await state(() => window.game.world.squadCentre([...window.game.input.selected][0]));
  await page.mouse.click(820, 300, { button: 'right' });
  // Game time, not wall time: a slow renderer runs the battle slower than the clock.
  await page.waitForFunction((t) => window.game.world.tick >= t + 50, await state(() => window.game.world.tick), { timeout: 120000 });
  const after = await state(() => window.game.world.squadCentre([...window.game.input.selected][0]));
  assert.ok(Math.hypot(after.x - before.x, after.y - before.y) > 2, 'squads moved');
  await page.screenshot({ path: 'e2e/moving.png' });

  // Space pauses the simulation.
  await page.keyboard.press('Space');
  const tick = await state(() => window.game.world.tick);
  await page.waitForTimeout(400);
  assert.equal(await state(() => window.game.world.tick), tick, 'paused');
  await page.keyboard.press('Space');

  // Group, clear, recall.
  await page.keyboard.press('Alt+Digit1');
  await page.keyboard.press('Escape');
  assert.equal(await selected(), 0);
  await page.keyboard.press('Digit1');
  assert.equal(await selected(), 7, 'control group recall');

  // Camera: rotate, zoom, minimap jump.
  await page.keyboard.press('KeyE');
  await page.mouse.move(640, 400);
  await page.mouse.wheel(0, 500);
  await page.mouse.click(1280 - 12 - 96, 800 - 12 - 96);
  await page.waitForTimeout(800);
  const cam = await state(() => ({ x: window.game.rig.target.x, z: window.game.rig.target.z }));
  assert.ok(Math.abs(cam.x - 48) < 3 && Math.abs(cam.z - 48) < 3, 'minimap moves camera');
  await page.keyboard.press('KeyH');
  await page.mouse.wheel(0, 900);
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'e2e/overview.png' });

  await fog(page, 'desktop');
  await combat(page);
  await destruction(page);
  await economy(page);
  await tactics(page);
  // Last, because it reloads the page and so loses the camera the steps above rely on.
  await difficulty(page, 'desktop');
  assert.deepEqual(errors, []);
  await phone(server.resolvedUrls.local[0], { width: 390, height: 664 }, 'portrait');
  await phone(server.resolvedUrls.local[0], { width: 750, height: 342 }, 'landscape');
  console.log('smoke test passed');
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}
