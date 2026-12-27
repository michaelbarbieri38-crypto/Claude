#!/usr/bin/env node
// Same faction on both sides: the south seat should win about half the time.
//   node tools/mirror.js [games] [seed]
const { Worker, isMainThread, parentPort } = require('worker_threads');
const os = require('os');
const { runAll } = require('./simulate');
const DG = require('./load');

if (require.main === module && isMainThread) {
  const games = +process.argv[2] || 600, seed = +process.argv[3] || 100;
  const ids = Object.keys(DG.FACTIONS);
  const jobs = [];
  for (let i = 0; i < games; i++) {
    const f = ids[i % 3];
    jobs.push({ seed: seed + i, factions: [f, f], theme: DG.THEMES[(i / 3 | 0) % 4], difficulty: ['normal', 'normal'] });
  }
  runAll(jobs, os.cpus().length).then((res) => {
    const by = {};
    for (const r of res) for (const key of ['all', r.factions[0], r.theme]) {
      const b = (by[key] = by[key] || [0, 0]);
      b[0] += r.winner === 0 ? 1 : r.winner === 1 ? 0 : 0.5; b[1]++;
    }
    for (const [k, [w, n]] of Object.entries(by)) console.log(k.padEnd(12), 'south', (100 * w / n).toFixed(1) + '%', `(n=${n}, ±${(196 * 0.5 / Math.sqrt(n)).toFixed(1)})`);
  });
}
