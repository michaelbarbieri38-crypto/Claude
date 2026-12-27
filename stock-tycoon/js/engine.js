// Game rules. No DOM in here, so tests can play thousands of weeks in Node.
(function (root) {
  const CD = (root.CD = root.CD || {});
  const D = () => CD.data;

  const SAVE_VERSION = 1;
  const FEE = 0.001; // weekly share of assets under management
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  // ---------- seeded randomness, stored in the save so a week replays the same ----------
  function rand(S) {
    let t = (S.rng = (S.rng + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function gauss(S) {
    const u = Math.max(rand(S), 1e-9), v = rand(S);
    return clamp(Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v), -3, 3);
  }
  const pick = (S, arr) => arr[Math.floor(rand(S) * arr.length)];

  const company = id => D().COMPANIES.find(c => c.id === id);
  const fund = id => D().FUNDS.find(f => f.id === id);
  const asset = id => company(id) || fund(id);

  // ---------- market regimes ----------
  const REGIMES = {
    fair: { mu: 0.0042, sd: 0.012, name: 'Fair winds' },
    calm: { mu: 0.0018, sd: 0.009, name: 'Still water' },
    rough: { mu: -0.001, sd: 0.025, name: 'Choppy' },
    storm: { mu: -0.012, sd: 0.028, name: 'Storm' }
  };
  const TURN = {
    fair: [['calm', 0.09], ['rough', 0.05]],
    calm: [['fair', 0.14], ['rough', 0.06]],
    rough: [['fair', 0.14], ['calm', 0.12], ['storm', 0.08]],
    storm: [['rough', 0.34], ['calm', 0.12]]
  };

  // ---------- new game ----------
  function newGame(seed, opts) {
    opts = opts || {};
    const S = {
      v: SAVE_VERSION,
      seed: seed >>> 0, rng: seed >>> 0,
      difficulty: opts.difficulty || 'normal',
      firm: opts.firm || 'Corner Desk',
      week: 1,
      cash: opts.difficulty === 'hard' ? 500 : 900,
      rep: 0,
      debtWeeks: 0,
      over: null,
      regime: 'fair', nextRegime: 'fair',
      rate: 0,
      stocks: {},
      clients: [], prospects: [], done: [],
      upgrades: {},
      rumors: [], calendar: {},
      lastReport: null,
      journal: [],
      firmHistory: [],
      achievements: {},
      stats: { earned: 0, contracts: 0, met: 0, lost: 0, bestWeek: 0, stars: 0 },
      request: null,
      nextId: 1,
      seenHelp: false
    };
    for (const c of D().COMPANIES) {
      S.stocks[c.id] = { price: c.price, fair: c.price * Math.exp(gauss(S) * 0.08), hist: [c.price] };
    }
    for (const f of D().FUNDS) S.stocks[f.id] = { price: f.price, fair: f.price, hist: [f.price] };
    // Staggered earnings, one or two companies a week.
    D().COMPANIES.forEach((c, i) => { S.calendar[c.id] = 3 + ((i * 7) % 13); });
    // A few weeks of back history so the first charts have shape.
    for (let i = 0; i < 16; i++) moveMarket(S, {}, true);
    refillProspects(S, true);
    makeRumors(S);
    return S;
  }

  // ---------- rumors ----------
  function makeRumors(S) {
    const n = 2 + (S.upgrades.wire ? 1 : 0);
    const used = new Set();
    S.rumors = [];
    for (let i = 0; i < n; i++) {
      const R = pick(S, D().RUMORS);
      const pool = D().COMPANIES.filter(c => (!R.sectors || R.sectors.includes(c.sector)) && !used.has(c.id));
      if (!pool.length) continue;
      const c = pick(S, pool);
      used.add(c.id);
      const p = 0.22 + rand(S) * 0.63;
      // What the source sounds like is only loosely tied to the true odds.
      const heard = p + gauss(S) * 0.13;
      const source = heard > 0.64 ? 'A well-placed source' : heard > 0.44 ? 'The trade papers' : 'A dockside whisper';
      const size = R.size * (0.75 + rand(S) * 0.5);
      const rumor = {
        cid: c.id, dir: R.dir, size, p, source,
        truth: rand(S) < p,
        text: R.text.replace('{c}', c.name),
        yes: R.yes.replace('{c}', c.name),
        no: R.no.replace('{c}', c.name)
      };
      S.rumors.push(rumor);
      // The street hears it too: part of the move is priced in before you trade.
      const st = S.stocks[c.id];
      st.price *= Math.exp(R.dir * size * 0.22);
      st.hist[st.hist.length - 1] = st.price;
    }
  }

  // ---------- one week of prices ----------
  function moveMarket(S, out, quiet) {
    const news = [];
    const shock = {};
    const add = (id, x) => { shock[id] = (shock[id] || 0) + x; };

    if (!quiet) {
      S.regime = S.nextRegime;
    }
    // Decide next week's weather now, so the weather glass can warn about it.
    let r = rand(S), acc = 0, next = S.regime;
    for (const [to, p] of TURN[S.regime]) { acc += p; if (r < acc) { next = to; break; } }
    S.nextRegime = next;

    const reg = REGIMES[S.regime];
    let market = reg.mu + reg.sd * gauss(S);
    let crash = false;
    if (!quiet && S.regime === 'storm' && rand(S) < 0.22 && S.week > 6) {
      market -= 0.05 + rand(S) * 0.04;
      crash = true;
      news.push({ kind: 'macro', tone: -1, text: 'Panic on the exchange: nearly everything is being sold' });
    }

    let rateMove = 0;
    if (!quiet && rand(S) < 0.07) {
      rateMove = rand(S) < 0.5 ? 1 : -1;
      S.rate = clamp(S.rate + rateMove, -3, 3);
      news.push({ kind: 'macro', tone: -rateMove, text: rateMove > 0 ? 'The city bank raises interest rates' : 'The city bank cuts interest rates' });
    }

    const sector = {};
    for (const k of Object.keys(D().SECTORS)) sector[k] = gauss(S) * 0.01;
    if (!quiet && rand(S) < 0.2) {
      const sn = pick(S, D().SECTOR_NEWS);
      sector[sn.sector] += sn.size;
      news.push({ kind: 'sector', tone: Math.sign(sn.size), text: sn.text, sector: sn.sector });
    }
    if (rateMove) { sector.finance += rateMove * 0.035; market -= rateMove * 0.012; }

    if (!quiet) {
      for (const ru of S.rumors) {
        if (ru.truth) add(ru.cid, ru.dir * ru.size * 0.78);
        else add(ru.cid, -ru.dir * ru.size * 0.45);
        news.push({ kind: 'rumor', tone: ru.truth ? ru.dir : -ru.dir, text: ru.truth ? ru.yes : ru.no, cid: ru.cid, truth: ru.truth });
      }
      for (const c of D().COMPANIES) {
        if (S.calendar[c.id] !== S.week) continue;
        S.calendar[c.id] = S.week + 13;
        const st = S.stocks[c.id];
        const lean = clamp(Math.log(st.fair / st.price), -0.2, 0.2);
        const x = lean * 0.3 + gauss(S) * 0.05;
        add(c.id, x);
        news.push({ kind: 'earnings', tone: Math.sign(x), cid: c.id, text: x > 0.02 ? `${c.name} beats forecasts` : x < -0.02 ? `${c.name} disappoints on earnings` : `${c.name} reports, roughly as expected` });
      }
      const rumored = new Set(S.rumors.map(x => x.cid));
      if (rand(S) < 0.3) {
        const sh = pick(S, D().SHOCKS);
        const pool = D().COMPANIES.filter(c => (!sh.sectors || sh.sectors.includes(c.sector)) && !rumored.has(c.id));
        const c = pick(S, pool);
        if (c) {
          add(c.id, sh.size * (0.7 + rand(S) * 0.6));
          news.push({ kind: 'shock', tone: Math.sign(sh.size), text: sh.text.replace('{c}', c.name), cid: c.id });
        }
      }
    }

    const moves = {};
    let sum = 0, clean = 0, cleanN = 0;
    for (const c of D().COMPANIES) {
      const st = S.stocks[c.id];
      st.fair *= Math.exp(c.growth + gauss(S) * 0.012 + (shock[c.id] || 0) * 0.6 + (sector[c.sector] || 0) * 0.5);
      // Fair value never strays absurdly far from the price.
      st.fair = clamp(st.fair, st.price * 0.6, st.price * 1.7);
      const pull = 0.035 * Math.log(st.fair / st.price);
      let x = c.beta * market + sector[c.sector] + c.vol * 0.78 * gauss(S) + pull + (shock[c.id] || 0);
      x = clamp(x, -0.45, 0.45);
      const old = st.price;
      st.price = Math.max(1, st.price * Math.exp(x));
      moves[c.id] = st.price / old - 1;
      sum += moves[c.id];
      if (!c.tags) { clean += moves[c.id]; cleanN++; }
    }
    const idx = { HVX: sum / D().COMPANIES.length, GRN: clean / cleanN };
    idx.BND = 0.0007 + S.rate * 0.00012 - rateMove * 0.014 + gauss(S) * 0.0022 + (crash ? 0.008 : 0);
    for (const id in idx) {
      const st = S.stocks[id];
      moves[id] = idx[id];
      st.price *= 1 + idx[id];
      st.fair = st.price;
    }
    for (const id in S.stocks) {
      const h = S.stocks[id].hist;
      h.push(Math.round(S.stocks[id].price * 100) / 100);
      if (h.length > 53) h.shift();
    }
    out.moves = moves;
    out.news = news;
    out.crash = crash;
  }

  // ---------- portfolios ----------
  // A portfolio is dollars of cash plus dollars in each asset.
  const value = cl => cl.cash + Object.values(cl.hold).reduce((a, b) => a + b, 0);
  const weights = cl => {
    const v = value(cl) || 1, w = {};
    for (const id in cl.hold) w[id] = cl.hold[id] / v;
    return w;
  };
  const feeRate = S => (S.upgrades.broker ? 0.001 : 0.002);

  // Rough weekly swing of a set of weights, used for the risk meter and client moods.
  function riskOf(w) {
    let beta = 0, own = 0;
    for (const id in w) {
      const c = company(id);
      if (c) { beta += w[id] * c.beta; own += (w[id] * c.vol) ** 2; }
      else if (id === 'BND') beta += w[id] * 0.12;
      else beta += w[id] * (id === 'GRN' ? 1.0 : 0.98);
    }
    return Math.sqrt((beta * 0.017) ** 2 + own);
  }
  // Weekly swing each temperament is comfortable with: [bored below, nervous above].
  const COMFORT = { 1: [0, 0.011], 2: [0.003, 0.016], 3: [0.008, 0.024], 4: [0.013, 0.033], 5: [0.018, 0.06] };
  const RISK_SCALE = 0.05;
  const singleCap = risk => [0, 0.2, 0.25, 0.3, 0.4, 0.5][risk];

  function problems(cl, w) {
    w = w || weights(cl);
    const out = [];
    for (const id in w) {
      if (w[id] < 0.001) continue;
      const a = asset(id);
      const bad = (a.tags || []).filter(t => cl.ban.includes(t));
      if (bad.length) out.push({ kind: 'ban', id, text: `${a.name} breaks their no ${D().TAGS[bad[0]]} rule` });
      if (company(id) && w[id] > singleCap(cl.risk) + 0.005) out.push({ kind: 'conc', id, text: `Too much in ${a.name} (their limit is ${Math.round(singleCap(cl.risk) * 100)}%)` });
    }
    const rk = riskOf(w), [lo, hi] = COMFORT[cl.risk];
    if (rk > hi * 1.06) out.push({ kind: 'hot', text: 'Riskier than they are comfortable with' });
    else if (rk < lo * 0.9) out.push({ kind: 'cold', text: 'So cautious they will grow impatient' });
    return out;
  }

  // Set a client's mix as target fractions. Returns { ok, cost } or { ok:false, why }.
  function rebalance(S, cid, target) {
    const cl = S.clients.find(c => c.cid === cid);
    if (!cl) return { ok: false, why: 'No such client' };
    const ids = Object.keys(target).filter(id => target[id] > 0.0001);
    const total = ids.reduce((a, id) => a + target[id], 0);
    if (total > 1.0001 || ids.some(id => !asset(id) || !(target[id] >= 0))) return { ok: false, why: 'The mix adds up to more than everything' };
    if (S.upgrades.clerk) {
      const ban = problems(cl, target).find(p => p.kind === 'ban');
      if (ban) return { ok: false, why: 'Your clerk refuses: ' + ban.text };
    }
    const v = value(cl);
    let traded = 0;
    for (const id of new Set([...ids, ...Object.keys(cl.hold)])) traded += Math.abs((target[id] || 0) * v - (cl.hold[id] || 0));
    const cost = traded * feeRate(S);
    const after = v - cost;
    cl.hold = {};
    for (const id of ids) cl.hold[id] = after * target[id];
    cl.cash = after - Object.values(cl.hold).reduce((a, b) => a + b, 0);
    if (cl.cash < 0.005) cl.cash = 0;
    return { ok: true, cost };
  }

  function presetMix(cl) {
    const ok = id => !(asset(id).tags || []).some(t => cl.ban.includes(t));
    const index = ok('HVX') ? 'HVX' : 'GRN';
    const mix = {
      1: { BND: 0.65, [index]: 0.25 },
      2: { BND: 0.4, [index]: 0.5 },
      3: { BND: 0.15, [index]: 0.8 },
      4: { [index]: 0.7 },
      5: { [index]: 0.4 }
    }[cl.risk];
    if (cl.risk >= 4) {
      const cap = singleCap(cl.risk);
      const names = D().COMPANIES.filter(c => ok(c.id) && c.beta >= 1.2).slice(0, cl.risk === 5 ? 3 : 2);
      const each = Math.min(cap, (1 - mix[index]) / names.length);
      for (const c of names) mix[c.id] = each;
    }
    return mix;
  }

  // ---------- clients ----------
  function rankOf(rep) {
    let r = D().RANKS[0];
    for (const x of D().RANKS) if (rep >= x.rep) r = x;
    return r;
  }
  const slots = S => 2 + (S.upgrades.desk2 ? 1 : 0) + (S.upgrades.desk3 ? 1 : 0) + (S.upgrades.desk4 ? 1 : 0);

  function makeProspect(S, def) {
    // Each repeat engagement asks a little more and brings a little more.
    const times = S.done.filter(d => d.key === def.key).length;
    const jitter = 0.85 + rand(S) * 0.3;
    return {
      pid: S.nextId++, key: def.key, name: def.name, risk: def.risk, ban: def.ban.slice(),
      want: def.want, hello: def.hello, weeks: def.weeks, tier: def.tier,
      goal: Math.round(def.goal * (1 + 0.1 * Math.min(times, 4)) * ({ easy: 0.6, hard: 1.0 }[S.difficulty] || 0.8) * 1000) / 1000,
      maxDrop: def.maxDrop,
      money: Math.round((def.money * jitter * (1 + 0.25 * Math.min(times, 4))) / 500) * 500,
      expires: S.week + 6
    };
  }

  function refillProspects(S, first) {
    S.prospects = S.prospects.filter(p => p.expires > S.week);
    const tier = rankOf(S.rep).tier;
    const busy = new Set([...S.clients, ...S.prospects].map(c => c.key));
    const recent = new Set(S.done.filter(d => S.week - d.week < 8).map(d => d.key));
    while (S.prospects.length < 3) {
      let pool = D().CLIENTS.filter(c => c.tier <= tier && !busy.has(c.key) && !recent.has(c.key));
      if (!pool.length) pool = D().CLIENTS.filter(c => c.tier <= tier && !busy.has(c.key));
      if (!pool.length) break;
      if (first) pool = pool.filter(c => ['rosa', 'otto', 'june', 'dario'].includes(c.key) && !busy.has(c.key));
      // Bigger fish show up more often once you can land them.
      const bag = [];
      for (const c of pool) for (let i = 0; i <= c.tier * 2; i++) bag.push(c);
      const def = pick(S, bag);
      busy.add(def.key);
      S.prospects.push(makeProspect(S, def));
    }
  }

  function accept(S, pid) {
    const i = S.prospects.findIndex(p => p.pid === pid);
    if (i < 0) return { ok: false, why: 'They have gone elsewhere' };
    if (S.clients.length >= slots(S)) return { ok: false, why: 'No free desk. Finish a contract or buy another desk.' };
    const p = S.prospects.splice(i, 1)[0];
    const cl = {
      cid: p.pid, key: p.key, name: p.name, risk: p.risk, ban: p.ban, want: p.want, hello: p.hello,
      goal: p.goal, maxDrop: p.maxDrop, weeks: p.weeks, left: p.weeks, tier: p.tier,
      start: p.money, cash: p.money, hold: {}, peak: p.money, trust: 60, worstDrop: 0,
      hist: [p.money], say: p.hello
    };
    S.clients.push(cl);
    grant(S, 'first');
    if (S.clients.length >= 5) grant(S, 'full');
    log(S, `${p.name} signed on with $${p.money.toLocaleString('en-US')}.`);
    checkWealth(S);
    return { ok: true, client: cl };
  }

  function dismiss(S, pid) {
    S.prospects = S.prospects.filter(p => p.pid !== pid);
  }

  function grant(S, id) {
    if (S.achievements[id]) return;
    S.achievements[id] = S.week;
    (S.fresh = S.fresh || []).push(id);
  }
  function log(S, text) {
    S.journal.unshift({ week: S.week, text });
    if (S.journal.length > 60) S.journal.pop();
  }
  const aum = S => S.clients.reduce((a, c) => a + value(c), 0);
  function checkWealth(S) {
    const a = aum(S);
    if (a >= 250000) grant(S, 'aum');
    if (a >= 1000000) grant(S, 'million');
  }

  const rent = S => {
    const desks = slots(S) - 2;
    return Math.round([38, 60, 110, 210][desks] * ({ easy: 0.75, hard: 1.55 }[S.difficulty] || 1));
  };

  function starsFor(cl) {
    const gain = value(cl) / cl.start - 1;
    const met = gain >= cl.goal - 1e-9;
    if (met && cl.worstDrop <= cl.maxDrop && cl.trust >= 70) return 3;
    if (met) return 2;
    if (gain >= cl.goal * 0.5 && cl.worstDrop <= cl.maxDrop) return 1;
    return 0;
  }

  // Settle a finished or abandoned contract.
  function settle(S, cl, walked, report) {
    const v = value(cl), gain = v / cl.start - 1;
    let stars = 0, bonus = 0, rep = 0;
    if (walked) {
      rep = -6 - cl.tier * 4;
      // The complaints board makes you make it right.
      bonus = -({ easy: 60, hard: 260 }[S.difficulty] || 140) * (cl.tier + 1);
      S.stats.lost++;
    } else {
      stars = starsFor(cl);
      bonus = Math.max(0, v - cl.start) * (stars >= 2 ? 0.14 : 0.07);
      if (stars >= 2) bonus += cl.start * 0.006;
      rep = [-4 - cl.tier * 2, 5 + cl.tier * 2, 12 + cl.tier * 6, 18 + cl.tier * 9][stars];
      S.stats.contracts++;
      S.stats.stars += stars;
      if (stars >= 2) { S.stats.met++; grant(S, 'goal'); }
      if (stars === 3) grant(S, 'three');
      if (stars >= 2 && cl.key === 'found') grant(S, 'clean');
    }
    S.cash += bonus;
    if (bonus > 0) S.stats.earned += bonus;
    S.rep = Math.max(0, S.rep + rep);
    S.done.push({ key: cl.key, week: S.week, stars, gain });
    S.clients = S.clients.filter(c => c !== cl);
    const res = { cid: cl.cid, key: cl.key, name: cl.name, want: cl.want, walked, stars, gain, goal: cl.goal, bonus, rep };
    report.finished.push(res);
    log(S, walked ? `${cl.name} walked out.` : `${cl.name}’s contract closed: ${stars} star${stars === 1 ? '' : 's'}.`);
    return res;
  }

  function react(S, cl, ret, probs) {
    const gain = value(cl) / cl.start - 1;
    const worst = probs.find(p => p.kind === 'ban');
    const lines = {
      idle: ['It is all still sitting there. Are you going to invest it?', 'I did not sign up to own a pile of cash.'],
      ban: ['You bought WHAT? We talked about this.', 'That is exactly what I asked you to avoid.'],
      drop: ['I cannot sleep. How low does this go?', 'That is more than I said I could lose.'],
      hot: ['This feels like gambling with my savings.', 'Is it meant to lurch about like that?'],
      cold: ['My money is napping. Wake it up.', 'I could have hidden it in a teapot.'],
      conc: ['All those eggs, one basket...', 'Why so much in one name?'],
      up: ['Oh, that is a lovely number.', 'Keep that up and I will bring a friend.', 'I told my neighbor you are a marvel.'],
      down: ['Hm. Not our best week.', 'I trust you. Mostly.'],
      won: ['We are already there. Do not lose it!', 'Goal reached. Gently now.'],
      fine: ['Steady as she goes.', 'No complaints.', 'Carry on.']
    };
    let k = 'fine';
    if (!Object.keys(cl.hold).length) k = 'idle';
    else if (worst) k = 'ban';
    else if (cl.worstDrop > cl.maxDrop && 1 - value(cl) / cl.peak > cl.maxDrop * 0.8) k = 'drop';
    else if (probs.some(p => p.kind === 'hot')) k = 'hot';
    else if (probs.some(p => p.kind === 'cold')) k = 'cold';
    else if (probs.some(p => p.kind === 'conc')) k = 'conc';
    else if (gain >= cl.goal) k = 'won';
    else if (ret > 0.012) k = 'up';
    else if (ret < -0.012) k = 'down';
    cl.say = pick(S, lines[k]);
    cl.mood = k;
  }

  // ---------- client requests: small decisions between weeks ----------
  function maybeRequest(S) {
    S.request = null;
    if (!S.clients.length || S.week < 4 || rand(S) > 0.16) return;
    const cl = pick(S, S.clients);
    if (cl.left < 3) return;
    const type = rand(S) < 0.5 ? 'withdraw' : 'tip';
    if (type === 'withdraw') {
      const amount = Math.round((value(cl) * (0.06 + rand(S) * 0.06)) / 100) * 100;
      const why = pick(S, ['the roof is leaking', 'a cousin is getting married', 'the boat needs a new mast', 'taxes came due', 'a tooth needs pulling, expensively']);
      S.request = { type, cid: cl.cid, amount, why };
    } else {
      const ok = D().COMPANIES.filter(c => !(c.tags || []).some(t => cl.ban.includes(t)));
      const c = pick(S, ok);
      S.request = { type, cid: cl.cid, stock: c.id, share: Math.min(0.2, singleCap(cl.risk)) };
    }
  }

  function answerRequest(S, yes) {
    const q = S.request;
    if (!q) return { ok: false };
    S.request = null;
    const cl = S.clients.find(c => c.cid === q.cid);
    if (!cl) return { ok: false };
    if (q.type === 'withdraw') {
      if (yes) {
        const v = value(cl), take = Math.min(q.amount, v * 0.5);
        const fromCash = Math.min(cl.cash, take);
        const rest = take - fromCash;
        const held = v - cl.cash;
        cl.cash -= fromCash;
        if (rest > 0 && held > 0) {
          const k = 1 - rest / held;
          for (const id in cl.hold) cl.hold[id] *= k;
          cl.cash = Math.max(0, cl.cash - rest * feeRate(S));
        }
        // Money they take out does not count against you.
        const f = 1 - take / v;
        cl.start *= f; cl.peak *= f;
        cl.trust = clamp(cl.trust + 8, 0, 100);
        log(S, `Paid ${cl.name} $${Math.round(take).toLocaleString('en-US')} for when ${q.why}.`);
      } else {
        cl.trust = clamp(cl.trust - 14, 0, 100);
        log(S, `Told ${cl.name} to wait for their money.`);
      }
    } else {
      if (yes) {
        const w = weights(cl);
        delete w[q.stock];
        const sum = Object.values(w).reduce((a, b) => a + b, 0);
        const room = 1 - q.share;
        if (sum > room) for (const id in w) w[id] *= room / sum;
        w[q.stock] = q.share;
        const r = rebalance(S, cl.cid, w);
        if (r.ok) cl.trust = clamp(cl.trust + 7, 0, 100);
      } else {
        cl.trust = clamp(cl.trust - 4, 0, 100);
      }
    }
    return { ok: true };
  }

  // ---------- the week ----------
  function ringBell(S) {
    if (S.over) return null;
    if (S.request) answerRequest(S, false);
    const report = { week: S.week, clients: [], finished: [], news: [], fees: 0, rent: 0, crash: false, ach: [] };
    const before = {};
    for (const cl of S.clients) before[cl.cid] = { v: value(cl), w: weights(cl) };
    const heard = S.rumors.slice();

    const out = {};
    moveMarket(S, out, false);
    report.moves = out.moves;
    report.news = out.news;
    report.crash = out.crash;
    report.regime = S.regime;

    for (const cl of S.clients.slice()) {
      const b = before[cl.cid];
      for (const id in cl.hold) {
        const a = asset(id);
        cl.hold[id] *= 1 + out.moves[id];
        cl.cash += cl.hold[id] * (a.div || 0) / 52;
      }
      cl.cash *= 1 + Math.max(0, 0.0004 + S.rate * 0.0001);
      const v = value(cl);
      const ret = v / b.v - 1;
      cl.hist.push(Math.round(v));
      cl.peak = Math.max(cl.peak, v);
      const drop = 1 - v / cl.peak;
      cl.worstDrop = Math.max(cl.worstDrop, drop);
      cl.left--;

      const probs = problems(cl, b.w);
      let dt = 1;
      const bans = probs.filter(p => p.kind === 'ban').length;
      if (bans) dt -= 14;
      if (probs.some(p => p.kind === 'hot')) dt -= 6;
      if (probs.some(p => p.kind === 'cold')) dt -= 4;
      if (probs.some(p => p.kind === 'conc')) dt -= 4;
      if (drop > cl.maxDrop) dt -= Math.min(16, 4 + (drop - cl.maxDrop) * 200);
      else if (drop > cl.maxDrop * 0.65) dt -= 3;
      if (ret < -cl.maxDrop * 0.6) dt -= 6;
      const uninvested = !Object.keys(b.w).length;
      if (uninvested && cl.weeks - cl.left >= 2) dt -= 5;
      // Are they on pace for the goal?
      const elapsed = (cl.weeks - cl.left) / cl.weeks;
      const gain = v / cl.start - 1;
      if (gain >= cl.goal * elapsed) dt += 2.5;
      else if (elapsed > 0.4 && gain < cl.goal * elapsed * 0.4) dt -= 2;
      if (ret > 0.015) dt += 2;
      if (S.upgrades.tea) dt += dt < 0 ? -dt * 0.25 : 1;
      if (S.difficulty === 'easy' && dt < 0) dt *= 0.6;
      cl.trust = clamp(cl.trust + dt, 0, 100);
      react(S, cl, ret, probs);

      const fee = v * FEE;
      report.fees += fee;
      const row = { cid: cl.cid, key: cl.key, name: cl.name, from: b.v, to: v, ret, trust: cl.trust, dTrust: dt, say: cl.say, mood: cl.mood };
      report.clients.push(row);
      if (out.crash && ret > -0.03 && Object.keys(b.w).length) grant(S, 'storm');
      for (const ru of heard) if (ru.truth && ru.dir > 0 && (b.w[ru.cid] || 0) > 0.05) grant(S, 'rumor');

      if (cl.trust <= 0) settle(S, cl, true, report);
      else if (cl.left <= 0) settle(S, cl, false, report);
    }

    S.cash += report.fees;
    S.stats.earned += report.fees;
    report.rent = rent(S);
    S.cash -= report.rent;
    S.stats.bestWeek = Math.max(S.stats.bestWeek, report.fees);

    S.week++;
    S.firmHistory.push(Math.round(S.cash));
    if (S.firmHistory.length > 104) S.firmHistory.shift();

    if (S.week > 52) grant(S, 'year');
    checkWealth(S);
    if (S.rep >= 300) {
      grant(S, 'legend');
      if (!S.won) { S.won = S.week; report.won = true; }
    }

    if (S.cash < 0) {
      S.debtWeeks++;
      report.debt = S.debtWeeks;
      if (S.debtWeeks >= 6 || S.cash < -600) {
        S.over = { week: S.week, reason: 'The landlord changed the locks. The desk is bankrupt.' };
        report.over = true;
      }
    } else S.debtWeeks = 0;

    refillProspects(S, false);
    makeRumors(S);
    maybeRequest(S);
    report.ach = (S.fresh || []).splice(0);
    S.lastReport = report;
    return report;
  }

  function buy(S, uid) {
    const u = D().UPGRADES.find(x => x.id === uid);
    if (!u) return { ok: false, why: 'Unknown' };
    if (S.upgrades[uid]) return { ok: false, why: 'Already yours' };
    if (u.needs && !S.upgrades[u.needs]) return { ok: false, why: 'Something else comes first' };
    if (S.cash < u.cost) return { ok: false, why: `You need $${u.cost - Math.floor(S.cash)} more` };
    S.cash -= u.cost;
    S.upgrades[uid] = S.week;
    log(S, `Bought: ${u.name}.`);
    return { ok: true };
  }

  // Cheap / fair / dear reading for the ledger terminal.
  function valuation(S, id) {
    const st = S.stocks[id], x = Math.log(st.fair / st.price);
    return x > 0.08 ? 'cheap' : x < -0.08 ? 'dear' : 'fair';
  }

  function valid(S) {
    return !!(S && S.v === SAVE_VERSION && S.stocks && Array.isArray(S.clients) && Array.isArray(S.prospects) && typeof S.cash === 'number' && typeof S.week === 'number');
  }

  CD.engine = {
    SAVE_VERSION, newGame, ringBell, rebalance, presetMix, accept, dismiss, buy, answerRequest,
    FEE, value, weights, riskOf, problems, singleCap, COMFORT, RISK_SCALE, rankOf, slots, rent, starsFor,
    asset, company, fund, valuation, aum, feeRate, valid, REGIMES
  };
})(typeof window !== 'undefined' ? window : globalThis);
