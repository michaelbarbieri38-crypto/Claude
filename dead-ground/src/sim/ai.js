// The computer commander. It only issues the same orders a player can, and only
// reacts to enemy squads its own side has spotted.
(function (DG) {
  'use strict';

  const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

  // Army each commander tries to field: unit -> target number of squads.
  const DOCTRINE = {
    compact: {
      core: { c_rifles: 3, c_gpmg: 1, c_engineers: 1, c_marksman: 1, c_medics: 1, c_mortar: 1, c_warden: 1, c_javelin: 0 },
      extra: ['c_rifles', 'c_gpmg', 'c_marksman', 'c_rifles', 'c_warden'],
      at: ['c_javelin', 'c_warden'],
    },
    cantons: {
      core: { f_militia: 3, f_ambushers: 2, f_dshk: 1, f_hunters: 1, f_sappers: 1, f_technical: 1, f_rpg: 0 },
      extra: ['f_militia', 'f_ambushers', 'f_militia', 'f_dshk', 'f_hunters', 'f_technical'],
      at: ['f_rpg'],
    },
    directorate: {
      core: { d_line: 2, d_shock: 2, d_mg: 1, d_pioneers: 1, d_officer: 1, d_flamer: 1, d_howitzer: 0, d_mauler: 1, d_gunners: 0 },
      extra: ['d_line', 'd_shock', 'd_mg', 'd_howitzer', 'd_flamer'],
      at: ['d_gunners'],
    },
  };

  function createAI(game, team, opts) {
    const rng = DG.makeRng(game.seed * 101 + team * 17 + 3);
    const f = game.teams[team].faction;
    const personality = (opts && opts.personality) || rng.pick(['balanced', 'aggressive', 'methodical']);
    return {
      team, rng, personality, t: rng.range(0, 1), want: null,
      doctrine: DOCTRINE[f], tasks: new Map(), lastMain: -1, mainSince: -99,
    };
  }

  function visibleEnemies(game, team) {
    return game.squads.filter((s) => s.team !== team && s.visible[team] && DG.aliveMen(s));
  }

  function countOwn(game, team, key) {
    let n = 0;
    for (const s of game.squads) if (s.team === team && s.key === key) n++;
    for (const q of game.teams[team].queue) if (q.key === key) n++;
    return n;
  }

  function chooseBuy(game, ai, enemies) {
    const T = game.teams[ai.team], d = ai.doctrine;
    const armour = enemies.filter((e) => e.def.vehicle);
    if (armour.length) ai.armourSeen = game.time;
    const atHave = d.at.reduce((n, k) => n + countOwn(game, ai.team, k), 0);
    const heavy = armour.some((e) => e.def.hp > 600);
    const atNeed = ai.armourSeen !== undefined && game.time - ai.armourSeen < 120 ? Math.min(heavy ? 3 : 2, armour.length + (heavy ? 2 : 0)) : 0;
    if (atHave < atNeed) return d.at[atHave % d.at.length];

    // Fill the biggest gap in the core army, otherwise add from the extras.
    let best = null, bestGap = 0;
    for (const key in d.core) {
      const want = d.core[key];
      if (!want) continue;
      const have = countOwn(game, ai.team, key);
      let gap = (want - have) / want;
      if (DG.UNITS[key].role === 'line' && have < 2) gap += 1;
      if (DG.UNITS[key].vehicle && game.time < 120) gap = 0;
      if (DG.UNITS[key].role === 'arty' && game.time < 90) gap = 0;
      gap += ai.rng() * 0.25;
      if (gap > bestGap) { bestGap = gap; best = key; }
    }
    if (best && bestGap > 0.3) return best;
    return ai.rng.pick(d.extra);
  }

  function economy(game, ai, enemies) {
    const T = game.teams[ai.team];
    if (!ai.want || !DG.UNITS[ai.want]) ai.want = chooseBuy(game, ai, enemies);
    // Do not sit on a dream unit while the line collapses.
    const squads = game.squads.filter((s) => s.team === ai.team).length + T.queue.length;
    const cheap = DG.FACTIONS[T.faction].units[0];
    if (squads < 3 && DG.UNITS[ai.want].cost > T.req) ai.want = cheap;
    const def = DG.UNITS[ai.want];
    if (DG.popUsed(game, ai.team) + def.pop > DG.popCap(game, ai.team)) {
      // Find something that still fits.
      const fits = DG.FACTIONS[T.faction].units.filter((k) => DG.popUsed(game, ai.team) + DG.UNITS[k].pop <= DG.popCap(game, ai.team));
      if (fits.length && T.req > 500) ai.want = ai.rng.pick(fits); else return;
    }
    if (DG.order(game, ai.team, { type: 'buy', unit: ai.want })) ai.want = null;
  }

  function useSupport(game, ai, enemies) {
    const T = game.teams[ai.team], f = DG.FACTIONS[T.faction];
    if (!T.difficulty.support || T.supportCd > 0 || T.req < f.support.cost + 60) return;
    if (f.support.id === 'uprising') {
      // Raise militia on a contested or enemy point.
      const targets = game.points.filter((p) => p.owner !== ai.team && !enemies.some((e) => dist(e.x, e.y, p.x, p.y) < 7));
      if (targets.length && ai.rng.chance(0.5)) {
        const p = ai.rng.pick(targets);
        DG.order(game, ai.team, { type: 'support', x: p.x + ai.rng.range(-2, 2), y: p.y + ai.rng.range(-2, 2) });
        return;
      }
    }
    let best = null, bestV = 0;
    const R = f.support.id === 'barrage' ? 5 : 4;
    for (const e of enemies) {
      let v = 0;
      for (const o of enemies) if (dist(o.x, o.y, e.x, e.y) < R) {
        v += (o.def.cost / Math.max(1, DG.fullSize(o))) * DG.aliveMen(o) * (o.stillT > 2 ? 1 : 0.4) * (o.def.vehicle ? 0.8 : 1);
      }
      if (game.squads.some((s) => s.team === ai.team && dist(s.x, s.y, e.x, e.y) < R + 3)) v = 0;
      if (v > bestV) { bestV = v; best = e; }
    }
    if (best && bestV > f.support.cost * 1.3) {
      const angle = Math.atan2(game.map.hq[ai.team].y - best.y, game.map.hq[ai.team].x - best.x) + Math.PI / 2;
      if (f.support.id !== 'uprising') DG.order(game, ai.team, { type: 'support', x: best.x, y: best.y, angle });
    }
  }

  // How much the commander wants troops on each objective.
  function rankPoints(game, ai, enemies) {
    const hq = game.map.hq[ai.team];
    return game.points.map((p) => {
      let threat = 0;
      for (const e of enemies) if (dist(e.x, e.y, p.x, p.y) < 10) threat += DG.aliveMen(e) * (e.def.vehicle ? 5 : 1);
      const d = dist(hq.x, hq.y, p.x, p.y);
      let score = 100 - d * 1.1;
      if (p.owner !== ai.team) score += 26; else score -= 14;
      if (p.contested || (p.owner === ai.team && threat)) score += 30;
      if (p.owner === ai.team && !threat) score -= 20;
      if (ai.personality === 'aggressive' && p.owner === 1 - ai.team) score += 12;
      if (ai.personality === 'methodical') score -= d * 0.3;
      if (p.id === ai.lastMain && game.time - ai.mainSince < 60) score += 22;
      return { p, score, threat };
    }).sort((a, b) => b.score - a.score);
  }

  function holdPosition(game, ai, p, back, spread) {
    const hq = game.map.hq[ai.team], foe = game.map.hq[1 - ai.team];
    const a = Math.atan2(foe.y - hq.y, foe.x - hq.x);
    return {
      x: p.x - Math.cos(a) * back + ai.rng.range(-spread, spread),
      y: p.y - Math.sin(a) * back + ai.rng.range(-spread, spread),
    };
  }

  function findBuilding(game, ai, x, y, r) {
    let best = -1, bd = r;
    for (const b of game.map.buildings) {
      if (b.ruined) continue;
      const h = DG.buildingHolder(game, b.id);
      if (h >= 0) continue;
      if (b.claim && b.claim.team === ai.team && game.time - b.claim.t < 12) continue;
      const d = dist(b.x + b.w / 2, b.y + b.h / 2, x, y);
      if (d < bd) { bd = d; best = b.id; }
    }
    return best;
  }

  function sendTo(game, ai, s, x, y, type, building) {
    const task = ai.tasks.get(s.id);
    if (task && dist(task.x, task.y, x, y) < 5 && task.type === type && game.time - task.t < 25) {
      if (s.moving || dist(s.x, s.y, task.x, task.y) < 7) return false;
    }
    const cmd = { type, squad: s.id, x, y };
    if (building >= 0) {
      cmd.building = building;
      const b = game.map.buildings[building];
      cmd.x = b.x + b.w / 2; cmd.y = b.y + b.h / 2;
      b.claim = { team: ai.team, t: game.time };
    }
    if (DG.order(game, ai.team, cmd)) { ai.tasks.set(s.id, { x, y, type, t: game.time }); return true; }
    return false;
  }

  function engineerTask(game, ai, s, ranked) {
    const T = game.teams[ai.team];
    if (s.job) return true;
    const builds = s.def.builds;
    const fobType = builds.includes('fob') ? 'fob' : 'tunnel';
    const mine = game.structures.filter((st) => st.team === ai.team && (st.type === 'fob' || st.type === 'tunnel'));
    const owned = ranked.filter((r) => r.p.owner === ai.team);
    if (game.time > 60 && mine.length < 1 && T.req > DG.STRUCTURES[fobType].cost + 120) {
      const r = owned.sort((a, b) => dist(b.p.x, b.p.y, game.map.hq[ai.team].x, game.map.hq[ai.team].y) - dist(a.p.x, a.p.y, game.map.hq[ai.team].x, game.map.hq[ai.team].y))[0];
      if (r) {
        const pos = holdPosition(game, ai, r.p, 5, 2);
        if (DG.order(game, ai.team, { type: 'build', squad: s.id, what: fobType, x: pos.x, y: pos.y })) return true;
      }
    }
    if (owned.length && T.req > 420 && ai.rng.chance(0.25)) {
      const r = ai.rng.pick(owned);
      const options = builds.filter((b) => b !== 'fob' && b !== 'tunnel');
      const what = ai.rng.pick(options);
      const pos = holdPosition(game, ai, r.p, what === 'mine' ? -5 : -1.5, 3);
      if (DG.order(game, ai.team, { type: 'build', squad: s.id, what, x: pos.x, y: pos.y })) return true;
    }
    return false;
  }

  function command(game, ai, enemies) {
    // In order of recruitment, so that each squad keeps the same job.
    const squads = game.squads.filter((s) => s.team === ai.team && DG.aliveMen(s) && !s.broken).sort((a, b) => a.id - b.id);
    const ranked = rankPoints(game, ai, enemies);
    if (ranked[0].p.id !== ai.lastMain) { ai.lastMain = ranked[0].p.id; ai.mainSince = game.time; }
    const micro = game.teams[ai.team].difficulty.micro;
    const armour = enemies.filter((e) => e.def.vehicle);
    let lineIndex = 0;

    for (const s of squads) {
      const role = s.def.role;
      const n = DG.aliveMen(s), full = DG.fullSize(s);
      const busy = s.order.type === 'retreat' || s.reinforcing;

      // Pull back badly hurt squads and refill them.
      if (!s.def.vehicle) {
        if (s.reinforcing) {
          if (DG.nearestSite(game, ai.team, s.x, s.y).d <= DG.RULES.reinforceRadius) continue;
          s.reinforcing = false;
        }
        if (n <= full * 0.45 && full > 2 && micro) {
          if (s.order.type !== 'retreat') {
            const near = DG.nearestSite(game, ai.team, s.x, s.y);
            if (near.d <= DG.RULES.reinforceRadius - 1) DG.order(game, ai.team, { type: 'reinforce', squad: s.id });
            else DG.order(game, ai.team, { type: 'retreat', squad: s.id });
          }
          continue;
        }
      } else if (s.men[0].hp < s.def.hp * 0.3 && micro) {
        if (s.order.type !== 'retreat') DG.order(game, ai.team, { type: 'retreat', squad: s.id });
        continue;
      }
      if (busy && s.order.type === 'retreat') continue;

      if (micro && s.def.abilities) {
        if (s.def.abilities.includes('smoke') && s.supp > 50 && s.threat) DG.order(game, ai.team, { type: 'ability', ability: 'smoke', squad: s.id });
        if (s.def.abilities.includes('rush') && s.threat && !s.threat.def.vehicle) {
          const d = dist(s.x, s.y, s.threat.x, s.threat.y);
          if (d > 5 && d < 11) {
            DG.order(game, ai.team, { type: 'rush', squad: s.id, x: s.threat.x, y: s.threat.y, building: -1 });
            continue;
          }
        }
      }

      if (role === 'engineer' && engineerTask(game, ai, s, ranked)) continue;

      if (role === 'at' && armour.length) {
        const e = armour.reduce((a, b) => (dist(s.x, s.y, a.x, a.y) < dist(s.x, s.y, b.x, b.y) ? a : b));
        const range = s.men[0].weapons[0].w.range * 0.8;
        const d = dist(s.x, s.y, e.x, e.y);
        if (d > range) sendTo(game, ai, s, e.x + (s.x - e.x) * range / d, e.y + (s.y - e.y) * range / d, 'attack', -1);
        continue;
      }

      if (role === 'medic' || role === 'officer') {
        let host = null, hv = -1;
        for (const o of squads) {
          if (o === s || o.def.vehicle || o.def.role === 'medic' || o.def.role === 'officer' || o.def.role === 'arty') continue;
          const hurt = o.men.filter((m) => m.down > 0 || (m.alive && m.hp < m.maxHp)).length;
          const v = hurt * 4 + (o.threat ? 3 : 0) + DG.aliveMen(o) - dist(o.x, o.y, s.x, s.y) * 0.15;
          if (v > hv) { hv = v; host = o; }
        }
        if (host && dist(s.x, s.y, host.x, host.y) > 3) {
          const back = holdPosition(game, ai, host, 2.5, 1);
          sendTo(game, ai, s, back.x, back.y, 'move', -1);
        }
        continue;
      }

      // Everyone else goes to an objective: most to the main effort, the rest to the next two.
      let target;
      if (role === 'line' || role === 'assault') {
        const plan = [0, 0, 1, 0, 2, 0, 1];
        target = ranked[plan[lineIndex++ % plan.length]] || ranked[0];
      } else target = ranked[role === 'vehicle' ? 0 : s.phase % 2];
      // A squad already capturing should finish the job.
      const here = game.points.find((p) => dist(p.x, p.y, s.x, s.y) < 5 && p.owner !== ai.team);
      if (here && (role === 'line' || role === 'assault')) target = ranked.find((r) => r.p === here) || target;

      const p = target.p;
      if (role === 'arty') {
        // Guns stay where they are while they have something to shoot at.
        const gun = s.men[0].weapons[0].w;
        const busyGun = enemies.some((e) => { const d = dist(s.x, s.y, e.x, e.y); return d < gun.range && d > (gun.minRange || 0); });
        const pos = holdPosition(game, ai, p, gun.range * 0.6, 3);
        const firing = s.men.some((m) => m.flash && game.time - m.flash < 20);
        if (dist(s.x, s.y, pos.x, pos.y) > 9 && !firing && !busyGun) sendTo(game, ai, s, pos.x, pos.y, 'move', -1);
        continue;
      }
      const back = role === 'sniper' ? 7 : role === 'mg' || role === 'at' ? 4 : role === 'vehicle' ? 3.5 : 0;
      const pos = holdPosition(game, ai, p, back, back ? 3 : 2);
      const arrived = dist(s.x, s.y, pos.x, pos.y) < 6 + back;
      const task = ai.tasks.get(s.id);
      if (arrived && task && !s.moving && dist(task.x, task.y, pos.x, pos.y) < 7) {
        // Settled in: take a building, or dig.
        if (micro && !s.def.vehicle) {
          if (s.building < 0 && !s.threat && (role === 'mg' || role === 'sniper' || p.owner === ai.team)) {
            const b = findBuilding(game, ai, pos.x, pos.y, 5);
            if (b >= 0 && role !== 'assault') { sendTo(game, ai, s, pos.x, pos.y, 'attack', b); continue; }
            if (s.stillT > 6 && s.digT < 0 && !s.dug) { DG.order(game, ai.team, { type: 'dig', squad: s.id }); s.dug = true; }
          }
        }
        continue;
      }
      let building = -1;
      if (!s.def.vehicle && (role === 'mg' || role === 'sniper')) building = findBuilding(game, ai, pos.x, pos.y, 6);
      if (sendTo(game, ai, s, pos.x, pos.y, 'attack', building)) s.dug = false;
    }
  }

  function updateAI(game, ai) {
    if (game.over) return;
    ai.t -= DG.RULES.dt;
    if (ai.t > 0) return;
    ai.t = game.teams[ai.team].difficulty.think * ai.rng.range(0.85, 1.15);
    const enemies = visibleEnemies(game, ai.team);
    economy(game, ai, enemies);
    useSupport(game, ai, enemies);
    command(game, ai, enemies);
  }

  // Play a whole match between two computer commanders.
  function runMatch(opts) {
    const game = DG.createGame(opts);
    const ais = [createAI(game, 0, opts.ai && opts.ai[0]), createAI(game, 1, opts.ai && opts.ai[1])];
    while (!game.over) {
      // Alternate who thinks first so neither seat gets the drop.
      const first = game.tick & 1;
      updateAI(game, ais[first]);
      updateAI(game, ais[1 - first]);
      DG.step(game);
      if (opts.onTick) opts.onTick(game, ais);
    }
    return game;
  }

  Object.assign(DG, { createAI, updateAI, runMatch, DOCTRINE });
})(typeof globalThis.DG === 'object' ? globalThis.DG : (globalThis.DG = {}));
