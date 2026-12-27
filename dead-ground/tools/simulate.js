#!/usr/bin/env node
// Plays computer-vs-computer matches and reports balance figures.
//   node tools/simulate.js --games 300 [--seed 1] [--json out.json] [--difficulty normal]
const { Worker, isMainThread, workerData, parentPort } = require('worker_threads');
const os = require('os');
const fs = require('fs');
const DG = require('./load');

const IDS = Object.keys(DG.FACTIONS);

// Try out numbers without editing the data file: {"UNITS.c_rifles.cost": 240}
function applyTune(tune) {
  for (const [key, value] of Object.entries(tune)) {
    const path = key.split('.');
    let o = DG;
    while (path.length > 1) o = o[path.shift()];
    o[path[0]] = value;
  }
}

function play(job) {
  const t0 = Date.now();
  if (job.tune) applyTune(job.tune);
  let early = -1, lead = 0, lastSign = 0, swings = 0;
  const game = DG.runMatch({
    seed: job.seed, factions: job.factions, theme: job.theme,
    difficulty: job.difficulty,
    onTick(g) {
      if (g.tick % 50) return;
      const owned = [0, 0];
      for (const p of g.points) if (p.owner >= 0) owned[p.owner]++;
      lead += owned[0] - owned[1];
      if (early < 0 && g.time >= 180) early = lead > 0 ? 0 : lead < 0 ? 1 : -1;
      const sign = Math.sign(g.teams[0].tickets - g.teams[1].tickets);
      if (sign && lastSign && sign !== lastSign) swings++;
      if (sign) lastSign = sign;
    },
  });
  return {
    seed: job.seed, factions: job.factions, theme: game.map.theme, winner: game.winner, reason: game.reason,
    time: game.time, early, swings, tickets: game.teams.map((t) => t.tickets), ms: Date.now() - t0,
    stats: game.teams.map((t) => t.stats),
  };
}

function jobs(games, seed0, difficulty, tune, cross) {
  // Every faction pair, each played from both seats on every map theme.
  const pairs = [];
  for (const a of IDS) for (const b of IDS) if (!cross || a !== b) pairs.push([a, b]);
  const out = [];
  for (let i = 0; i < games; i++) {
    const pair = pairs[i % pairs.length];
    const round = Math.floor(i / pairs.length);
    out.push({ seed: seed0 + round * 13, factions: pair, theme: DG.THEMES[round % DG.THEMES.length], difficulty: [difficulty, difficulty], tune });
  }
  return out;
}

function runAll(list, threads) {
  return new Promise((resolve, reject) => {
    const results = [];
    let next = 0, live = 0;
    const n = Math.min(threads, list.length);
    for (let w = 0; w < n; w++) {
      const worker = new Worker(__filename, { workerData: { worker: true } });
      live++;
      const feed = () => {
        if (next >= list.length) { worker.terminate(); if (--live === 0) resolve(results); return; }
        worker.postMessage(list[next++]);
      };
      worker.on('message', (r) => { results.push(r); feed(); });
      worker.on('error', reject);
      feed();
    }
  });
}

function summarise(results) {
  const fac = {}, matchup = {}, theme = {}, units = {};
  const seat = [0, 0, 0];
  let time = 0, timeouts = 0;
  for (const id of IDS) fac[id] = { games: 0, wins: 0 };
  let earlyN = 0, earlyWon = 0, swung = 0;
  for (const r of results) {
    if (r.early >= 0 && r.winner >= 0) { earlyN++; if (r.early === r.winner) earlyWon++; }
    if (r.swings) swung++;
    time += r.time; if (r.reason === 'time') timeouts++;
    seat[r.winner < 0 ? 2 : r.winner]++;
    const [a, b] = r.factions;
    if (a !== b) {
      fac[a].games++; fac[b].games++;
      if (r.winner === 0) fac[a].wins++; else if (r.winner === 1) fac[b].wins++; else { fac[a].wins += 0.5; fac[b].wins += 0.5; }
      const key = [a, b].sort().join(' v ');
      const m = (matchup[key] = matchup[key] || { games: 0, first: 0 });
      const first = key.split(' v ')[0];
      m.games++;
      if (r.winner >= 0 && r.factions[r.winner] === first) m.first++;
      else if (r.winner < 0) m.first += 0.5;
      const th = (theme[r.theme] = theme[r.theme] || {});
      for (const [i, id] of r.factions.entries()) {
        th[id] = th[id] || { games: 0, wins: 0 };
        th[id].games++; if (r.winner === i) th[id].wins++;
      }
    }
    for (const t of [0, 1]) {
      const st = r.stats[t];
      for (const key of DG.FACTIONS[r.factions[t]].units) {
        const u = (units[key] = units[key] || { bought: 0, dmg: 0, kills: 0, lost: 0 });
        u.bought += (st.bought[key] || 0) + DG.FACTIONS[r.factions[t]].start.filter((k) => k === key).length;
        u.dmg += st.dmgByUnit[key] || 0;
        u.kills += st.killsByUnit[key] || 0;
        u.lost += st.lostByUnit[key] || 0;
      }
    }
  }
  const pct = (a, b) => (b ? Math.round(1000 * a / b) / 10 : 0);
  return {
    games: results.length,
    avgMinutes: +(time / results.length / 60).toFixed(1),
    timeoutPct: pct(timeouts, results.length),
    earlyLeaderWinsPct: pct(earlyWon, earlyN),
    leadChangedPct: pct(swung, results.length),
    seatWins: { south: pct(seat[0], results.length), north: pct(seat[1], results.length), draw: pct(seat[2], results.length) },
    factionWinPct: Object.fromEntries(IDS.map((id) => [id, pct(fac[id].wins, fac[id].games)])),
    matchups: Object.fromEntries(Object.entries(matchup).map(([k, m]) => [k, `${pct(m.first, m.games)}% for ${k.split(' v ')[0]} (${m.games})`])),
    themes: Object.fromEntries(Object.entries(theme).map(([k, v]) => [k, IDS.map((id) => `${id} ${pct(v[id].wins, v[id].games)}`).join(', ')])),
    units: Object.fromEntries(Object.entries(units).map(([k, u]) => {
      const spent = u.bought * DG.UNITS[k].cost;
      return [k, { bought: u.bought, dmgPer100: spent ? Math.round(100 * u.dmg / spent) : 0, killsPer1000: spent ? +(1000 * u.kills / spent).toFixed(1) : 0 }];
    })),
    avgMs: Math.round(results.reduce((s, r) => s + r.ms, 0) / results.length),
  };
}

if (!isMainThread && workerData && workerData.worker) {
  parentPort.on('message', (job) => parentPort.postMessage(play(job)));
} else if (require.main === module) {
  const args = process.argv.slice(2);
  const opt = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; };
  const games = +opt('games', 90), seed = +opt('seed', 1);
  const t0 = Date.now();
  runAll(jobs(games, seed, opt('difficulty', 'normal'), JSON.parse(opt('tune', 'null')), args.includes('--cross')), +opt('threads', os.cpus().length)).then((results) => {
    const s = summarise(results);
    s.wallSeconds = Math.round((Date.now() - t0) / 1000);
    if (args.includes('--brief')) { const { units, themes, ...rest } = s; console.log(JSON.stringify(rest)); }
    else console.log(JSON.stringify(s, null, 1));
    if (opt('json')) fs.writeFileSync(opt('json'), JSON.stringify(s, null, 1));
  }).catch((e) => { console.error(e); process.exit(1); });
}

module.exports = { play, jobs, runAll, summarise };
