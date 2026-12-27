#!/usr/bin/env node
// Compare the effect of several number changes on the faction win rates.
//   node tools/sweep.js sweep.json [games]     sweep.json: {"label": {"UNITS.x.cost": 1}, ...}
const fs = require('fs');
const os = require('os');
const { jobs, runAll, summarise } = require('./simulate');

(async () => {
  const sets = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const games = +process.argv[3] || 600;
  for (const [label, tune] of Object.entries(sets)) {
    const s = summarise(await runAll(jobs(games, 1, 'normal', tune, true), os.cpus().length));
    console.log(label.padEnd(22), Object.entries(s.factionWinPct).map(([k, v]) => `${k.slice(0, 5)} ${String(v).padStart(4)}`).join('  '),
      ` len ${s.avgMinutes} early ${s.earlyLeaderWinsPct} |`, Object.values(s.matchups).join('; '));
  }
})();
