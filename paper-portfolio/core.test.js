const test = require('node:test');
const assert = require('node:assert');
const P = require('./core.js');

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' != ' + b);
const buy = (o) => ({ side: 'buy', ticker: 'AAA', shares: 10, price: 100, voo: 500, date: '2027-01-04', ...o });

test('empty account is flat', () => {
  const r = P.replay(P.newState());
  near(r.total, 10000); near(r.bench, 10000); assert.strictEqual(r.holdings.length, 0);
  assert.deepStrictEqual(P.series(P.newState()), []);
});

test('buy, price move, VOO comparison', () => {
  const s = P.newState();
  P.addTrade(s, buy());
  P.setQuote(s, 'AAA', '2027-01-05', 110, 't');
  P.setQuote(s, 'VOO', '2027-01-05', 510, 't');
  const r = P.replay(s);
  near(r.cash, 9000); near(r.total, 10100); near(r.pct, 0.01); near(r.benchPct, 0.02);
  near(r.holdings[0].pct, 0.1); near(r.holdings[0].vooPct, 0.02);
  const h = P.series(s);
  assert.deepStrictEqual(h.map((x) => x.date), ['2027-01-04', '2027-01-05']);
  near(h[0].total, 10000); near(h[1].bench, 10200);
});

test('partial and full sell keep average cost and realize gains', () => {
  const s = P.newState();
  P.addTrade(s, buy());
  P.addTrade(s, buy({ price: 200 }));
  P.addTrade(s, buy({ side: 'sell', shares: 5, price: 180 }));
  let r = P.replay(s);
  near(r.holdings[0].avg, 150); near(r.realized, 150); near(r.total, 10000 - 3000 + 900 + 15 * 180);
  P.addTrade(s, buy({ side: 'sell', shares: 15, price: 180 }));
  r = P.replay(s);
  assert.strictEqual(r.holdings.length, 0); near(r.total, r.cash); near(r.realized, 600);
});

test('rejects bad trades', () => {
  const s = P.newState();
  const today = '2027-01-10';
  assert.match(P.checkTrade(s, buy({ shares: 101 }), today), /cash/);
  assert.match(P.checkTrade(s, buy({ side: 'sell' }), today), /do not hold/);
  assert.match(P.checkTrade(s, buy({ date: '2027-02-01' }), today), /date/);
  assert.match(P.checkTrade(s, buy({ ticker: '<b>' }), today), /ticker/);
  assert.match(P.checkTrade(s, buy({ ticker: 'VOO' }), today), /match/);
  assert.strictEqual(P.checkTrade(s, buy(), today), null);
  P.addTrade(s, buy());
  assert.match(P.checkTrade(s, buy({ date: '2027-01-01' }), today), /before/);
  assert.match(P.checkTrade(s, buy({ side: 'sell', shares: 11 }), today), /only hold/);
});

test('undo removes a mistyped price and restores the seeded VOO close', () => {
  const s = P.newState();
  P.addTrade(s, buy({ ticker: 'VOO', price: 68, voo: 68, date: '2026-12-24' }));
  P.undo(s);
  assert.strictEqual(P.quoteAt(s.quotes, 'VOO').p, 680.68);
  P.addTrade(s, buy({ voo: 680.68, date: '2026-12-24' }));
  assert.match(P.quoteAt(s.quotes, 'VOO').src, /web search/);
  P.undo(s);
  assert.strictEqual(P.quoteAt(s.quotes, 'AAA'), null);
});

test('scan reply is cleaned', () => {
  const ok = { ticker: 'aaa', call: 'buy', risk: 'HIGH', potential: 'Low', price: 5, date: '2027-01-04', why: 'x', sources: ['javascript:1', 'https://a.example'] };
  const out = P.cleanScan({ stocks: [ok, ok, null, { ...ok, ticker: 'BBB', call: 'Strong buy' }, { ...ok, ticker: 'CCC', date: '2028-01-01' }] }, null, '2027-01-10');
  assert.deepStrictEqual(out.map((s) => s.ticker), ['AAA', 'CCC']);
  assert.strictEqual(out[0].call, 'Buy');
  assert.deepStrictEqual(out[0].sources, ['https://a.example']);
  assert.strictEqual(out[1].price, null);
  assert.deepStrictEqual(P.cleanScan({ stocks: [ok] }, ['ZZZ'], '2027-01-10'), []);
});

test('sell results and worst drop', () => {
  const s = P.newState();
  P.addTrade(s, buy({ note: 'why' }));
  P.addTrade(s, buy({ side: 'sell', shares: 5, price: 80 }));
  const r = P.replay(s);
  near(r.sold[0].gain, -100); near(r.sold[0].pct, -0.2);
  near(P.worstDrop(10000, [{ total: 11000 }, { total: 9900 }, { total: 10500 }]), -0.1);
  P.addTrade(s, buy());
  P.undo(s);
  assert.strictEqual(s.trades[0].note, 'why');
});

test('stock split keeps value and undoes cleanly', () => {
  const s = P.newState();
  P.addTrade(s, buy());
  const split = { side: 'split', ticker: 'AAA', ratio: 4, date: '2027-01-05' };
  assert.strictEqual(P.checkSplit(s, split, '2027-01-10'), null);
  assert.match(P.checkSplit(s, { ...split, date: '2027-01-04' }, '2027-01-10'), /after/);
  assert.match(P.checkSplit(s, { ...split, ticker: 'VOO' }, '2027-01-10'), /VOO/);
  P.addTrade(s, split);
  const r = P.replay(s);
  near(r.holdings[0].shares, 40); near(r.holdings[0].price, 25); near(r.total, 10000); near(r.holdings[0].avg, 25);
  P.undo(s);
  near(P.replay(s).holdings[0].shares, 10); near(P.replay(s).holdings[0].price, 100);
});

test('backup round trip, and bad backups are refused', () => {
  const s = P.newState();
  P.addTrade(s, buy({ note: 'n' }));
  P.addTrade(s, { side: 'split', ticker: 'AAA', ratio: 2, date: '2027-01-05' });
  P.setQuote(s, 'AAA', '2027-01-06', 60, 't');
  const back = P.restore(JSON.stringify(s), '2027-01-10');
  near(P.replay(back).total, P.replay(s).total);
  assert.strictEqual(back.trades[0].note, 'n');
  for (const bad of ['', 'null', '{}', JSON.stringify({ ...s, trades: [buy({ shares: 1e6 })] }), JSON.stringify({ ...s, trades: [buy({ side: 'x' })] })]) {
    assert.strictEqual(P.restore(bad, '2027-01-10'), null, bad);
  }
});

test('watchlist, achievements and lesson content', () => {
  const L = require('./learn.js');
  const s = P.newState();
  assert.match(P.addWatch(s, '<x>'), /ticker/);
  P.addWatch(s, 'AAA', 5); P.addWatch(s, 'AAA', NaN);
  assert.deepStrictEqual(s.watch, [{ ticker: 'AAA', below: null }]);
  for (let i = 0; i < 19; i++) assert.strictEqual(P.addWatch(s, 'T' + i), null);
  assert.match(P.addWatch(s, 'ZZZ'), /20/);
  assert.ok(L.LESSONS.every((l) => l.options[l.answer]) && new Set(L.LESSONS.map((l) => l.id)).size === L.LESSONS.length);
  const earned = () => L.achievements(s, P.replay(s)).filter((b) => b.earned).map((b) => b.name);
  assert.deepStrictEqual(earned(), ['Watcher']);
  P.addTrade(s, buy({ note: 'x' }));
  P.addTrade(s, buy({ side: 'sell', shares: 5, price: 90, note: 'y' }));
  assert.deepStrictEqual(earned(), ['First step', 'Lesson in the loss', 'Watcher']);
  s.goal = 12000; s.lessons = ['math'];
  const back = P.restore(JSON.stringify(s), '2027-01-10');
  assert.deepStrictEqual([back.goal, back.lessons, back.watch.length], [12000, ['math'], 20]);
});

test('a carried-over VOO price keeps its own date', () => {
  const s = P.newState();
  P.addTrade(s, buy({ voo: 680.68, date: '2026-12-27' }));
  assert.strictEqual(P.quoteAt(s.quotes, 'VOO').date, '2026-12-24');
});

test('position size', () => {
  const { positionSize: z } = require('./learn.js');
  assert.deepStrictEqual(z(10000, 1, 50, 45, 10000), { shares: 20, cost: 1000, loss: 100, cashLimited: false });
  assert.strictEqual(z(10000, 5, 100, 99, 1000).shares, 10);
  assert.strictEqual(z(10000, 1, 50, 55, 10000), null);
  assert.strictEqual(z(100, 1, 500, 400, 100).shares, 0);
});

test('dividends pay cash and lift the VOO benchmark', () => {
  const s = P.newState();
  assert.match(P.checkDividend(s, { ticker: 'VOO', perShare: 1, date: '2027-01-04' }, '2027-01-10'), /trade first/);
  P.addTrade(s, buy());
  const d = { side: 'div', ticker: 'AAA', perShare: 2, date: '2027-01-05' };
  assert.strictEqual(P.checkDividend(s, d, '2027-01-10'), null);
  P.addTrade(s, d);
  P.addTrade(s, { side: 'div', ticker: 'VOO', perShare: 5, date: '2027-01-06' });
  const r = P.replay(s);
  near(r.dividends, 20); near(r.total, 10020); near(r.bench, 10000 / 500 * (P.quoteAt(s.quotes, 'VOO').p + 5));
  near(P.replay(P.restore(JSON.stringify(s), '2027-01-10')).total, 10020);
});

test('client accounts stay separate', () => {
  const s = P.newState();
  P.addTrade(s, buy());
  P.switchBook(s, 'rose', 50000);
  assert.deepStrictEqual([s.trades.length, s.startCash, P.quoteAt(s.quotes, 'AAA')], [0, 50000, null]);
  P.addTrade(s, buy({ ticker: 'BBB' }));
  P.undo(s);
  P.switchBook(s, 'me', 10000);
  near(P.replay(s).total, 10000); assert.strictEqual(s.trades.length, 1);
  const back = P.restore(JSON.stringify(s), '2027-01-10');
  assert.strictEqual(back.books.rose.startCash, 50000);
  assert.strictEqual(P.restore(JSON.stringify({ ...s, books: { rose: { startCash: -1, trades: [] } } }), '2027-01-10'), null);
});

test('client rules and history challenges', () => {
  const L = require('./learn.js');
  const s = P.newState();
  P.addTrade(s, buy({ shares: 30 }));
  assert.deepStrictEqual(L.mandate(L.CLIENTS[0], P.replay(s)).map((m) => m.ok), [false, false, true]);
  const o = L.outcome(L.CHALLENGES[0]);
  assert.strictEqual(Math.round(o.atLow), 4322);
  assert.ok(o.buy > o.hold && o.hold > o.sell);
  const bad = L.outcome(L.CHALLENGES.find((c) => c.madeUp));
  assert.ok(bad.sell > bad.hold && bad.hold > bad.buy);
});
