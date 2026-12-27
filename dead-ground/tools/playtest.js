#!/usr/bin/env node
// Drives the built game in an emulated phone and saves screenshots.
//   node tools/playtest.js <outdir> [faction] [enemy]
const path = require('path');
const fs = require('fs');
const { chromium, devices } = require('playwright');

const out = process.argv[2] || 'shots';
const faction = process.argv[3] || 'compact';
const enemy = process.argv[4] || 'cantons';
fs.mkdirSync(out, { recursive: true });

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.stack || e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('file://' + path.resolve(__dirname, '../dist/index.html'));
  const shot = (name) => page.screenshot({ path: path.join(out, name + '.png') });
  await shot('1-menu');

  await page.locator('.faction', { hasText: { compact: 'The Compact', cantons: 'Free Cantons', directorate: 'The Directorate' }[faction] }).click();
  await page.evaluate((e) => { DG.ui.setup.enemy = e; DG.ui.setup.theme = 'village'; }, enemy);
  await page.locator('#start').tap();
  await page.waitForTimeout(1200);
  await shot('2-start');

  // Real taps: pick the first squad card, then tap the battlefield.
  await page.locator('#squads .card').first().tap();
  await page.touchscreen.tap(195, 300);
  await page.waitForTimeout(400);
  const ordered = await page.evaluate(() => {
    const s = DG.squadById(DG.app.game, [...DG.app.view.selected][0]);
    return s && s.order.type;
  });
  await shot('3-ordered');

  await page.locator('#recruit').tap();
  await page.waitForTimeout(300);
  await shot('4-recruit');
  await page.locator('#roster .unit').first().tap();
  await page.locator('#sheetClose').tap();

  // Let the computer play both sides for a while, quickly, to reach a real battle.
  const advance = (seconds) => page.evaluate((sec) => {
    const g = DG.app.game;
    DG.app.helper = DG.app.helper || DG.createAI(g, 0);
    for (let i = 0; i < sec * 10 && !g.over; i++) {
      for (const s of g.squads) for (const m of s.men) { m.px = m.x; m.py = m.y; }
      DG.updateAI(g, DG.app.helper); DG.updateAI(g, DG.app.ai); DG.step(g);
      g.events = g.events.filter((e) => e.type === 'over');
    }
    return { time: g.time, over: g.over };
  }, seconds);
  const lookAtFight = () => page.evaluate(() => {
    const g = DG.app.game;
    const mine = g.squads.filter((s) => s.team === 0 && s.threat);
    const s = mine.sort((a, b) => b.contactT - a.contactT)[0] || g.squads.find((q) => q.team === 0);
    if (!s) return;
    DG.app.view.selected = new Set([s.id]);
    return { x: s.x, y: s.y };
  });
  for (const [i, sec] of [[5, 25], [6, 45], [7, 90]]) {
    await advance(sec);
    const at = await lookAtFight();
    if (at) {
      const box = await page.locator('#minimap').boundingBox();
      const size = await page.evaluate(() => ({ w: DG.app.game.map.w, h: DG.app.game.map.h }));
      await page.touchscreen.tap(box.x + at.x / size.w * box.width, box.y + at.y / size.h * box.height);
    }
    await page.waitForTimeout(900);
    await shot(i + '-battle');
  }
  await advance(1500);
  await page.waitForTimeout(2200);
  await shot('8-result');

  // Frame rate with a crowded field.
  await page.locator('#again').tap();
  await advance(150);
  const fps = await page.evaluate(() => new Promise((res) => {
    let n = 0; const t0 = performance.now();
    const f = () => { n++; if (performance.now() - t0 > 2000) res(n / 2); else requestAnimationFrame(f); };
    requestAnimationFrame(f);
  }));
  console.log(JSON.stringify({ ordered, fps, errors: errors.slice(0, 8) }, null, 1));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
