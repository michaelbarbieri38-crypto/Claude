// Spotting, target choice, shooting, suppression, explosions and support strikes.
(function (DG) {
  'use strict';

  const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

  // Smoke blocks sight as a circle across the line.
  function smokeBlocks(game, x0, y0, x1, y1) {
    for (const z of game.zones) {
      if (z.type !== 'smoke') continue;
      const dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy || 1;
      let t = ((z.x - x0) * dx + (z.y - y0) * dy) / l2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      if ((z.x - x0 - dx * t) ** 2 + (z.y - y0 - dy * t) ** 2 < z.r * z.r * 0.8) {
        // Point blank still works.
        if (l2 > 6) return true;
      }
    }
    return false;
  }
  function canSee(game, x0, y0, x1, y1) {
    if (game.zones.length && smokeBlocks(game, x0, y0, x1, y1)) return 0;
    return DG.lineOfSight(game.map, x0, y0, x1, y1);
  }

  function sample(s) {
    const alive = s.men.filter((m) => m.alive);
    if (alive.length <= 3) return alive;
    return [alive[0], alive[alive.length >> 1], alive[alive.length - 1]];
  }

  // How much harder this squad is to spot right now.
  function concealment(game, s) {
    const stealth = s.def.stealth || 0;
    const still = s.stillT > 1.2 && game.time - s.lastFired > 3.5;
    let c = stealth ? (still ? stealth : stealth * 0.3) : 0;
    if (still) {
      let covered = 0, n = 0;
      for (const m of s.men) if (m.alive) {
        n++;
        const t = game.map.tiles[(m.y | 0) * game.map.w + (m.x | 0)];
        if (t === DG.T.TREE || t === DG.T.BUILDING || t === DG.T.TRENCH || t === DG.T.RUBBLE) covered++;
      }
      if (n && covered / n > 0.5) c = 1 - (1 - c) * 0.72;
    }
    if (game.time - s.lastFired < 2) c = 0;
    return c;
  }

  function updateVisibility(game) {
    const live = game.squads.filter((s) => s.men.some((m) => m.alive));
    const eyes = live.map((s) => ({ s, men: sample(s), sight: s.broken ? s.def.sight * 0.5 : s.def.sight }));
    for (const s of live) {
      const conceal = concealment(game, s);
      s.hidden = !!s.def.stealth && conceal >= s.def.stealth * 0.9;
      const enemy = 1 - s.team;
      let seen = false;
      const loud = game.time - s.lastFired < 2;
      const targets = sample(s);
      const hq = game.map.hq[enemy];
      if (dist(s.x, s.y, hq.x, hq.y) < 10) seen = true;
      for (const e of eyes) {
        if (seen) break;
        if (e.s.team !== enemy) continue;
        let range = e.sight * (1 - conceal) * (loud ? 1.3 : 1);
        range = Math.max(range, 2.5);
        if (dist(e.s.x, e.s.y, s.x, s.y) > range + 5) continue;
        for (const a of e.men) {
          for (const b of targets) {
            const d = dist(a.x, a.y, b.x, b.y);
            if (d <= range && (d < 2.5 || canSee(game, a.x, a.y, b.x, b.y) > 0)) { seen = true; break; }
          }
          if (seen) break;
        }
      }
      if (seen) s.seenUntil[enemy] = game.time + 1.6;
      s.visible[enemy] = s.seenUntil[enemy] > game.time;
      s.visible[s.team] = true;
    }
    for (const s of live) {
      s.threat = DG.threatFor(game, s);
    }
  }

  // Chance that one aimed shot connects.
  function hitChance(game, m, weapon, target, d) {
    const w = weapon.w, s = m.squad, t = target.squad;
    let p = w.acc;
    const near = w.range * 0.35;
    if (d > near) p *= 1 - 0.55 * (d - near) / (w.range - near);
    if (!t.def.vehicle) {
      let cover = DG.coverAt(game.map, target.x, target.y, m.x, m.y);
      // Point-blank fire goes over and round most obstacles.
      if (d < 2) cover *= 0.45;
      p *= 1 - cover;
      if (target.still === 0 && t.moving) p *= cover < 0.2 ? 1.2 : 1;
      if (target.supp > 55) p *= 0.72;
      if (d < 3) p *= 1.25;
    } else p = Math.min(0.97, p * 1.6);
    if (m.still === 0 && !s.def.vehicle) p *= w.range < 7 ? 0.75 : 0.45;
    else if (s.def.vehicle && s.stillT === 0) p *= 0.7;
    p *= 1 - Math.min(0.65, m.supp / 140);
    if (s.ambushUntil > game.time) p *= s.def.ambush;
    p *= 1 + 0.08 * s.vet;
    return Math.min(0.97, p);
  }

  function weaponCanHurt(weapon, targetSquad) {
    const w = weapon.w;
    if (targetSquad.def.vehicle) return w.ap > 0 && (!w.lob || w.indirect || w.ap >= 9);
    return !w.atOnly || targetSquad.building >= 0;
  }

  function chooseTarget(game, m, weapon, candidates) {
    const w = weapon.w, s = m.squad;
    let best = null, bestScore = 0;
    for (const c of candidates) {
      const e = c.squad;
      if (c.d > w.range + 4) continue;
      if (!weaponCanHurt(weapon, e)) continue;
      // Spread fire across a few soldiers instead of everyone checking all.
      for (const t of e.men) {
        if (!t.alive) continue;
        const d = dist(m.x, m.y, t.x, t.y);
        if (d > w.range || (w.minRange && d < w.minRange)) continue;
        let score;
        if (w.indirect) {
          // Prefer big, stationary, clustered targets and avoid hitting friends.
          score = (e.stillT > 2 ? 2 : 1) * DG.aliveMen(e) * (e.building >= 0 ? 1.4 : 1) * (e.def.vehicle ? 1.5 : 1);
          let friendly = false;
          for (const f of game.squads) if (f.team === s.team && dist(f.x, f.y, t.x, t.y) < w.blast + 2.2) { friendly = true; break; }
          if (friendly) continue;
          score *= 0.6 + game.rng() * 0.8;
        } else {
          let cover = e.def.vehicle ? 0 : DG.coverAt(game.map, t.x, t.y, m.x, m.y);
          if (w.flame) cover = 0;
          score = (1.15 - cover) / (3 + d) * (0.6 + game.rng() * 0.8);
          if (e.def.vehicle) score *= w.atOnly ? 4 : w.ap >= 9 ? 1.6 : 0.3;
          else if (w.atOnly) score *= 0.3;
          if (e.broken) score *= 0.4;
        }
        if (score <= bestScore) continue;
        if (!w.indirect && canSee(game, m.x, m.y, t.x, t.y) <= 0) continue;
        bestScore = score; best = t;
      }
    }
    return best;
  }

  function addSupp(game, x, y, amount, victimTeam, radius, fromX, fromY) {
    for (const e of game.squads) {
      if (e.team !== victimTeam || e.def.vehicle || dist(e.x, e.y, x, y) > 7) continue;
      for (const m of e.men) {
        if (!m.alive) continue;
        const d = dist(m.x, m.y, x, y);
        if (d > radius) continue;
        const cover = DG.coverAt(game.map, m.x, m.y, fromX, fromY);
        const resist = e.def.morale * (e.officer ? 1.4 : 1) * (1 + 0.1 * e.vet) * (game.time < e.rushUntil ? 1.6 : 1);
        m.supp = Math.min(100, m.supp + amount * (1 - cover * 0.55) * (1 - d / radius * 0.5) / resist);
      }
    }
  }

  // Fire arriving from two widely separated bearings unsettles a squad.
  function noteIncoming(game, squad, fromX, fromY) {
    if (squad.def.vehicle) return;
    const a = Math.atan2(fromY - squad.y, fromX - squad.x);
    const list = squad.hitDirs;
    for (let i = list.length - 1; i >= 0; i--) if (game.time - list[i].t > 3) list.splice(i, 1);
    if (list.some((h) => Math.abs(DG.angleDiff(h.a, a)) > 1.6)) squad.crossfireUntil = game.time + 2;
    if (list.length < 6) list.push({ a, t: game.time });
  }

  // A fallen gunner's crew-served weapon goes to whoever is carrying least.
  function passWeapon(game, fallen) {
    const s = fallen.squad;
    const i = fallen.weapons.findIndex((wp) => wp.w.crew);
    if (i < 0 || s.def.vehicle) return;
    const heir = s.men.find((o) => o.alive && !o.weapons.some((wp) => wp.w.crew));
    if (!heir) return;
    const gun = fallen.weapons[i];
    fallen.weapons[i] = heir.weapons[0];
    heir.weapons[0] = gun;
    gun.cd = 3; gun.target = null; gun.laid = undefined;
  }

  function removeSoldier(game, m, attacker, surrendered) {
    if (!m.alive) return;
    const s = m.squad, team = game.teams[s.team];
    m.alive = false; m.target = null; m.path = null;
    const f = DG.FACTIONS[team.faction];
    passWeapon(game, m);
    if (s.def.vehicle) {
      m.dead = true;
      const x = m.x | 0, y = m.y | 0;
      explode(game, m.x, m.y, { dmg: 60, blast: 2, ap: 0, supp: 40, key: 'wreck' }, -1, null);
      if (DG.moveCost(game.map, x, y, false) > 0) DG.setTile(game, x, y, DG.T.WRECK);
      team.tickets -= DG.RULES.ticketPerDeath * s.def.pop;
      team.stats.lost++;
    } else if (!surrendered && game.rng.chance(f.reviveChance)) {
      m.down = 25; m.rescue = 0;
    } else {
      m.dead = true;
      team.stats.lost++;
      team.tickets -= DG.RULES.ticketPerDeath;
    }
    s.morale -= (surrendered ? 0 : 58 / Math.max(4, DG.fullSize(s))) / s.def.morale;
    team.stats.lostByUnit[s.key] = (team.stats.lostByUnit[s.key] || 0) + 1;
    s.spotsDirty = s.spotsDirty || s.def.medic;
    if (attacker && attacker.team !== s.team) {
      const at = game.teams[attacker.team];
      at.stats.killed++;
      at.stats.killsByUnit[attacker.key] = (at.stats.killsByUnit[attacker.key] || 0) + 1;
      attacker.kills++;
      const need = [6, 14, 26];
      if (attacker.vet < 3 && attacker.kills >= need[attacker.vet]) attacker.vet++;
    }
    DG.emit(game, { type: 'death', x: m.x, y: m.y, team: s.team, vehicle: !!s.def.vehicle });
  }

  function damage(game, m, amount, attacker) {
    if (!m.alive || amount <= 0) return;
    const before = m.hp;
    m.hp -= amount;
    if (attacker) {
      const st = game.teams[attacker.team].stats.dmgByUnit;
      st[attacker.key] = (st[attacker.key] || 0) + Math.min(before, amount);
    }
    if (m.hp <= 0) removeSoldier(game, m, attacker, false);
  }

  function damageBuilding(game, b, amount) {
    if (b.ruined) return;
    b.hp -= amount;
    if (b.hp > 0) return;
    b.ruined = true;
    for (const s of game.squads) {
      if (s.building !== b.id) continue;
      DG.leaveBuilding(game, s);
      s.spotsDirty = true;
      for (const m of s.men) if (m.alive) { m.supp = 90; damage(game, m, game.rng.range(20, 80), null); }
    }
    for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) {
      game.map.buildingAt[y * game.map.w + x] = -1;
      DG.setTile(game, x, y, DG.T.RUBBLE);
    }
    DG.emit(game, { type: 'collapse', x: b.x + b.w / 2, y: b.y + b.h / 2 });
  }

  const STRUCT_MULT = { fieldgun: 2.2, tankgun: 1.6, atgm: 1.4, rpg: 1.2, atlauncher: 1.3, mortar: 0.9, grenade: 0.35, ugl: 0.35, bomb: 2.4, rocket: 1.2, molotov: 0.6, mine: 0.5, wreck: 0 };

  function explode(game, x, y, w, team, attacker) {
    const R = w.blast || 1.5;
    const map = game.map;
    DG.emit(game, { type: 'boom', x, y, r: R, key: w.key });
    for (const s of game.squads) {
      if (dist(s.x, s.y, x, y) > 8 + R) continue;
      for (const m of s.men) {
        if (!m.alive) continue;
        const d = dist(m.x, m.y, x, y);
        if (s.def.vehicle) {
          if (d < R * 0.75 + s.def.vehicle.radius * 0.5 && w.ap > 0) {
            damage(game, m, w.ap * (w.ap >= 90 ? 1 : 1 - s.def.vehicle.armor * 0.55), attacker);
          }
          continue;
        }
        if (d > R) continue;
        let cover = DG.coverAt(map, m.x, m.y, x, y);
        const inside = s.building >= 0 && map.buildingAt[(y | 0) * map.w + (x | 0)] === s.building;
        if (inside) cover = map.buildings[s.building].kind === 'bunker' ? 0.75 : 0.35;
        let dmg = w.dmg * (1 - 0.6 * d / R) * (1 - cover * 0.8) * game.rng.range(0.6, 1.3);
        // Friendly soldiers flinch and duck: reduced, but not zero.
        if (s.team === team) dmg *= 0.5;
        damage(game, m, dmg, s.team === team ? null : attacker);
      }
    }
    for (let t = 0; t < 2; t++) addSupp(game, x, y, w.supp || 30, t, R + 1.4, x, y - 0.01);

    const mult = STRUCT_MULT[w.key] === undefined ? 1 : STRUCT_MULT[w.key];
    if (mult > 0) {
      for (const b of map.buildings) {
        if (b.ruined) continue;
        const nx = Math.max(b.x, Math.min(x, b.x + b.w)), ny = Math.max(b.y, Math.min(y, b.y + b.h));
        if (dist(nx, ny, x, y) < R * 0.6) damageBuilding(game, b, w.dmg * mult * (b.kind === 'bunker' ? 0.7 : 1));
      }
      for (const st of game.structures) {
        if ((st.type === 'fob' || st.type === 'tunnel') && st.team !== team && dist(st.x, st.y, x, y) < R + 0.5) st.hp -= w.dmg * mult;
      }
    }

    // Heavy shells chew up the ground.
    if (w.crater || w.key === 'bomb' || w.key === 'rocket' || w.key === 'tankgun') {
      const T = DG.T;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const tx = Math.floor(x + dx), ty = Math.floor(y + dy);
        if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) continue;
        const k = ty * map.w + tx, t = map.tiles[k];
        const centre = !dx && !dy;
        if ((t === T.GROUND || t === T.FIELD) && game.rng.chance(centre ? 0.8 : 0.12)) DG.setTile(game, tx, ty, T.CRATER);
        else if ((t === T.WALL || t === T.SANDBAG) && game.rng.chance(centre ? 0.9 : 0.3)) DG.setTile(game, tx, ty, T.RUBBLE);
        else if (t === T.TREE && game.rng.chance(centre ? 0.8 : 0.25)) DG.setTile(game, tx, ty, T.GROUND);
      }
    }
  }

  function fire(game, m, weapon, target) {
    const w = weapon.w, s = m.squad, t = target.squad;
    const d = dist(m.x, m.y, target.x, target.y);
    m.facing = Math.atan2(target.y - m.y, target.x - m.x);
    if (game.time - s.lastFired > 5 && s.def.ambush && s.hidden) s.ambushUntil = game.time + 3;
    s.lastFired = game.time;
    s.hidden = false;
    m.flash = game.time;
    if (weapon.left !== Infinity) weapon.left--;
    const size = Math.max(1, DG.fullSize(s));
    s.ammo = Math.max(0, s.ammo - 1 / (w.rof * size * 150));
    noteIncoming(game, t, m.x, m.y);

    if (w.flame) {
      const a = m.facing;
      for (const e of game.squads) {
        if (e.team === s.team || dist(e.x, e.y, m.x, m.y) > w.range + 5) continue;
        for (const v of e.men) {
          if (!v.alive) continue;
          const dv = dist(m.x, m.y, v.x, v.y);
          if (dv > w.range || Math.abs(DG.angleDiff(Math.atan2(v.y - m.y, v.x - m.x), a)) > 0.3) continue;
          if (e.def.vehicle) damage(game, v, w.ap, s);
          else { damage(game, v, w.dmg * (e.building >= 0 ? 0.8 : 1), s); v.supp = Math.min(100, v.supp + w.supp / e.def.morale); }
        }
      }
      if (t.building >= 0) damageBuilding(game, game.map.buildings[t.building], 6);
      DG.emit(game, { type: 'flame', x: m.x, y: m.y, a, r: Math.min(w.range, d + 0.8) });
      return;
    }

    if (w.blast || w.lob || w.atOnly) {
      let tx = target.x, ty = target.y;
      const p = w.indirect ? w.acc : hitChance(game, m, weapon, target, d);
      const direct = game.rng() < p;
      if (!direct) {
        const sc = w.indirect ? 1 + d * 0.11 : 0.7 + d * 0.13;
        tx += game.rng.range(-sc, sc); ty += game.rng.range(-sc, sc);
      }
      tx = Math.max(0.1, Math.min(game.map.w - 0.1, tx));
      ty = Math.max(0.1, Math.min(game.map.h - 0.1, ty));
      const dur = Math.max(0.15, d / (w.speed || 14));
      game.projectiles.push({ x0: m.x, y0: m.y, x1: tx, y1: ty, t: 0, dur, w, key: weapon.key, team: s.team, by: s, homing: direct && !w.indirect && t.def.vehicle ? target : null });
      DG.emit(game, { type: 'launch', x: m.x, y: m.y, x1: tx, y1: ty, dur, key: weapon.key, snd: w.snd });
      return;
    }

    const p = hitChance(game, m, weapon, target, d);
    const hit = game.rng() < p;
    if (hit) {
      if (t.def.vehicle) damage(game, target, w.ap * (1 - t.def.vehicle.armor * 0.55), s);
      else damage(game, target, w.dmg * game.rng.range(0.7, 1.45), s);
    }
    addSupp(game, target.x, target.y, w.supp, t.team, 1.8, m.x, m.y);
    DG.emit(game, { type: 'shot', x: m.x, y: m.y, x1: target.x + (hit ? 0 : game.rng.range(-0.7, 0.7)), y1: target.y + (hit ? 0 : game.rng.range(-0.7, 0.7)), snd: w.snd, hit });
  }

  function squadCombat(game, s, dt, candidates) {
    const def = s.def;
    const rushing = game.time < s.rushUntil;
    for (const m of s.men) {
      if (!m.alive) continue;
      for (const wp of m.weapons) if (wp.cd > 0) wp.cd -= dt * (m.supp > 70 ? 0.4 : m.supp > 40 ? 0.75 : 1) * (s.ammo <= 0 ? 0.35 : 1);
      if (s.broken || rushing || s.order.type === 'retreat') continue;
      if (!candidates.length) continue;

      for (let i = 0; i < m.weapons.length; i++) {
        const wp = m.weapons[i], w = wp.w;
        if (wp.cd > 0 || wp.left <= 0) continue;
        if (w.setup && !def.vehicle && m.still < w.setup) continue;
        let target = wp.target;
        if (target && (!target.alive || !target.squad.visible[s.team] || game.time > wp.retarget)) target = null;
        if (target) {
          const d = dist(m.x, m.y, target.x, target.y);
          if (d > w.range || (w.minRange && d < w.minRange) || (!w.indirect && canSee(game, m.x, m.y, target.x, target.y) <= 0)) target = null;
        }
        if (!target) {
          target = chooseTarget(game, m, wp, candidates);
          wp.retarget = game.time + 2 + game.rng() * 2;
          wp.target = target;
          if (!target) { wp.cd = 0.4 + game.rng() * 0.3; continue; }
          // Time to bring the weapon onto a new target.
          wp.cd = 0.15 + game.rng() * 0.35;
          continue;
        }
        // Heavy weapons on mounts can only cover an arc; turning re-lays the gun.
        if (w.arc) {
          const a = Math.atan2(target.y - m.y, target.x - m.x);
          if (wp.laid === undefined) wp.laid = a;
          if (Math.abs(DG.angleDiff(a, wp.laid)) > w.arc) { wp.laid = a; wp.cd = 1.6; continue; }
        }
        // Do not waste grenades on a lone straggler.
        if (wp.left !== Infinity && DG.aliveMen(target.squad) < 2 && target.squad.building < 0 && !target.squad.def.vehicle) { wp.cd = 1; continue; }
        fire(game, m, wp, target);
        wp.cd = (1 / w.rof) * game.rng.range(0.8, 1.25);
        break;
      }
    }
  }

  function updateCombat(game, dt) {
    for (const s of game.squads) {
      if (!s.men.some((m) => m.alive)) continue;
      let maxR = 0, primary = 0;
      for (const m of s.men) if (m.alive) {
        for (const wp of m.weapons) if (wp.w.range > maxR && !wp.w.atOnly) maxR = wp.w.range;
        for (const wp of m.weapons) if (wp.w.range > maxR && wp.w.atOnly) maxR = wp.w.range;
        primary = Math.max(primary, m.weapons[0].w.range);
      }
      const candidates = [];
      for (const e of game.squads) {
        if (e.team === s.team || !e.visible[s.team]) continue;
        const d = dist(s.x, s.y, e.x, e.y);
        if (d <= maxR + 4) candidates.push({ squad: e, d });
      }
      // Has this squad got a fight on its hands? Drives attack-move halting.
      if (game.tick % 5 === s.phase % 5 && candidates.length) {
        const assault = s.def.role === 'assault';
        const engage = assault ? Math.max(3.5, primary * 0.7) : primary * 0.85;
        for (const c of candidates) {
          if (c.d > engage || c.squad.broken) continue;
          if (c.squad.def.vehicle && !s.men.some((m) => m.alive && m.weapons.some((wp) => weaponCanHurt(wp, c.squad)))) continue;
          const lead = s.men.find((m) => m.alive);
          const tgt = c.squad.men.find((m) => m.alive);
          if (lead && tgt && (s.def.role === 'arty' || canSee(game, lead.x, lead.y, tgt.x, tgt.y) > 0)) { s.contactT = game.time; break; }
        }
      }
      squadCombat(game, s, dt, candidates);
    }

    hqDefence(game, dt);
    updateProjectiles(game, dt);
    updateStrikes(game, dt);
    for (const z of game.zones) {
      z.t -= dt;
      if (z.type === 'fire' && game.tick % 5 === 0) {
        for (const s of game.squads) for (const m of s.men) {
          if (m.alive && !s.def.vehicle && dist(m.x, m.y, z.x, z.y) < z.r) { damage(game, m, 5, null); m.supp = Math.min(100, m.supp + 12); }
        }
      }
    }
    game.zones = game.zones.filter((z) => z.t > 0);
  }

  // The headquarters defends itself so nobody camps the deployment area.
  function hqDefence(game, dt) {
    if (!game.hqCd) game.hqCd = [0, 0];
    for (let team = 0; team < 2; team++) {
      game.hqCd[team] -= dt;
      if (game.hqCd[team] > 0) continue;
      game.hqCd[team] = 0.25;
      const hq = game.map.hq[team];
      for (const e of game.squads) {
        if (e.team === team || dist(e.x, e.y, hq.x, hq.y) > 11) continue;
        const men = e.men.filter((m) => m.alive);
        if (!men.length) continue;
        const m = game.rng.pick(men);
        const hit = game.rng.chance(0.5);
        if (hit) damage(game, m, e.def.vehicle ? 30 : 45, null);
        m.supp = Math.min(100, m.supp + 14);
        DG.emit(game, { type: 'shot', x: hq.x, y: hq.y, x1: m.x, y1: m.y, snd: 'hmg', hit });
        break;
      }
    }
  }

  function updateProjectiles(game, dt) {
    const done = [];
    for (const p of game.projectiles) {
      p.t += dt;
      if (p.homing && p.homing.alive) { p.x1 = p.homing.x; p.y1 = p.homing.y; }
      if (p.t >= p.dur) done.push(p);
    }
    if (!done.length) return;
    game.projectiles = game.projectiles.filter((p) => p.t < p.dur);
    for (const p of done) {
      explode(game, p.x1, p.y1, { dmg: p.w.dmg, blast: p.w.blast || 1.1, ap: p.w.ap, supp: p.w.supp, key: p.key, crater: p.w.crater }, p.team, p.by);
      if (p.w.fire) game.zones.push({ type: 'fire', x: p.x1, y: p.y1, r: 1.4, t: p.w.fire, born: game.time });
    }
  }

  function updateStrikes(game, dt) {
    for (const st of game.strikes) {
      st.t -= dt;
      if (st.t > 0) continue;
      if (st.id === 'uprising') {
        const sq = DG.spawnSquad(game, st.team, 'f_militia', st.x, st.y);
        sq.free = true; sq.fearless = false; st.done = true;
        DG.emit(game, { type: 'deployed', squad: sq.id, team: st.team });
      } else if (st.id === 'airstrike') {
        const k = st.shots - 2.5;
        const x = st.x + Math.cos(st.angle) * k * 1.8 + game.rng.range(-0.5, 0.5);
        const y = st.y + Math.sin(st.angle) * k * 1.8 + game.rng.range(-0.5, 0.5);
        explode(game, x, y, { dmg: 135, blast: 2.3, ap: 140, supp: 70, key: 'bomb' }, st.team, null);
        st.shots++; st.t = 0.12; if (st.shots >= 6) st.done = true;
      } else {
        const a = game.rng.range(0, Math.PI * 2), r = Math.sqrt(game.rng()) * 5;
        explode(game, st.x + Math.cos(a) * r, st.y + Math.sin(a) * r, { dmg: 85, blast: 1.9, ap: 60, supp: 55, key: 'rocket' }, st.team, null);
        st.shots++; st.t = 0.22; if (st.shots >= 18) st.done = true;
      }
    }
    game.strikes = game.strikes.filter((s) => !s.done);
  }

  Object.assign(DG, { updateVisibility, updateCombat, explode, damage, removeSoldier, damageBuilding, canSee, hitChance });
})(typeof globalThis.DG === 'object' ? globalThis.DG : (globalThis.DG = {}));
