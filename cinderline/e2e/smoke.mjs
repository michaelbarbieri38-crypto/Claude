// Plays the built game in a real browser: select, move, camera and pause.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build, preview } from 'vite';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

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
  assert.equal(await selected(), 6, 'box selects all squads');

  // Right-click moves them.
  const before = await state(() => window.game.world.squadCentre([...window.game.input.selected][0]));
  await page.mouse.click(820, 300, { button: 'right' });
  await page.waitForTimeout(2500);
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
  assert.equal(await selected(), 6, 'control group recall');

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

  assert.deepEqual(errors, []);
  console.log('smoke test passed');
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}
