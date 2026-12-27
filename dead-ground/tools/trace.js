#!/usr/bin/env node
// Prints a timeline of one match, for spotting odd behaviour.
//   node tools/trace.js compact cantons [seed]
const DG = require('./load');
const [a = 'compact', b = 'cantons', seed = '3'] = process.argv.slice(2);
const g = DG.runMatch({
  seed: +seed, factions: [a, b],
  onTick(game) {
    if (game.tick % 300) return;
    console.log(`t=${game.time.toFixed(0)} tickets ${game.teams.map((t) => t.tickets | 0)} req ${game.teams.map((t) => t.req | 0)} points ${game.points.map((p) => (p.owner < 0 ? '-' : p.owner)).join('')}`);
    for (const s of game.squads) {
      console.log(`  ${s.team} ${s.key.padEnd(12)} ${DG.aliveMen(s)}/${DG.fullSize(s)} @${s.x.toFixed(0)},${s.y.toFixed(0)} ${s.order.type}${s.broken ? ' BROKEN' : ''} mor ${s.morale | 0} sup ${s.supp | 0}${s.building >= 0 ? ' in-bldg' : ''} vis ${s.visible[1 - s.team] ? 1 : 0} k${s.kills}`);
    }
  },
});
console.log('winner', g.winner, g.reason, (g.time / 60).toFixed(1), JSON.stringify(g.teams.map((t) => t.stats)));
