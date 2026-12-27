// Drives the real page in a phone-sized browser and plays a career by tapping.
// Run: node stock-tycoon/test/play.js [weeks] [shotDir]
const { chromium, devices } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const WEEKS = +process.argv[2] || 40;
const SHOTS = process.argv[3];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

(async () => {
  const server = http.createServer((req, res) => {
    const f = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/^\/$/, '/index.html'));
    if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise(r => server.listen(0, r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.stack || e)));
  page.on('console', m => { if (m.type() === 'error' && !/fonts\.g|ERR_|Failed to load/.test(m.text())) errors.push(m.text()); });
  await page.route(/fonts\.(googleapis|gstatic)/, r => r.abort());

  const fail = m => { errors.push(m); };
  const shot = async n => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, n + '.png') }); };
  const tap = sel => page.locator(sel).first().tap({ timeout: 4000 });
  const has = async sel => (await page.locator(sel).count()) > 0;
  // Nothing should poke out sideways on a phone.
  const overflow = async where => {
    const bad = await page.evaluate(() => [...document.querySelectorAll('#app *, #layer *')]
      .filter(e => !e.closest('svg') && e.getBoundingClientRect().right > innerWidth + 1).slice(0, 3).map(e => e.tagName + '.' + e.className));
    if (bad.length) fail(`overflow at ${where}: ${bad}`);
  };

  await page.goto(url);
  await shot('01-title');
  await overflow('title');
  await tap('[data-act=title][data-arg=new]');
  await shot('02-new');
  await tap('[data-act=start]');
  await shot('03-help');
  await tap('.sheet-foot [data-act=close]');
  await shot('04-desk');
  await overflow('desk');

  // Sign the first prospect and invest with the suggested mix.
  await tap('main [data-act=prospect]');
  await shot('05-prospect');
  await tap('[data-act=sign]');
  await tap('[data-act=preset]');
  await shot('06-client');
  await overflow('client');
  await tap('[data-act=picker]');
  await shot('07-picker');
  await overflow('picker');
  await tap('.sheet-body [data-act=pick][data-arg=CRM]');
  await tap('[data-act=nudge][data-arg="CRM:-5"]');
  await page.locator('#slide-CRM').fill('12');
  await tap('[data-act=peek][data-arg=CRM]');
  await shot('08-company');
  await overflow('company');
  await tap('.close');
  if (!(await has('#slide-CRM'))) fail('lost the draft after peeking at a company');
  await tap('[data-act=apply]');
  if (!(await page.evaluate(() => CD.debug.state().clients[0].hold.CRM > 0))) fail('trade did not apply');

  for (const t of ['market', 'office', 'book', 'desk']) {
    await tap(`nav [data-arg=${t}]`);
    await shot('10-' + t);
    await overflow(t);
  }
  await tap('.slip');
  await shot('11-rumor-company');
  await tap('.close');

  // Play on: sign whoever fits, keep portfolios sensible, ring the bell.
  let shown = 0;
  for (let w = 0; w < WEEKS; w++) {
    if (await has('.sheet [data-act=answer]')) { await shot('12-request'); await overflow('request'); await tap('.sheet [data-act=answer][data-arg="1"]'); }
    const st = await page.evaluate(() => { const S = CD.debug.state(); return { over: !!S.over, free: CD.engine.slots(S) - S.clients.length, n: S.clients.length, idle: S.clients.filter(c => !Object.keys(c.hold).length).map(c => c.cid) }; });
    if (st.over) break;
    if (st.free > 0 && (await has('main [data-act=prospect]'))) {
      await tap('main [data-act=prospect]');
      await tap('[data-act=sign]');
      await tap('[data-act=preset]');
      await tap('[data-act=apply]');
    } else if (st.idle.length) {
      await tap(`main [data-act=client][data-arg="${st.idle[0]}"]`);
      await tap('[data-act=preset]');
      await tap('[data-act=apply]');
    }
    if (w === 6) {
      await tap('nav [data-arg=office]');
      const b = page.locator('[data-act=buy]:not([disabled])');
      if (await b.count()) await b.first().tap();
      await shot('13-office');
      await tap('nav [data-arg=desk]');
    }
    if (!(await page.locator('footer .ring').isEnabled())) continue;
    await tap('footer .ring');
    if (shown < 2) { await page.waitForTimeout(2600); await shot('14-week-mid' + shown); await page.waitForTimeout(3500); await shot('15-week-end' + shown); await overflow('week'); shown++; }
    await tap('[data-act=showdone]');
    if (await has('.week-show')) {
      if (await has('.stars')) await shot('16-finished');
      await tap('[data-act=showdone]');
    }
  }
  if (await has('.sheet [data-act=answer]')) await tap('.sheet [data-act=answer][data-arg="0"]');
  await shot('17-later');
  await overflow('later');

  // Saved progress survives a reload.
  const before = await page.evaluate(() => { const S = CD.debug.state(); return { week: S.week, cash: Math.round(S.cash), n: S.clients.length }; });
  await page.reload();
  await shot('18-title-saved');
  await tap('[data-act=continue]');
  const after = await page.evaluate(() => { const S = CD.debug.state(); return { week: S.week, cash: Math.round(S.cash), n: S.clients.length }; });
  if (JSON.stringify(before) !== JSON.stringify(after)) fail(`reload changed the save ${JSON.stringify(before)} ${JSON.stringify(after)}`);

  // Backup code round trip and erase.
  if (await has('.sheet [data-act=answer]')) await tap('.sheet [data-act=answer][data-arg="0"]');
  await tap('nav [data-arg=book]');
  await tap('main [data-act=settings]');
  await tap('[data-act=export]');
  const code = await page.locator('#code').inputValue();
  await tap('[data-act=wipe]');
  await tap('[data-act=wipe]');
  if (await has('[data-act=continue]')) fail('erase left a career behind');
  await tap('[data-act=settings]');
  await page.locator('#code').fill(code);
  await tap('[data-act=import]');
  const restored = await page.evaluate(() => CD.debug.state() && CD.debug.state().week);
  if (restored !== before.week) fail('import did not restore: ' + restored);

  console.log('played to', JSON.stringify(before));
  console.log(errors.length ? 'FAILURES:\n' + errors.join('\n') : 'no errors');
  await browser.close();
  server.close();
  process.exit(errors.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
