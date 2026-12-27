#!/usr/bin/env node
// Equal-cost firefights between unit types on real map terrain.
//   node tools/duel.js                      line infantry round-robin
//   node tools/duel.js c_rifles f_militia   one pairing
const DG = require('./load');

// value(a) > 0 means side A tends to keep more of its force.
function duel(a, b, { budget = 1040, trials = 60, tune } = {}) {
  let wins = 0, keptA = 0, keptB = 0;
  for (let i = 0; i < trials; i++) {
    const g = DG.createGame({ seed: 900 + i, factions: [DG.UNITS[a].faction, DG.UNITS[b].faction], empty: true });
    g.points.forEach((p) => { p.x = -100; });
    const swap = i % 2;
    const sides = swap ? [b, a] : [a, b];
    const cy = g.map.h / 2;
    for (const team of [0, 1]) {
      const def = DG.UNITS[sides[team]];
      const count = Math.max(1, Math.round(budget / def.cost));
      for (let k = 0; k < count; k++) DG.spawnSquad(g, team, sides[team], g.map.w / 2 + (k - (count - 1) / 2) * 4.5, cy + (team ? -13 : 13));
    }
    const strength = (team) => {
      let have = 0;
      for (const s of g.squads) if (s.team === team && !s.broken) {
        have += s.def.vehicle ? (s.men[0].alive ? s.men[0].hp / s.def.hp : 0) : DG.aliveMen(s) / s.def.men.length * 1;
      }
      const def = DG.UNITS[sides[team]];
      return have / Math.max(1, Math.round(budget / def.cost));
    };
    for (let t = 0; t < 1200; t++) {
      if (t % 30 === 0) for (const s of g.squads) {
        if (s.broken || s.moving) continue;
        const foe = g.squads.filter((e) => e.team !== s.team && DG.aliveMen(e) && !e.broken)
          .sort((p, q) => Math.hypot(p.x - s.x, p.y - s.y) - Math.hypot(q.x - s.x, q.y - s.y))[0];
        // Close with the enemy: whoever cannot yet shoot walks forward.
        if (foe && !(s.threat && g.time - s.contactT < 3)) DG.order(g, s.team, { type: 'attack', squad: s.id, x: foe.x, y: foe.y });
      }
      DG.step(g);
      if (strength(0) < 0.2 || strength(1) < 0.2) break;
    }
    const sa = strength(swap ? 1 : 0), sb = strength(swap ? 0 : 1);
    keptA += sa; keptB += sb;
    wins += sa > sb ? 1 : sa < sb ? 0 : 0.5;
  }
  return { win: Math.round(100 * wins / trials), keptA: +(keptA / trials).toFixed(2), keptB: +(keptB / trials).toFixed(2) };
}

// Is a support team worth its price? Two line squads plus one support team,
// against the same money spent on line squads, attacking and defending.
function mixed(unit, { trials = 80, tune } = {}) {
  const line = { compact: 'c_rifles', cantons: 'f_militia', directorate: 'd_line' }[DG.UNITS[unit].faction];
  const out = [];
  for (const attackerIsMix of [true, false]) {
    let win = 0;
    for (let i = 0; i < trials / 2; i++) {
      const fac = DG.UNITS[unit].faction;
      const g = DG.createGame({ seed: 300 + i, factions: [fac, fac], empty: true });
      g.points.forEach((p) => { p.x = -100; });
      const mixSeat = i % 2, budget = DG.UNITS[unit].cost + 2 * DG.UNITS[line].cost;
      const cy = g.map.h / 2, cx = g.map.w / 2;
      const attackSeat = attackerIsMix ? mixSeat : 1 - mixSeat;
      const value = [0, 0];
      for (const team of [0, 1]) {
        const roster = team === mixSeat ? [line, line, unit] : Array(Math.round(budget / DG.UNITS[line].cost)).fill(line);
        value[team] = roster.reduce((n, k) => n + DG.UNITS[k].cost, 0);
        const back = team === attackSeat ? 16 : 5;
        roster.forEach((k, n) => DG.spawnSquad(g, team, k, cx + (n - (roster.length - 1) / 2) * 4, cy + (team ? -back : back)));
      }
      const strength = (team) => g.squads.reduce((n, s) => n + (s.team !== team || s.broken ? 0 : s.def.vehicle ? (s.men[0].alive ? s.def.cost * s.men[0].hp / s.def.hp : 0) : s.def.cost * DG.aliveMen(s) / s.def.men.length), 0) / value[team];
      for (let t = 0; t < 1200; t++) {
        if (t % 30 === 0) for (const s of g.squads) {
          if (s.broken || s.moving || s.team !== attackSeat) continue;
          const foe = g.squads.find((e) => e.team !== s.team && !e.broken && DG.aliveMen(e));
          const gun = s.men.find((m) => m.alive);
          if (foe && gun && !(s.threat && g.time - s.contactT < 3)) {
            const stand = gun.weapons[0].w.indirect ? 18 : 0;
            if (Math.hypot(foe.x - s.x, foe.y - s.y) > stand) DG.order(g, s.team, { type: 'attack', squad: s.id, x: foe.x, y: foe.y });
          }
        }
        DG.step(g);
        if (strength(0) < 0.2 || strength(1) < 0.2) break;
      }
      const a = strength(mixSeat), b = strength(1 - mixSeat);
      win += a > b ? 1 : a < b ? 0 : 0.5;
    }
    out.push(Math.round(100 * win / (trials / 2)));
  }
  return { attacking: out[0], defending: out[1], mean: Math.round((out[0] + out[1]) / 2) };
}

module.exports = { duel, mixed };

if (require.main === module) {
  const [a, b] = process.argv.slice(2);
  if (a === 'mixed') {
    const list = b ? b.split(',') : Object.keys(DG.UNITS).filter((k) => !['c_rifles', 'f_militia', 'd_line'].includes(k));
    for (const u of list) console.log(u.padEnd(12), JSON.stringify(mixed(u)));
  } else if (a && b) console.log(a, 'v', b, duel(a, b));
  else {
    const line = ['c_rifles', 'f_militia', 'f_ambushers', 'd_line', 'd_shock', 'd_flamer'];
    console.log('win % of row against column, equal cost');
    console.log(''.padEnd(12) + line.map((u) => u.slice(0, 10).padStart(11)).join(''));
    for (const r of line) console.log(r.padEnd(12) + line.map((c) => String(r === c ? '-' : duel(r, c, { trials: 40 }).win).padStart(11)).join(''));
    const support = ['c_gpmg', 'c_marksman', 'c_engineers', 'c_medics', 'c_mortar', 'c_warden', 'f_dshk', 'f_hunters', 'f_sappers', 'f_technical', 'd_mg', 'd_pioneers', 'd_officer', 'd_howitzer', 'd_mauler'];
    console.log('\nsupport units against each faction\'s line infantry (win %)');
    for (const u of support) {
      const foes = ['c_rifles', 'f_militia', 'd_line'].filter((f) => DG.UNITS[f].faction !== DG.UNITS[u].faction);
      console.log(u.padEnd(12), foes.map((f) => `${f} ${duel(u, f, { trials: 30 }).win}`).join('  '));
    }
  }
}
