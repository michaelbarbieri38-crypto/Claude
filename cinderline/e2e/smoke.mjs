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
    const p = rig.target.clone().set(u.x, world.grid.level(Math.floor(u.x), Math.floor(u.y)) * 0.55 + 0.4, u.y);
    return input.toScreen(p);
  });
}

/** Attack by right-click, watch a firefight, then finish the battle and start again. */
async function combat(page) {
  await page.evaluate(() => {
    const { world, input } = window.game;
    world.reset();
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
  assert.ok(wounded < 49, 'there were casualties');
  await page.evaluate(() => window.game.rig.zoomBy(0.7));
  await page.waitForTimeout(250);
  await page.screenshot({ path: 'e2e/fight.png' });

  await page.evaluate(() => {
    const { world } = window.game;
    for (const u of [...world.units.values()]) if (u.team === 1) world.remove(u);
  });
  await page.locator('#result').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#result-title').textContent(), 'VICTORY');
  await page.locator('#again').click();
  await page.locator('#result').waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => window.game.world.units.size), 49, 'restart restores everyone');
}

/** The same game driven only by fingers on an emulated phone. */
async function phone(url, viewport, name) {
  const context = await browser.newContext({ ...devices['iPhone 13'], viewport });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForFunction(() => window.game?.world.tick > 5);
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
  for (const sel of ['#toolbar button', '#minimap', '#help-toggle', '#clock']) {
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
  await page.touchscreen.tap(w * 0.7, h * 0.4);
  assert.ok(await read(() => [...window.game.world.units.values()].some((u) => u.goal)), `${name}: tap orders a move`);
  await page.locator('#t-stop').tap();
  assert.ok(await read(() => [...window.game.world.units.values()].every((u) => !u.goal)), `${name}: stop`);

  // One finger pans without ordering anyone.
  let before = await camera();
  await swipe([[w * 0.5, h * 0.5]], [[w * 0.3, h * 0.4]]);
  let after = await camera();
  assert.ok(Math.hypot(after.x - before.x, after.z - before.z) > 2, `${name}: drag pans`);
  assert.ok(await read(() => [...window.game.world.units.values()].every((u) => !u.goal)), `${name}: drag is not a tap`);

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

  await combat(page);
  assert.deepEqual(errors, []);
  await phone(server.resolvedUrls.local[0], { width: 390, height: 664 }, 'portrait');
  await phone(server.resolvedUrls.local[0], { width: 750, height: 342 }, 'landscape');
  console.log('smoke test passed');
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}
