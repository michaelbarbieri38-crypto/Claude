// Balance playtest: bots with different strategies play many careers.
// Run: node stock-tycoon/test/sim.js [games] [weeks]
require('../js/data.js');
require('../js/engine.js');
const { engine: E, data: D } = globalThis.CD;

const GAMES = +process.argv[2] || 200;
const WEEKS = +process.argv[3] || 104;

const BOTS = {
  // Leaves every client in cash.
  idle: () => {},
  // Picks a random handful of stocks each month.
  random(S, r) {
    for (const cl of S.clients) {
      if (S.week % 4 && Object.keys(cl.hold).length) continue;
      const mix = {};
      for (let i = 0; i < 4; i++) mix[D.COMPANIES[Math.floor(r() * D.COMPANIES.length)].id] = 0.25;
      E.rebalance(S, cl.cid, mix);
    }
  },
  // Uses the suited preset and leaves it alone.
  preset(S) {
    for (const cl of S.clients) if (!Object.keys(cl.hold).length) E.rebalance(S, cl.cid, E.presetMix(cl));
  },
  // Preset core, plus bets on rumors that sound good (or are good, with an analyst).
  news(S) {
    for (const cl of S.clients) {
      const mix = E.presetMix(cl);
      const done = E.value(cl) / cl.start - 1 >= cl.goal;
      const good = S.rumors.filter(ru => ru.dir > 0 &&
        (S.upgrades.analyst ? ru.p > 0.55 : ru.source === 'A well-placed source') &&
        !(E.company(ru.cid).tags || []).some(t => cl.ban.includes(t)));
      if (done) for (const id in mix) mix[id] *= 0.5;
      else if (good.length && cl.risk > 1) {
        const share = Math.min(E.singleCap(cl.risk), [0, 0, 0.1, 0.18, 0.25, 0.35][cl.risk]);
        const take = good.slice(0, cl.risk >= 4 ? 2 : 1);
        for (const id in mix) mix[id] *= 1 - share * take.length;
        for (const ru of take) mix[ru.cid] = (mix[ru.cid] || 0) + share;
      }
      E.rebalance(S, cl.cid, mix);
    }
  }
};

function play(seed, bot, difficulty) {
  let x = seed * 7919 + 13;
  const r = () => ((x = (x * 48271) % 2147483647) / 2147483647);
  const S = E.newGame(seed, { difficulty });
  const marks = {};
  for (let w = 0; w < WEEKS && !S.over; w++) {
    for (const p of S.prospects.slice().sort((a, b) => b.money - a.money)) {
      if (S.clients.length < E.slots(S)) E.accept(S, p.pid);
    }
    for (const id of ['desk2', 'analyst', 'tea', 'clerk', 'desk3', 'broker', 'wire', 'terminal', 'desk4', 'storm']) {
      const u = D.UPGRADES.find(y => y.id === id);
      if (!S.upgrades[id] && S.cash > u.cost + 400) E.buy(S, id);
    }
    if (S.request) E.answerRequest(S, S.request.type === 'withdraw');
    BOTS[bot](S, r);
    E.ringBell(S);
    for (const cl of S.clients) {
      if (!Number.isFinite(E.value(cl)) || E.value(cl) < 0) throw new Error('bad value ' + seed);
    }
    if (!Number.isFinite(S.cash)) throw new Error('bad cash ' + seed);
    for (const [k, rep] of [['junior', 25], ['trusted', 70], ['partner', 150], ['legend', 300]]) {
      if (!marks[k] && S.rep >= rep) marks[k] = S.week;
    }
  }
  return { S, marks };
}

const median = a => (a.length ? a.slice().sort((p, q) => p - q)[a.length >> 1] : '-');
for (const difficulty of ['normal', 'hard']) {
  console.log(`\n== ${difficulty}: ${GAMES} careers of ${WEEKS} weeks ==`);
  for (const bot of Object.keys(BOTS)) {
    let bust = 0, contracts = 0, met = 0, lost = 0, stars = 0;
    const cash = [], rep = [], m = { junior: [], trusted: [], partner: [], legend: [] };
    for (let g = 1; g <= GAMES; g++) {
      const { S, marks } = play(g, bot, difficulty);
      if (S.over) bust++;
      contracts += S.stats.contracts; met += S.stats.met; lost += S.stats.lost; stars += S.stats.stars;
      cash.push(Math.round(S.cash)); rep.push(S.rep);
      for (const k in marks) m[k].push(marks[k]);
    }
    const pc = k => `${k} ${Math.round((100 * m[k].length) / GAMES)}%@w${median(m[k])}`;
    console.log(`${bot.padEnd(7)} bust ${Math.round((100 * bust) / GAMES)}%  goals ${contracts ? Math.round((100 * met) / contracts) : 0}% of ${(contracts / GAMES).toFixed(1)}  walkouts ${(lost / GAMES).toFixed(1)}  stars ${contracts ? (stars / contracts).toFixed(2) : 0}  cash ${median(cash)}  rep ${median(rep)} | ${Object.keys(m).map(pc).join('  ')}`);
  }
}
