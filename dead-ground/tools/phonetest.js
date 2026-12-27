#!/usr/bin/env node
// Real touch gestures and layout checks across several phone sizes.
//   node tools/phonetest.js <screenshot-dir>
const path = require('path');
const fs = require('fs');
const { chromium, devices } = require('playwright');

const out = process.argv[2] || 'shots';
fs.mkdirSync(out, { recursive: true });
const SIZES = {
  'small-phone': devices['iPhone SE'],
  'phone': devices['iPhone 13'],
  'android': devices['Pixel 7'],
  'landscape': devices['iPhone 13 landscape'],
  'small-landscape': devices['iPhone SE landscape'],
  'tablet': devices['iPad Mini'],
};

async function run(browser, name, device) {
  const ctx = await browser.newContext({ ...device });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  const errors = [], fails = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const check = (ok, what) => { if (!ok) fails.push(what); };
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  const drag = async (a, b, hold = 0) => {
    await touch('touchStart', [a]);
    if (hold) await page.waitForTimeout(hold);
    for (let i = 1; i <= 8; i++) await touch('touchMove', [[a[0] + (b[0] - a[0]) * i / 8, a[1] + (b[1] - a[1]) * i / 8]]);
    await touch('touchEnd', []);
    await page.waitForTimeout(160);
  };

  await page.goto('file://' + path.resolve(__dirname, '../dist/index.html'));
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.screenshot({ path: `${out}/${name}-menu.png` });
  // Every menu button can be scrolled to and is big enough to hit.
  const small = await page.evaluate(() => [...document.querySelectorAll('#menu button')].filter((b) => b.offsetHeight < 34).map((b) => b.textContent));
  check(!small.length, 'menu buttons too small: ' + small);
  await page.evaluate(() => { DG.ui.setup.theme = 'village'; DG.ui.setup.enemy = 'cantons'; DG.ui.setup.tutorial = false; localStorage.setItem('deadground.coached', 'true'); });
  await page.locator('#start').tap();
  await page.waitForTimeout(600);

  const vp = page.viewportSize();
  const layout = await page.evaluate(() => {
    const r = (id) => { const b = document.getElementById(id).getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
    return { top: r('top'), mini: r('minimap'), bottom: r('bottom'), recruit: r('recruit'), support: r('support'), all: r('selectAll'), squads: r('squads') };
  });
  for (const k of ['recruit', 'support', 'all', 'mini']) check(layout[k].r <= vp.width + 1 && layout[k].b <= vp.height + 1 && layout[k].x >= -1, `${k} is off screen`);
  check(layout.mini.b <= layout.squads.y, 'minimap overlaps the squad cards');
  const open = layout.squads.y - layout.top.b;
  check(open > vp.height * 0.35, `only ${Math.round(open)}px of battlefield between the bars`);

  const centre = [vp.width * 0.45, layout.top.b + open * 0.55];
  const cam = () => page.evaluate(() => ({ ...DG.app.renderer.cam }));

  let before = await cam();
  await drag([centre[0], centre[1]], [centre[0], centre[1] + 90]);
  let after = await cam();
  check(after.y < before.y - 1, 'dragging did not scroll the map');

  before = await cam();
  await touch('touchStart', [[centre[0] - 40, centre[1]], [centre[0] + 40, centre[1]]]);
  for (let i = 1; i <= 8; i++) await touch('touchMove', [[centre[0] - 40 - i * 8, centre[1]], [centre[0] + 40 + i * 8, centre[1]]]);
  await touch('touchEnd', []);
  after = await cam();
  check(after.zoom > before.zoom * 1.3, 'pinch did not zoom');

  // Bring the army into the middle of the view.
  const focus = () => page.evaluate((c) => {
    const R = DG.app.renderer, mine = DG.app.game.squads.filter((s) => s.team === 0);
    R.cam.zoom = Math.min(24, R.w / 18);
    R.cam.x = mine[0].x; R.cam.y = mine[0].y + (R.h / 2 - c[1]) / R.cam.zoom;
    R.clampCamera();
    DG.app.paused = true;
    const p = R.toScreen(mine[0].x, mine[0].y);
    return { id: mine[0].id, p: [p.x, p.y] };
  }, centre);
  let f = await focus();
  await page.touchscreen.tap(f.p[0], f.p[1]);
  await page.waitForTimeout(100);
  let sel = await page.evaluate(() => [...DG.app.view.selected]);
  check(sel.includes(f.id), 'tapping a squad did not select it');

  const order = () => page.evaluate(() => { const s = DG.squadById(DG.app.game, [...DG.app.view.selected][0]); return s && { ...s.order }; });
  await page.waitForTimeout(400);
  await drag(f.p, [f.p[0] + 30, f.p[1] - 110]);
  let o = await order();
  check(o && o.type === 'attack', 'dragging from a selected squad did not order it');

  // Hold, then drag, to box-select everyone.
  await page.evaluate(() => DG.ui.select([]));
  f = await focus();
  await drag([30, layout.top.b + 8], [vp.width - 110, layout.squads.y - 8], 450);
  sel = await page.evaluate(() => DG.app.view.selected.size);
  check(sel >= 2, `box select picked ${sel}`);

  // Every command button is reachable by scrolling the bar.
  await page.locator('#squads .card').last().tap();
  await page.waitForTimeout(250);
  const cmds = await page.evaluate(() => {
    const bar = document.getElementById('commands');
    return { n: bar.children.length, small: [...bar.children].filter((b) => b.offsetHeight < 40 || b.offsetWidth < 44).length, scrollable: bar.scrollWidth > bar.clientWidth };
  });
  check(cmds.n >= 7 && !cmds.small, 'command buttons missing or too small');
  await page.screenshot({ path: `${out}/${name}-selected.png` });

  // Build something: pick the structure, then tap the ground.
  const build = page.locator('#commands .cmd.build').first();
  if (await build.count()) {
    await build.scrollIntoViewIfNeeded();
    await build.tap();
    await page.waitForTimeout(100);
    check(await page.locator('#banner.show').count() === 1, 'no targeting banner');
    f = await focus();
    await page.touchscreen.tap(centre[0] + 60, centre[1] - 40);
    await page.waitForTimeout(150);
    check(await page.evaluate(() => DG.app.game.structures.length) === 1, 'tapping did not place the structure');
  } else fails.push('engineers have no build button');

  await page.locator('#recruit').tap();
  await page.waitForTimeout(150);
  const sheet = await page.evaluate(() => { const s = document.getElementById('sheet'); const b = s.getBoundingClientRect(); return { top: b.y, bottom: b.bottom, h: b.height, scroll: s.scrollHeight > s.clientHeight }; });
  check(sheet.top >= 0 && sheet.h > 120, `recruit sheet badly placed (${Math.round(sheet.top)}..${Math.round(sheet.bottom)})`);
  await page.screenshot({ path: `${out}/${name}-recruit.png` });
  await page.locator('#sheetClose').tap();

  await page.locator('#menuBtn').tap();
  check(await page.locator('#pausemenu.show').count() === 1, 'menu did not open');
  await page.locator('#resume').tap();

  // Turning the phone mid-battle must not break the view.
  await page.setViewportSize({ width: vp.height, height: vp.width });
  await page.waitForTimeout(400);
  const turned = await page.evaluate(() => ({ w: DG.app.renderer.w, h: DG.app.renderer.h, iw: innerWidth, ih: innerHeight }));
  check(turned.w === turned.iw && turned.h === turned.ih, 'canvas did not follow a rotation');
  await page.screenshot({ path: `${out}/${name}-rotated.png` });

  await ctx.close();
  return { name, size: `${vp.width}x${vp.height}`, battlefieldPx: Math.round(open), fails, errors: errors.slice(0, 4) };
}

// Frame time in a big late-game battle on a slowed-down processor.
async function perf(browser, rate) {
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await page.goto('file://' + path.resolve(__dirname, '../dist/index.html'));
  await page.evaluate(() => { DG.ui.setup.theme = 'town'; DG.ui.setup.enemy = 'cantons'; DG.ui.setup.faction = 'cantons'; localStorage.setItem('deadground.coached', 'true'); });
  await page.locator('#start').tap();
  await page.evaluate(() => {
    const g = DG.app.game, ai = DG.createAI(g, 0);
    g.teams.forEach((t) => { t.tickets = 100000; });
    for (let i = 0; i < 4000; i++) { DG.updateAI(g, ai); DG.updateAI(g, DG.app.ai); DG.step(g); g.events.length = 0; }
    const s = g.squads.find((q) => q.team === 0 && q.threat) || g.squads[0];
    DG.app.renderer.cam.x = s.x; DG.app.renderer.cam.y = s.y; DG.app.renderer.clampCamera();
    DG.app.helper = ai;
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  const r = await page.evaluate(() => new Promise((res) => {
    const g = DG.app.game, times = [];
    let last = performance.now();
    const f = (now) => { times.push(now - last); last = now; if (times.length < 200) requestAnimationFrame(f); else {
      times.sort((a, b) => a - b);
      const soldiers = g.squads.reduce((n, s) => n + DG.aliveMen(s), 0);
      // Cost of one game tick on its own.
      const t0 = performance.now(); for (let i = 0; i < 100; i++) { DG.updateAI(g, DG.app.ai); DG.step(g); } const tick = (performance.now() - t0) / 100;
      res({ soldiers, medianMs: +times[100].toFixed(1), p95Ms: +times[190].toFixed(1), tickMs: +tick.toFixed(2) });
    } };
    requestAnimationFrame(f);
  }));
  await ctx.close();
  return { cpuSlowdown: rate, ...r };
}

(async () => {
  const browser = await chromium.launch();
  for (const [name, device] of Object.entries(SIZES)) console.log(JSON.stringify(await run(browser, name, device)));
  for (const rate of [1, 4, 6]) console.log(JSON.stringify(await perf(browser, rate)));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
