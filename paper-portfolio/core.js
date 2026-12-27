// Pure portfolio math. Fake money only. Used by the page and by core.test.js.
(function (root) {
  const EPS = 1e-6;
  const SEED = { VOO: { '2026-12-24': { p: 680.68, src: 'web search, checked Dec 27, 2026' } } };
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const newState = () => ({ v: 1, startCash: 10000, trades: [], quotes: clone(SEED) });

  function quoteAt(quotes, ticker, date) {
    const q = quotes[ticker];
    if (!q) return null;
    const d = Object.keys(q).filter((k) => !date || k <= date).sort().pop();
    return d ? { date: d, p: q[d].p, src: q[d].src } : null;
  }

  // Replays the trades dated on or before `date` (all of them when omitted).
  function replay(state, date) {
    let cash = state.startCash, realized = 0, dividends = 0, vooPerShare = 0;
    const pos = {};
    const sold = []; // one entry per sell: what it made against average cost
    for (const t of state.trades) {
      if (date && t.date > date) continue;
      if (t.side === 'div') {
        const got = pos[t.ticker] ? pos[t.ticker].shares * t.perShare : 0;
        cash += got; dividends += got;
        if (t.ticker === 'VOO') vooPerShare += t.perShare; // the VOO benchmark is paid too
        continue;
      }
      if (t.side === 'split') { pos[t.ticker].shares *= t.ratio; continue; }
      const amt = t.shares * t.price;
      const h = pos[t.ticker] || (pos[t.ticker] = { shares: 0, cost: 0, voo: 0 });
      if (t.side === 'buy') {
        h.shares += t.shares; h.cost += amt; h.voo += amt / t.voo; cash -= amt;
      } else {
        const f = Math.min(1, t.shares / h.shares);
        realized += amt - h.cost * f;
        sold.push({ trade: t, gain: amt - h.cost * f, pct: amt / (h.cost * f) - 1 });
        h.shares -= t.shares; h.cost *= 1 - f; h.voo *= 1 - f; cash += amt;
      }
      if (h.shares < EPS) delete pos[t.ticker];
    }
    const vooQ = quoteAt(state.quotes, 'VOO', date);
    const holdings = Object.keys(pos).sort().map((ticker) => {
      const h = pos[ticker];
      const q = quoteAt(state.quotes, ticker, date);
      const value = h.shares * q.p;
      return {
        ticker, shares: h.shares, cost: h.cost, avg: h.cost / h.shares, price: q.p, asOf: q.date,
        value, gain: value - h.cost, pct: (value - h.cost) / h.cost,
        // Same dollars put into VOO at the same moments.
        vooPct: vooQ ? (h.voo * vooQ.p - h.cost) / h.cost : null,
      };
    });
    const invested = holdings.reduce((s, h) => s + h.value, 0);
    const total = cash + invested;
    // Benchmark: all the starting cash in VOO at the first trade, then left alone.
    const first = state.trades[0];
    const bench = first && vooQ && (!date || first.date <= date)
      ? (state.startCash / first.voo) * (vooQ.p + vooPerShare) : state.startCash;
    return {
      cash, realized, sold, dividends, holdings, invested, total, bench,
      gain: total - state.startCash,
      unrealized: holdings.reduce((s, h) => s + h.gain, 0),
      pct: total / state.startCash - 1,
      benchPct: bench / state.startCash - 1,
    };
  }

  function series(state) {
    const first = state.trades[0];
    if (!first) return [];
    const dates = new Set(state.trades.map((t) => t.date));
    for (const q of Object.values(state.quotes)) for (const d of Object.keys(q)) if (d >= first.date) dates.add(d);
    return [...dates].sort().map((date) => {
      const r = replay(state, date);
      return { date, total: r.total, bench: r.bench };
    });
  }

  // Largest fall from an earlier high, over the days that have prices.
  function worstDrop(start, points) {
    let peak = start, worst = 0;
    for (const p of points) { peak = Math.max(peak, p.total); worst = Math.min(worst, p.total / peak - 1); }
    return worst;
  }

  const isTicker = (s) => /^[A-Z][A-Z0-9.\-]{0,9}$/.test(s);
  const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));
  const isPrice = (n) => Number.isFinite(n) && n > 0 && n < 1e7;

  // Returns an error message, or null when the trade is allowed.
  function checkTrade(state, t, today) {
    if (!isTicker(t.ticker)) return 'Enter a ticker such as VOO or AAPL.';
    if (!Number.isFinite(t.shares) || t.shares <= 0) return 'Enter how many shares.';
    if (!isPrice(t.price)) return 'Enter the price per share.';
    if (!isPrice(t.voo)) return 'Enter the VOO price, used for the comparison.';
    if (!isDate(t.date) || t.date > today) return 'The price date must be today or earlier.';
    const last = state.trades[state.trades.length - 1];
    if (last && t.date < last.date) return 'The price date cannot be before your last trade (' + last.date + ').';
    if (t.ticker === 'VOO' && Math.abs(t.price - t.voo) > EPS) return 'For VOO, the two prices must match.';
    const r = replay(state);
    if (t.side === 'buy' && t.shares * t.price > r.cash + EPS) return 'Not enough practice cash.';
    if (t.side === 'sell') {
      const h = r.holdings.find((x) => x.ticker === t.ticker);
      if (!h || t.shares > h.shares + EPS) return h ? 'You only hold ' + +h.shares.toFixed(4) + ' shares.' : 'You do not hold ' + t.ticker + '.';
    }
    return null;
  }

  function checkSplit(state, t, today) {
    if (!isTicker(t.ticker)) return 'Enter the ticker that split.';
    if (t.ticker === 'VOO') return 'VOO is the benchmark, so a VOO split is not supported.';
    if (!replay(state).holdings.some((x) => x.ticker === t.ticker)) return 'You do not hold ' + t.ticker + '.';
    if (!Number.isFinite(t.ratio) || t.ratio <= 0 || t.ratio > 1000 || t.ratio === 1) return 'Enter new shares for each old share, such as 4.';
    if (!isDate(t.date) || t.date > today) return 'The split date must be today or earlier.';
    const last = state.trades[state.trades.length - 1];
    const own = state.trades.filter((x) => x.ticker === t.ticker).pop();
    if (t.date < last.date || t.date <= own.date) return 'The split date must be after your last ' + t.ticker + ' trade, and not before your latest trade.';
    return null;
  }

  function checkDividend(state, t, today) {
    const last = state.trades[state.trades.length - 1];
    if (!last) return 'Record a trade first.';
    if (!isTicker(t.ticker)) return 'Enter the ticker that paid.';
    if (t.ticker !== 'VOO' && !replay(state).holdings.some((x) => x.ticker === t.ticker)) return 'You do not hold ' + t.ticker + '.';
    if (!isPrice(t.perShare) || t.perShare >= 10000) return 'Enter the dividend paid per share.';
    if (!isDate(t.date) || t.date > today) return 'The payment date must be today or earlier.';
    if (t.date < last.date) return 'The date cannot be before your last entry (' + last.date + ').';
    return null;
  }

  // ----- separate accounts (your own and practice clients) -----
  // The open account lives in startCash/trades/quotes; the others wait in books.
  function switchBook(state, id, startCash) {
    const cur = state.active || 'me';
    if (id === cur) return;
    const books = state.books || (state.books = {});
    books[cur] = { startCash: state.startCash, trades: state.trades, quotes: state.quotes };
    const next = books[id] || { startCash, trades: [], quotes: newState().quotes };
    delete books[id];
    // Market prices carry across; prices that only came from a trade stay where they were.
    for (const ticker in state.quotes) {
      for (const d in state.quotes[ticker]) {
        const q = state.quotes[ticker][d];
        if (q.src === 'your trade' || q.src === 'split estimate') continue;
        if (!(next.quotes[ticker] || (next.quotes[ticker] = {}))[d]) next.quotes[ticker][d] = q;
      }
    }
    state.startCash = next.startCash; state.trades = next.trades; state.quotes = next.quotes;
    state.active = id;
  }

  // Rebuilds a saved backup, re-checking every trade. Returns null if anything is off.
  function restore(text, today, nested) {
    try {
      const b = JSON.parse(text);
      if (!b || b.v !== 1 || !isPrice(b.startCash) || !Array.isArray(b.trades)) return null;
      const s = newState();
      s.startCash = b.startCash;
      b.trades.forEach((t, i) => {
        const base = { side: t.side, ticker: String(t.ticker), date: String(t.date), id: 'r' + i };
        if (typeof t.note === 'string') base.note = t.note.slice(0, 500);
        const clean = t.side === 'split' ? { ...base, ratio: t.ratio } : t.side === 'div' ? { ...base, perShare: t.perShare } : { ...base, shares: t.shares, price: t.price, voo: t.voo };
        if (!['buy', 'sell', 'split', 'div'].includes(t.side)) throw new Error('side');
        if (({ split: checkSplit, div: checkDividend }[t.side] || checkTrade)(s, clean, today)) throw new Error('trade');
        addTrade(s, clean);
      });
      for (const ticker in b.quotes || {}) {
        for (const d in b.quotes[ticker]) {
          const q = b.quotes[ticker][d];
          if (isTicker(ticker) && isDate(d) && d <= today && isPrice(q.p)) setQuote(s, ticker, d, q.p, String(q.src).slice(0, 80));
        }
      }
      for (const w of Array.isArray(b.watch) ? b.watch : []) addWatch(s, String(w.ticker), w.below);
      if (isPrice(b.goal)) s.goal = b.goal;
      if (Array.isArray(b.lessons)) s.lessons = [...new Set(b.lessons.filter((x) => typeof x === 'string'))].slice(0, 50);
      const id = (x) => /^[a-z]{1,12}$/.test(x);
      if (!nested && b.books) {
        s.books = {};
        for (const k in b.books) {
          const book = restore(JSON.stringify({ ...b.books[k], v: 1 }), today, true);
          if (!id(k) || !book) return null;
          s.books[k] = { startCash: book.startCash, trades: book.trades, quotes: book.quotes };
        }
      }
      if (!nested && id(b.active)) s.active = b.active;
      return s;
    } catch (e) {
      return null;
    }
  }

  // Adds or updates a watchlist entry. Returns an error message, or null.
  function addWatch(state, ticker, below) {
    if (!isTicker(ticker)) return 'Enter a ticker such as AAPL.';
    const list = state.watch || (state.watch = []);
    const entry = { ticker, below: isPrice(below) ? below : null };
    const i = list.findIndex((w) => w.ticker === ticker);
    if (i >= 0) list[i] = entry;
    else if (list.length >= 20) return 'The watchlist holds 20 tickers. Remove one first.';
    else list.push(entry);
    return null;
  }

  function setQuote(state, ticker, date, p, src) {
    (state.quotes[ticker] || (state.quotes[ticker] = {}))[date] = { p, src };
  }

  // A trade records its prices, but keeps the source of a price that is already the same.
  function record(state, ticker, date, p) {
    const q = state.quotes[ticker] && state.quotes[ticker][date];
    if (!q || q.p !== p) setQuote(state, ticker, date, p, 'your trade');
  }

  function addTrade(state, t) {
    state.trades.push(t);
    if (t.side === 'div') return;
    if (t.side === 'split') {
      // Without a price from the split date or later, estimate one from the old price.
      const q = quoteAt(state.quotes, t.ticker);
      if (q.date < t.date) setQuote(state, t.ticker, t.date, q.p / t.ratio, 'split estimate');
      return;
    }
    record(state, t.ticker, t.date, t.price);
    // An unchanged VOO price was carried over from an earlier day: do not re-date it.
    const v = quoteAt(state.quotes, 'VOO', t.date);
    if (t.ticker !== 'VOO' && (!v || v.p !== t.voo)) setQuote(state, 'VOO', t.date, t.voo, 'your trade');
  }

  // Removes the last trade and any price that only came from it (so a typo does not linger).
  function undo(state) {
    state.trades.pop();
    for (const ticker in state.quotes) {
      for (const d in state.quotes[ticker]) if (['your trade', 'split estimate'].includes(state.quotes[ticker][d].src)) delete state.quotes[ticker][d];
      if (!Object.keys(state.quotes[ticker]).length) delete state.quotes[ticker];
    }
    const seed = newState().quotes.VOO;
    state.quotes.VOO = Object.assign({}, seed, state.quotes.VOO);
    const trades = state.trades;
    state.trades = [];
    trades.forEach((t) => addTrade(state, t));
  }

  // Cleans an AI scan reply. Anything without a valid ticker and all three ratings is dropped.
  function cleanScan(out, wanted, today) {
    const pick = (v, list) => list.find((x) => x.toLowerCase() === String(v).trim().toLowerCase());
    const text = (v) => (typeof v === 'string' ? v.trim().slice(0, 400) : '');
    const seen = new Set();
    return (out && Array.isArray(out.stocks) ? out.stocks : []).map((s) => {
      if (!s) return null;
      const price = Number(s.price), date = String(s.date);
      const dated = isPrice(price) && isDate(date) && date <= today;
      return {
        ticker: String(s.ticker).toUpperCase(),
        call: pick(s.call, ['Buy', 'Hold', 'Sell']),
        risk: pick(s.risk, ['Low', 'Medium', 'High']),
        potential: pick(s.potential, ['Low', 'Medium', 'High']),
        price: dated ? price : null, date: dated ? date : null,
        why: text(s.why), danger: text(s.danger),
        sources: (Array.isArray(s.sources) ? s.sources : []).map(String).filter((u) => /^https:\/\//.test(u)).slice(0, 3),
      };
    }).filter((s) => {
      if (!s || !isTicker(s.ticker) || !s.call || !s.risk || !s.potential) return false;
      if ((wanted && !wanted.includes(s.ticker)) || seen.has(s.ticker)) return false;
      return !!seen.add(s.ticker);
    }).slice(0, 5);
  }

  const api = { newState, quoteAt, replay, series, worstDrop, checkTrade, checkSplit, checkDividend, switchBook, addWatch, restore, addTrade, undo, cleanScan, setQuote, isTicker, isDate, isPrice };
  if (typeof module !== 'undefined') module.exports = api; else root.PP = api;
})(this);
