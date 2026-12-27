// Match state, orders, movement, cover, morale, economy and victory.
// Combat (targeting, shooting, explosions, spotting) lives in combat.js.
(function (DG) {
  'use strict';

  const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

  function createGame(opts) {
    const seed = opts.seed || 1;
    const map = DG.createMap(seed, opts.theme);
    const factions = opts.factions || ['compact', 'cantons'];
    const difficulty = opts.difficulty || ['normal', 'normal'];
    const game = {
      seed, map, rng: DG.makeRng(seed * 31 + 5), time: 0, tick: 0, nextId: 1,
      squads: [], projectiles: [], zones: [], structures: [], mines: [], strikes: [],
      events: [], recordEvents: !!opts.recordEvents,
      over: false, winner: -1, reason: '',
      points: map.points,
      teams: [0, 1].map((i) => ({
        id: i, faction: factions[i], difficulty: DG.DIFFICULTY[difficulty[i]] || DG.DIFFICULTY.normal,
        req: DG.RULES.startRequisition, tickets: opts.tickets || DG.RULES.tickets,
        queue: [], supportCd: 30, spawnAt: null,
        stats: { killed: 0, lost: 0, recruited: 0, spent: 0, dmgByUnit: {}, killsByUnit: {}, lostByUnit: {}, bought: {} },
      })),
    };
    if (!opts.empty) {
      for (const team of game.teams) {
        const f = DG.FACTIONS[team.faction];
        f.start.forEach((key, i) => {
          const hq = map.hq[team.id];
          const off = (i - (f.start.length - 1) / 2) * 4;
          spawnSquad(game, team.id, key, hq.x + off, hq.y + (team.id === 0 ? -3 : 3));
        });
      }
    }
    return game;
  }

  function makeSoldier(game, squad, spec, x, y) {
    const def = squad.def;
    return {
      id: game.nextId++, squad, x, y, hp: def.hp, maxHp: def.hp,
      weapons: spec.split('+').map((k) => {
        const w = DG.WEAPONS[k];
        return { key: k, w, cd: game.rng.range(0.2, 1.5), left: w.limited || Infinity };
      }),
      spec, supp: 0, alive: true, down: 0, dead: false,
      tx: x, ty: y, facing: squad.team === 0 ? -Math.PI / 2 : Math.PI / 2,
      still: 0, stuck: 0, path: null, target: null, think: game.rng.range(0, 0.6), flash: 0,
    };
  }

  function spawnSquad(game, team, key, x, y) {
    const def = DG.UNITS[key];
    const open = DG.nearestOpen(game.map, x, y, !!def.vehicle);
    const sx = open.x + 0.5, sy = open.y + 0.5;
    const squad = {
      id: game.nextId++, team, key, def, men: [], x: sx, y: sy, ax: sx, ay: sy,
      order: { type: 'hold', x: sx, y: sy }, path: null, pathI: 0, moving: false, halted: false,
      building: -1, morale: 100, supp: 0, broken: false, ammo: 1,
      stillT: 0, lastFired: -99, hidden: false, revealUntil: -99, visible: [false, false], seenUntil: [0, 0],
      abilityCd: 0, rushUntil: 0, digT: -1, reinforcing: false, reinforceT: 0,
      threat: null, spotsDirty: true, spotAngle: 0, contactT: -99, hitDirs: [], crossfire: 0,
      vet: 0, kills: 0, born: game.time, phase: (game.rng() * 10) | 0,
    };
    const specs = def.vehicle ? [def.men[0]] : def.men;
    specs.forEach((spec, i) => {
      const a = i * 2.399, r = def.vehicle ? 0 : 0.35 + 0.22 * i ** 0.6;
      squad.men.push(makeSoldier(game, squad, spec, sx + Math.cos(a) * r, sy + Math.sin(a) * r));
    });
    if (def.vehicle && def.extra) {
      for (const k of def.extra) squad.men[0].weapons.push({ key: k, w: DG.WEAPONS[k], cd: 1, left: Infinity });
    }
    for (const m of squad.men) if (!passable(game, squad, m.x, m.y)) { m.x = sx; m.y = sy; }
    game.squads.push(squad);
    return squad;
  }

  const aliveMen = (s) => { let n = 0; for (const m of s.men) if (m.alive) n++; return n; };
  const fullSize = (s) => (s.def.vehicle ? 1 : s.def.men.length);
  const squadById = (game, id) => game.squads.find((s) => s.id === id);

  function passable(game, squad, x, y) {
    return DG.moveCost(game.map, Math.floor(x), Math.floor(y), !!squad.def.vehicle) > 0;
  }

  function popUsed(game, team) {
    let n = 0;
    for (const s of game.squads) if (s.team === team && !s.free) n += s.def.pop;
    for (const q of game.teams[team].queue) n += DG.UNITS[q.key].pop;
    return n;
  }
  function popCap(game, team) {
    let n = DG.RULES.popCap;
    for (const st of game.structures) if (st.team === team && st.done && (st.type === 'fob' || st.type === 'tunnel')) n += DG.RULES.fobPopBonus;
    return n;
  }

  // Places a team can deploy from and reinforce at.
  function supplySites(game, team) {
    const out = [{ x: game.map.hq[team].x, y: game.map.hq[team].y, id: 0, hq: true }];
    for (const st of game.structures) if (st.team === team && st.done && (st.type === 'fob' || st.type === 'tunnel')) out.push(st);
    return out;
  }
  function nearestSite(game, team, x, y) {
    let best = null, bd = 1e9;
    for (const s of supplySites(game, team)) {
      const d = dist(x, y, s.x, s.y);
      if (d < bd) { bd = d; best = s; }
    }
    return { site: best, d: bd };
  }

  // ---------------------------------------------------------------- orders
  function setPath(game, squad, x, y) {
    const path = DG.findPath(game.map, squad.ax, squad.ay, x, y, !!squad.def.vehicle);
    squad.path = path; squad.pathI = 0; squad.moving = !!path; squad.halted = false;
    if (path) {
      const end = path[path.length - 1];
      // Keep the exact requested point when it is inside the final tile.
      if (Math.floor(x) === Math.floor(end.x) && Math.floor(y) === Math.floor(end.y)) { end.x = x; end.y = y; }
    }
  }

  function leaveBuilding(game, squad) {
    if (squad.building < 0) return;
    const b = game.map.buildings[squad.building];
    for (const m of squad.men) {
      if (!m.alive) continue;
      if (DG.moveCost(game.map, Math.floor(m.x), Math.floor(m.y), false) === 0) {
        const o = DG.nearestOpen(game.map, m.x, m.y, false);
        m.x = o.x + 0.5; m.y = o.y + 0.5;
      }
      m.path = null;
    }
    const o = DG.nearestOpen(game.map, b.x + b.w / 2, b.y + b.h / 2, false);
    squad.ax = o.x + 0.5; squad.ay = o.y + 0.5;
    squad.building = -1;
  }

  function buildingHolder(game, id) {
    for (const s of game.squads) if (s.building === id && aliveMen(s)) return s.team;
    return -1;
  }
  function buildingFree(game, id) {
    const b = game.map.buildings[id];
    let used = 0;
    for (const s of game.squads) if (s.building === id) used += aliveMen(s);
    return b.w * b.h * 1.5 - used;
  }

  // Player and AI commands all come through here.
  function order(game, team, cmd) {
    if (game.over) return false;
    const T = game.teams[team];
    if (cmd.type === 'buy') return buy(game, team, cmd.unit);
    if (cmd.type === 'support') return support(game, team, cmd.x, cmd.y, cmd.angle);
    if (cmd.type === 'spawnAt') { T.spawnAt = cmd.id; return true; }
    const s = squadById(game, cmd.squad);
    if (!s || s.team !== team || !aliveMen(s)) return false;
    if (s.broken && cmd.type !== 'reinforce') return false;
    switch (cmd.type) {
      case 'move': case 'attack': case 'rush': {
        const x = clamp(cmd.x, 0.5, game.map.w - 0.5), y = clamp(cmd.y, 0.5, game.map.h - 0.5);
        let bid = cmd.building === undefined ? -1 : cmd.building;
        if (bid >= 0) {
          const b = game.map.buildings[bid];
          const holder = buildingHolder(game, bid);
          if (!b || b.ruined || s.def.vehicle || (holder >= 0 && holder !== team)) bid = -1;
        }
        if (bid >= 0 && s.building === bid) return true;
        leaveBuilding(game, s);
        const type = cmd.type === 'move' ? 'move' : cmd.type === 'rush' ? 'rush' : 'attack';
        s.order = { type, x, y, building: bid };
        if (type === 'rush') s.rushUntil = game.time + 7;
        else s.rushUntil = 0;
        s.digT = -1; s.reinforcing = false; s.job = null;
        setPath(game, s, x, y);
        return true;
      }
      case 'hold':
        s.order = { type: 'hold', x: s.ax, y: s.ay, building: s.building };
        s.path = null; s.moving = false; s.spotsDirty = true; s.job = null; s.rushUntil = 0;
        return true;
      case 'retreat': {
        const { site } = nearestSite(game, team, s.ax, s.ay);
        leaveBuilding(game, s);
        s.order = { type: 'retreat', x: site.x, y: site.y, building: -1 };
        s.job = null; s.digT = -1; s.rushUntil = 0;
        setPath(game, s, site.x, site.y);
        return true;
      }
      case 'reinforce':
        if (s.def.vehicle || aliveMen(s) >= fullSize(s)) return false;
        s.reinforcing = true;
        return true;
      case 'dig':
        if (s.def.vehicle || s.building >= 0) return false;
        s.order = { type: 'hold', x: s.ax, y: s.ay, building: -1 };
        s.path = null; s.moving = false; s.digT = 0; s.spotsDirty = true;
        return true;
      case 'ability':
        return ability(game, s, cmd);
      case 'build':
        return startBuild(game, s, cmd);
      default:
        return false;
    }
  }

  function buy(game, team, key) {
    const T = game.teams[team], def = DG.UNITS[key];
    if (!def || def.faction !== T.faction) return false;
    if (T.req < def.cost || popUsed(game, team) + def.pop > popCap(game, team)) return false;
    if (T.queue.length >= 4) return false;
    T.req -= def.cost;
    T.stats.spent += def.cost;
    T.queue.push({ key, t: def.time, total: def.time });
    return true;
  }

  function ability(game, s, cmd) {
    const id = cmd.ability;
    if (!s.def.abilities || !s.def.abilities.includes(id) || s.abilityCd > 0) return false;
    if (id === 'smoke') {
      let x = cmd.x, y = cmd.y;
      if (x === undefined) {
        const th = s.threat || game.map.hq[1 - s.team];
        const a = Math.atan2(th.y - s.y, th.x - s.x);
        x = s.x + Math.cos(a) * 4.5; y = s.y + Math.sin(a) * 4.5;
      }
      const d = dist(s.x, s.y, x, y);
      if (d > 8) { x = s.x + (x - s.x) * 8 / d; y = s.y + (y - s.y) * 8 / d; }
      game.zones.push({ type: 'smoke', x, y, r: 2.6, t: 14, born: game.time });
      game.zones.push({ type: 'smoke', x: x + 1.6, y: y + 0.3, r: 1.9, t: 14, born: game.time });
      game.zones.push({ type: 'smoke', x: x - 1.6, y: y - 0.3, r: 1.9, t: 14, born: game.time });
      s.abilityCd = 40;
      emit(game, { type: 'smoke', x, y });
      return true;
    }
    if (id === 'rush') {
      s.rushUntil = game.time + 6;
      s.abilityCd = 30;
      return true;
    }
    return false;
  }

  function support(game, team, x, y, angle) {
    const T = game.teams[team], f = DG.FACTIONS[T.faction], sp = f.support;
    if (!T.difficulty.support && team === 1) return false;
    if (T.supportCd > 0 || T.req < sp.cost) return false;
    if (dist(x, y, game.map.hq[1 - team].x, game.map.hq[1 - team].y) < 11) return false;
    T.req -= sp.cost; T.stats.spent += sp.cost; T.supportCd = sp.cooldown;
    if (angle === undefined) angle = game.rng.range(0, Math.PI);
    game.strikes.push({ id: sp.id, team, x, y, angle, t: sp.delay, shots: 0 });
    emit(game, { type: 'support', id: sp.id, team, x, y, angle });
    return true;
  }

  function startBuild(game, s, cmd) {
    const what = cmd.what;
    if (!s.def.builds || !s.def.builds.includes(what) || s.building >= 0) return false;
    const spec = DG.STRUCTURES[what], T = game.teams[s.team];
    if (T.req < spec.cost) return false;
    const x = clamp(cmd.x, 2, game.map.w - 2), y = clamp(cmd.y, 2, game.map.h - 2);
    if (dist(x, y, game.map.hq[1 - s.team].x, game.map.hq[1 - s.team].y) < 14) return false;
    if (what === 'fob' || what === 'tunnel') {
      const mine = game.structures.filter((st) => st.team === s.team && (st.type === 'fob' || st.type === 'tunnel'));
      if (mine.length >= DG.RULES.maxFobs) return false;
    }
    T.req -= spec.cost; T.stats.spent += spec.cost;
    const hq = game.map.hq[1 - s.team];
    const angle = cmd.angle !== undefined ? cmd.angle : Math.atan2(hq.y - y, hq.x - x);
    const st = { id: game.nextId++, type: what, team: s.team, x, y, angle, progress: 0, done: false, hp: what === 'fob' ? 700 : what === 'tunnel' ? 350 : 200 };
    game.structures.push(st);
    order(game, s.team, { type: 'move', squad: s.id, x, y });
    s.job = st.id;
    return true;
  }

  function finishStructure(game, st) {
    st.done = true;
    const map = game.map, T = DG.T;
    const perp = st.angle + Math.PI / 2;
    const soft = (x, y) => {
      if (x < 0 || y < 0 || x >= map.w || y >= map.h) return false;
      const t = map.tiles[y * map.w + x];
      return t === T.GROUND || t === T.FIELD || t === T.CRATER || t === T.RUBBLE || t === T.ROAD || t === T.SANDBAG;
    };
    const line = (cx, cy, half, tile) => {
      for (let i = -half; i <= half; i += 0.5) {
        const x = Math.floor(cx + Math.cos(perp) * i), y = Math.floor(cy + Math.sin(perp) * i);
        if (soft(x, y)) setTile(game, x, y, tile);
      }
    };
    if (st.type === 'sandbags') line(st.x + Math.cos(st.angle), st.y + Math.sin(st.angle), 2, T.SANDBAG);
    else if (st.type === 'trench') line(st.x, st.y, 3, T.TRENCH);
    else if (st.type === 'bunker') {
      const x = Math.floor(st.x - 0.5), y = Math.floor(st.y - 0.5);
      let ok = true;
      for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) ok = ok && soft(x + i, y + j);
      if (ok) {
        const id = map.buildings.length;
        map.buildings.push({ id, x, y, w: 2, h: 2, kind: 'bunker', hp: 1400, maxHp: 1400, ruined: false });
        for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
          map.buildingAt[(y + j) * map.w + x + i] = id;
          setTile(game, x + i, y + j, T.BUILDING);
        }
        // Anyone standing where the concrete went gets pushed out.
        for (const s of game.squads) for (const m of s.men) {
          if (DG.moveCost(map, Math.floor(m.x), Math.floor(m.y), false) === 0 && s.building < 0) {
            const o = DG.nearestOpen(map, m.x, m.y, false);
            m.x = o.x + 0.5; m.y = o.y + 0.5;
          }
        }
        for (const s of game.squads) if (s.building < 0 && !passable(game, s, s.ax, s.ay)) {
          const o = DG.nearestOpen(map, s.ax, s.ay, !!s.def.vehicle);
          s.ax = o.x + 0.5; s.ay = o.y + 0.5;
        }
      }
    } else if (st.type === 'mine') {
      for (let i = -1; i <= 1; i++) {
        game.mines.push({ team: st.team, x: st.x + Math.cos(perp) * i * 1.4, y: st.y + Math.sin(perp) * i * 1.4, spotted: false });
      }
      st.dead = true;
    }
    emit(game, { type: 'built', what: st.type, x: st.x, y: st.y, team: st.team });
  }

  function setTile(game, x, y, t) {
    const map = game.map;
    map.tiles[y * map.w + x] = t;
    map.version++;
    if (!map.dirty) map.dirty = [];
    map.dirty.push(y * map.w + x);
  }

  function emit(game, e) { if (game.recordEvents) game.events.push(e); }

  // ---------------------------------------------------------------- cover
  // Protection for a body at (x,y) against fire coming from (fx,fy).
  function coverAt(map, x, y, fx, fy) {
    const tx = x | 0, ty = y | 0, k = ty * map.w + tx;
    const here = map.tiles[k];
    let c = DG.TILE[here].cover;
    if (here === DG.T.BUILDING) {
      if (map.buildingAt[(fy | 0) * map.w + (fx | 0)] === map.buildingAt[k]) return 0.1;
      const b = map.buildings[map.buildingAt[k]];
      return b.kind === 'bunker' ? 0.82 : c;
    }
    const dx = fx - x, dy = fy - y, d = Math.hypot(dx, dy) || 1;
    const nx = (x + dx / d * 0.95) | 0, ny = (y + dy / d * 0.95) | 0;
    if ((nx !== tx || ny !== ty) && nx >= 0 && ny >= 0 && nx < map.w && ny < map.h) {
      const e = DG.TILE[map.tiles[ny * map.w + nx]].edge;
      if (e > c) c = e;
    }
    return c;
  }

  function threatFor(game, s) {
    let best = null, bd = 22;
    for (const e of game.squads) {
      if (e.team === s.team || !e.visible[s.team] || !aliveMen(e)) continue;
      const d = dist(s.x, s.y, e.x, e.y);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  // Each soldier picks their own spot: good cover against the threat, close to
  // where the squad was told to be, and not on top of a squad mate.
  function assignSpots(game, s) {
    const map = game.map;
    s.spotsDirty = false;
    const enemy = s.threat;
    const facing = enemy || game.map.hq[1 - s.team];
    const ang = Math.atan2(facing.y - s.ay, facing.x - s.ax);
    s.spotAngle = ang;
    const men = s.men.filter((m) => m.alive);

    if (s.building >= 0) {
      const b = map.buildings[s.building];
      const spots = [];
      for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) {
        const ox = x + 0.5 - (b.x + b.w / 2), oy = y + 0.5 - (b.y + b.h / 2);
        const toward = ox * Math.cos(ang) + oy * Math.sin(ang);
        const edge = x === b.x || y === b.y || x === b.x + b.w - 1 || y === b.y + b.h - 1;
        spots.push({ x: x + 0.5 + Math.cos(ang) * 0.28, y: y + 0.5 + Math.sin(ang) * 0.28, score: toward + (edge ? 1 : 0) });
        spots.push({ x: x + 0.5 - Math.sin(ang) * 0.3, y: y + 0.5 + Math.cos(ang) * 0.3, score: toward + (edge ? 0.4 : -1) });
      }
      spots.sort((a, c) => c.score - a.score);
      men.forEach((m, i) => {
        const p = spots[i % spots.length];
        m.tx = p.x; m.ty = p.y; m.x = p.x; m.y = p.y; m.path = null;
      });
      return;
    }

    const fx = s.ax + Math.cos(ang) * 12, fy = s.ay + Math.sin(ang) * 12;
    const cands = [];
    const R = 3;
    const cx = Math.floor(s.ax), cy = Math.floor(s.ay);
    for (let y = cy - R; y <= cy + R; y++) for (let x = cx - R; x <= cx + R; x++) {
      if (x < 0 || y < 0 || x >= map.w || y >= map.h) continue;
      if (DG.moveCost(map, x, y, false) === 0) continue;
      const t = map.tiles[y * map.w + x];
      if (t === DG.T.WALL) continue;
      let px = x + 0.5, py = y + 0.5;
      const cov = coverAt(map, px, py, clamp(fx, 0, map.w - 1), clamp(fy, 0, map.h - 1));
      const d = dist(px, py, s.ax, s.ay);
      if (d > R + 0.4) continue;
      // Hug the protective edge.
      if (cov > DG.TILE[t].cover) { px += Math.cos(ang) * 0.28; py += Math.sin(ang) * 0.28; }
      const jitter = ((x * 73 + y * 151) % 17) / 100;
      cands.push({ x: px, y: py, score: cov * 9 - d * 0.55 + jitter, cov });
      if (cov >= 0.4) cands.push({ x: px - Math.sin(ang) * 0.42, y: py + Math.cos(ang) * 0.42, score: cov * 9 - d * 0.55 - 0.5 + jitter, cov });
    }
    cands.sort((a, c) => c.score - a.score);
    const taken = [];
    let ci = 0;
    for (const m of men) {
      let pick = null;
      for (; ci < cands.length; ci++) {
        const c = cands[ci];
        if (taken.every((o) => dist(o.x, o.y, c.x, c.y) > (c.cov > 0.3 ? 0.4 : 0.85))) { pick = c; ci++; break; }
      }
      if (!pick) pick = { x: s.ax, y: s.ay };
      taken.push(pick);
      m.tx = pick.x; m.ty = pick.y; m.path = null; m.stuck = 0;
    }
  }

  // ---------------------------------------------------------------- movement
  function tileSpeed(game, x, y, vehicle) {
    const c = DG.moveCost(game.map, Math.floor(x), Math.floor(y), vehicle);
    return c > 0 ? 1 / c : 0.4;
  }

  function stepToward(game, s, m, tx, ty, speed, dt) {
    const dx = tx - m.x, dy = ty - m.y, d = Math.hypot(dx, dy);
    if (d < 0.08) return false;
    const stepLen = Math.min(d, speed * tileSpeed(game, m.x, m.y, !!s.def.vehicle) * dt);
    const ux = dx / d, uy = dy / d;
    let nx = m.x + ux * stepLen, ny = m.y + uy * stepLen;
    if (!passable(game, s, nx, ny)) {
      if (passable(game, s, nx, m.y)) ny = m.y;
      else if (passable(game, s, m.x, ny)) nx = m.x;
      else return false;
    }
    m.facing = Math.atan2(uy, ux);
    m.x = nx; m.y = ny;
    return true;
  }

  function moveSoldier(game, s, m, speed, dt) {
    let tx = m.tx, ty = m.ty;
    if (m.path) {
      const wp = m.path[0];
      if (dist(m.x, m.y, wp.x, wp.y) < 0.35) m.path.shift();
      if (!m.path.length) m.path = null;
      else { tx = m.path[0].x; ty = m.path[0].y; }
    }
    const bx = m.x, by = m.y;
    const want = dist(m.x, m.y, tx, ty) > 0.12;
    if (want) stepToward(game, s, m, tx, ty, speed, dt);
    const moved = dist(bx, by, m.x, m.y);
    if (want && moved < speed * dt * 0.2) {
      m.stuck += dt;
      if (m.stuck > 0.7) {
        m.stuck = 0;
        m.path = DG.findPath(game.map, m.x, m.y, m.tx, m.ty, !!s.def.vehicle);
      }
    } else m.stuck = 0;
    m.still = moved > 0.02 ? 0 : m.still + dt;
  }

  function arrive(game, s) {
    s.moving = false; s.path = null; s.spotsDirty = true;
    const o = s.order;
    if (o.building >= 0 && !s.def.vehicle) {
      const b = game.map.buildings[o.building];
      const holder = buildingHolder(game, o.building);
      if (b && !b.ruined && (holder < 0 || holder === s.team) && buildingFree(game, o.building) >= 1 &&
          s.ax >= b.x - 2.5 && s.ax <= b.x + b.w + 2.5 && s.ay >= b.y - 2.5 && s.ay <= b.y + b.h + 2.5) {
        s.building = o.building;
        s.ax = b.x + b.w / 2; s.ay = b.y + b.h / 2;
      }
    }
    if (o.type === 'retreat') s.reinforcing = !s.def.vehicle;
    s.order = { type: 'hold', x: s.ax, y: s.ay, building: s.building };
  }

  function updateSquadMovement(game, s, dt) {
    const def = s.def;
    let speed = def.speed;
    const rushing = game.time < s.rushUntil;
    if (rushing) speed *= 1.5;
    if (s.order.type === 'retreat' || s.broken) speed *= 1.25;
    if (!def.vehicle && !s.broken && s.order.type !== 'retreat') {
      if (s.supp > 70) speed *= rushing ? 0.6 : 0.12;
      else if (s.supp > 40) speed *= rushing ? 0.85 : 0.55;
    }

    // Attack-move: stop and fight when the enemy is in good range.
    if (s.moving && s.order.type === 'attack' && !rushing) {
      const engage = s.threat && game.time - s.contactT < 1.2;
      if (engage) {
        if (!s.halted) { s.halted = true; s.spotsDirty = true; }
      } else if (s.halted && game.time - s.contactT > 2.5) {
        s.halted = false;
        setPath(game, s, s.order.x, s.order.y);
      }
    } else s.halted = false;

    if (s.moving && !s.halted && s.path) {
      // Let stragglers catch up.
      let far = 0, n = 0;
      for (const m of s.men) if (m.alive) { far += dist(m.x, m.y, s.ax, s.ay); n++; }
      if (n && far / n < 2.8) {
        let remain = speed * tileSpeed(game, s.ax, s.ay, !!def.vehicle) * dt;
        while (remain > 0 && s.pathI < s.path.length) {
          const wp = s.path[s.pathI];
          const d = dist(s.ax, s.ay, wp.x, wp.y);
          if (d <= remain) { s.ax = wp.x; s.ay = wp.y; remain -= d; s.pathI++; }
          else { s.ax += (wp.x - s.ax) / d * remain; s.ay += (wp.y - s.ay) / d * remain; remain = 0; }
        }
      }
      if (s.pathI >= s.path.length) arrive(game, s);
    }

    const travelling = s.moving && !s.halted;
    if (travelling) {
      const wp = s.path && s.path[Math.min(s.pathI, s.path.length - 1)];
      const heading = wp ? Math.atan2(wp.y - s.ay, wp.x - s.ax) : 0;
      let i = 0;
      for (const m of s.men) {
        if (!m.alive) continue;
        if (def.vehicle) { m.tx = s.ax; m.ty = s.ay; }
        else {
          // Loose two-abreast column.
          const back = Math.floor(i / 2) * 0.75, side = (i % 2 ? 0.55 : -0.55);
          let tx = s.ax - Math.cos(heading) * back - Math.sin(heading) * side;
          let ty = s.ay - Math.sin(heading) * back + Math.cos(heading) * side;
          if (!passable(game, s, tx, ty)) { tx = s.ax; ty = s.ay; }
          m.tx = tx; m.ty = ty;
        }
        i++;
      }
    } else {
      const turned = s.threat && Math.abs(angleDiff(Math.atan2(s.threat.y - s.ay, s.threat.x - s.ax), s.spotAngle)) > 1.0;
      if (turned && game.time - (s.lastRespot || -9) > 3) s.spotsDirty = true;
      if (s.spotsDirty) { s.lastRespot = game.time; assignSpots(game, s); }
    }

    let moved = false;
    for (const m of s.men) {
      if (!m.alive) continue;
      let sp = speed * 1.15;
      if (!def.vehicle && !s.broken && s.order.type !== 'retreat' && !rushing) {
        if (m.supp > 70) sp *= 0.15; else if (m.supp > 40) sp *= 0.65;
      }
      if (s.building >= 0) { m.still += dt; continue; }
      moveSoldier(game, s, m, sp, dt);
      if (m.still === 0) moved = true;
    }
    s.stillT = moved ? 0 : s.stillT + dt;

    // Vehicles flatten light obstacles.
    if (def.vehicle && moved) {
      const x = Math.floor(s.ax), y = Math.floor(s.ay), t = game.map.tiles[y * game.map.w + x];
      if (t === DG.T.WALL || t === DG.T.SANDBAG) setTile(game, x, y, DG.T.RUBBLE);
    }
  }

  function angleDiff(a, b) {
    let d = a - b;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  // ---------------------------------------------------------------- morale, supply, digging
  function updateSquadState(game, s, dt, officers) {
    let n = 0, sx = 0, sy = 0, supp = 0;
    for (const m of s.men) if (m.alive) { n++; sx += m.x; sy += m.y; supp += m.supp; }
    if (!n) {
      // Nobody left standing to drag the wounded clear.
      for (const m of s.men) if (m.down > 0) loseDowned(game, s, m);
      s.building = -1;
      return;
    }
    s.x = sx / n; s.y = sy / n; s.supp = supp / n;
    if (s.abilityCd > 0) s.abilityCd = Math.max(0, s.abilityCd - dt);

    const def = s.def;
    let officer = false;
    for (const o of officers) if (o.team === s.team && o !== s && dist(o.x, o.y, s.x, s.y) <= o.def.aura) { officer = true; break; }
    s.officer = officer;

    // Suppression wears off, faster when heads can stay down.
    for (const m of s.men) {
      if (!m.alive || m.supp <= 0) continue;
      let rate = 11 * def.morale;
      if (officer) rate *= 1.6;
      if (DG.TILE[game.map.tiles[(m.y | 0) * game.map.w + (m.x | 0)]].cover > 0.3) rate *= 1.35;
      m.supp = Math.max(0, m.supp - rate * dt);
    }

    const near = nearestSite(game, s.team, s.x, s.y);
    const supplied = near.d <= DG.RULES.reinforceRadius;
    if (supplied && s.ammo < 1) s.ammo = Math.min(1, s.ammo + dt * 0.09);
    else if (s.ammo < 1 && game.points.some((p) => p.owner === s.team && dist(p.x, p.y, s.x, s.y) < 5)) s.ammo = Math.min(1, s.ammo + dt * 0.02);

    if (def.vehicle) return;

    // Morale
    const cap = 35 + 65 * n / def.men.length;
    if (game.time - s.crossfire < 0.2 || s.crossfireUntil > game.time) s.morale -= 4 * dt / def.morale;
    if (s.supp > 75) s.morale -= 6 * dt / def.morale;
    else if (s.supp > 50) s.morale -= 2.5 * dt / def.morale;
    else if (s.supp < 30) s.morale += (supplied ? 9 : 3.5) * dt;
    if (officer) s.morale = Math.max(s.morale + 5 * dt, 12);
    s.morale = clamp(s.morale, 0, cap);

    if (!s.broken && s.morale <= 0 && !officer && !s.fearless) {
      s.broken = true; s.reinforcing = false; s.job = null; s.digT = -1; s.rushUntil = 0;
      leaveBuilding(game, s);
      const { site } = nearestSite(game, s.team, s.ax, s.ay);
      s.order = { type: 'retreat', x: site.x, y: site.y, building: -1 };
      setPath(game, s, site.x, site.y);
      emit(game, { type: 'broke', x: s.x, y: s.y, team: s.team });
    } else if (s.broken && s.morale > 38 && s.supp < 35) {
      s.broken = false;
      if (s.moving) { s.path = null; s.moving = false; }
      s.order = { type: 'hold', x: s.ax, y: s.ay, building: -1 };
      s.spotsDirty = true;
      s.reinforcing = supplied;
    }

    // Broken soldiers with the enemy on top of them give up.
    if (s.broken && game.tick % 10 === 0) {
      for (const m of s.men) {
        if (!m.alive) continue;
        for (const e of game.squads) {
          if (e.team === s.team || e.broken || e.def.vehicle || dist(e.x, e.y, m.x, m.y) > 6) continue;
          if (e.men.some((o) => o.alive && dist(o.x, o.y, m.x, m.y) < 2.2) && game.rng.chance(0.3)) {
            DG.removeSoldier(game, m, e, true);
            emit(game, { type: 'surrender', x: m.x, y: m.y, team: s.team });
            break;
          }
        }
      }
    }

    // Reinforcement
    if (s.reinforcing) {
      if (n >= def.men.length) s.reinforcing = false;
      else if (supplied && s.supp < 25) {
        s.reinforceT += dt;
        const price = Math.round(def.cost / def.men.length * 0.6);
        if (s.reinforceT >= 2.2 && game.teams[s.team].req >= price) {
          s.reinforceT = 0;
          // Refill the first missing role.
          const have = s.men.filter((m) => m.alive || m.down > 0).map((m) => m.spec);
          const missing = def.men.slice();
          for (const h of have) { const i = missing.indexOf(h); if (i >= 0) missing.splice(i, 1); }
          if (missing.length) {
            game.teams[s.team].req -= price;
            game.teams[s.team].stats.spent += price;
            const at = dist(near.site.x, near.site.y, s.x, s.y) < 3 ? near.site : s;
            const o = DG.nearestOpen(game.map, at.x, at.y, false);
            const man = makeSoldier(game, s, missing[0], o.x + 0.5, o.y + 0.5);
            s.men = s.men.filter((m) => !m.dead);
            s.men.push(man);
            s.morale = Math.min(cap + 10, s.morale + 8);
            s.spotsDirty = true;
          }
        }
      }
    }

    // Digging foxholes
    if (s.digT >= 0) {
      if (s.moving || s.supp > 55) { /* too hot to dig */ }
      else if (s.stillT > 0.3) {
        s.digT += dt;
        if (s.digT >= 9) {
          for (const m of s.men) {
            if (!m.alive) continue;
            const x = m.x | 0, y = m.y | 0, t = game.map.tiles[y * game.map.w + x];
            if (t === DG.T.GROUND || t === DG.T.FIELD || t === DG.T.ROAD) setTile(game, x, y, DG.T.CRATER);
          }
          s.digT = -1;
        }
      }
    }

    // Downed soldiers recover with help.
    for (const m of s.men) {
      if (m.down <= 0) continue;
      m.down -= dt;
      let helped = 0;
      for (const o of game.squads) {
        if (o.team !== s.team || o.broken || o.def.vehicle) continue;
        if (o.def.medic) { if (o.men.some((h) => h.alive && h.supp < 50 && dist(h.x, h.y, m.x, m.y) < 4)) { helped = 3; break; } }
        else if (o === s && s.supp < 15 && s.men.some((h) => h.alive && dist(h.x, h.y, m.x, m.y) < 2.5)) helped = 1;
      }
      if (helped) m.rescue = (m.rescue || 0) + dt * helped;
      if ((m.rescue || 0) >= 8) {
        m.down = 0; m.rescue = 0; m.alive = true; m.dead = false;
        m.hp = m.maxHp * 0.5; m.tx = m.x; m.ty = m.y;
        s.spotsDirty = true;
      } else if (m.down <= 0) loseDowned(game, s, m);
    }
  }

  function loseDowned(game, s, m) {
    m.down = 0; m.dead = true;
    game.teams[s.team].stats.lost++;
    game.teams[s.team].tickets -= DG.RULES.ticketPerDeath;
  }

  function updateMedics(game, s, dt) {
    if (s.broken) return;
    for (const o of game.squads) {
      if (o.team !== s.team || o.def.vehicle || dist(o.x, o.y, s.x, s.y) > 6) continue;
      for (const m of o.men) if (m.alive && m.hp < m.maxHp) { m.hp = Math.min(m.maxHp, m.hp + 6 * dt); }
    }
  }

  function updateEngineers(game, s, dt) {
    const n = aliveMen(s);
    if (!n || s.broken) return;
    if (s.job) {
      const st = game.structures.find((t) => t.id === s.job);
      if (!st || st.done) s.job = null;
      else if (!s.moving && s.building < 0 && dist(s.x, s.y, st.x, st.y) < 4.5) {
        if (s.supp < 55) st.progress += dt * (0.4 + 0.15 * n) / DG.STRUCTURES[st.type].time;
        if (st.progress >= 1) { finishStructure(game, st); s.job = null; }
      } else if (!s.moving) {
        setPath(game, s, st.x, st.y);
        s.order = { type: 'move', x: st.x, y: st.y, building: -1 };
      }
    }
    if (s.supp < 30) {
      for (const v of game.squads) {
        if (v.team === s.team && v.def.vehicle && dist(v.x, v.y, s.x, s.y) < 3.5) v.men[0].hp = Math.min(v.men[0].maxHp, v.men[0].hp + 9 * dt);
      }
      // Lift enemy mines
      for (const mine of game.mines) if (mine.team !== s.team && dist(mine.x, mine.y, s.x, s.y) < 5) mine.spotted = true;
      game.mines = game.mines.filter((mine) => !(mine.team !== s.team && mine.spotted && s.men.some((m) => m.alive && dist(m.x, m.y, mine.x, mine.y) < 1.6 && game.rng.chance(dt))));
    }
  }

  function updateMines(game) {
    if (!game.mines.length) return;
    game.mines = game.mines.filter((mine) => {
      for (const s of game.squads) {
        if (s.team === mine.team) continue;
        const r = s.def.vehicle ? 1.1 : 0.65;
        for (const m of s.men) {
          if (m.alive && dist(m.x, m.y, mine.x, mine.y) < r) {
            if (mine.spotted && !s.def.vehicle && game.rng.chance(0.93)) return true;
            DG.explode(game, mine.x, mine.y, { dmg: 95, blast: 1.7, ap: 110, supp: 60, key: 'mine' }, mine.team, null);
            return false;
          }
        }
      }
      return true;
    });
  }

  function updateStructures(game, dt) {
    for (const st of game.structures) {
      if (st.type !== 'fob' && st.type !== 'tunnel') continue;
      for (const s of game.squads) {
        if (s.team === st.team || s.def.vehicle || s.broken) continue;
        if (dist(s.x, s.y, st.x, st.y) < 3) st.hp -= dt * 8 * aliveMen(s);
      }
    }
    game.structures = game.structures.filter((st) => !st.dead && st.hp > 0);
  }

  function updatePoints(game, dt) {
    const R = DG.RULES.captureRadius;
    for (const p of game.points) {
      const count = [0, 0];
      for (const s of game.squads) {
        if (s.broken || s.def.vehicle || s.order.type === 'retreat') continue;
        if (s.men.some((m) => m.alive && dist(m.x, m.y, p.x, p.y) <= R)) count[s.team]++;
      }
      p.contested = count[0] > 0 && count[1] > 0;
      if (p.contested) continue;
      const t = count[0] ? 0 : count[1] ? 1 : -1;
      if (t < 0 || t === p.owner) {
        if (p.progress > 0) p.progress = Math.max(0, p.progress - dt / DG.RULES.captureTime);
        if (p.progress === 0) p.capturing = -1;
        continue;
      }
      if (p.capturing !== t) { p.capturing = t; p.progress = 0; }
      p.progress += dt / DG.RULES.captureTime * Math.min(1.6, 0.8 + 0.2 * count[t]);
      if (p.progress >= 1) {
        p.progress = 0;
        if (p.owner >= 0) p.owner = -1;
        else { p.owner = t; p.capturing = -1; }
        emit(game, { type: 'point', id: p.id, owner: p.owner, by: t });
      }
    }
  }

  function updateEconomy(game, dt) {
    const owned = [0, 0];
    for (const p of game.points) if (p.owner >= 0) owned[p.owner]++;
    for (const T of game.teams) {
      T.req += (DG.RULES.baseIncome + DG.RULES.pointIncome * owned[T.id]) * T.difficulty.income * dt;
      if (T.supportCd > 0) T.supportCd = Math.max(0, T.supportCd - dt);
      const q = T.queue[0];
      if (q) {
        q.t -= dt;
        if (q.t <= 0) {
          T.queue.shift();
          const sites = supplySites(game, T.id);
          const site = sites.find((s) => s.id === T.spawnAt) || sites[0];
          const squad = spawnSquad(game, T.id, q.key, site.x + game.rng.range(-2, 2), site.y + game.rng.range(-1, 1));
          squad.fresh = true;
          T.stats.recruited++;
          T.stats.bought[q.key] = (T.stats.bought[q.key] || 0) + 1;
          emit(game, { type: 'deployed', squad: squad.id, team: T.id });
        }
      }
    }
    const cap = DG.RULES.ticketDrainCap;
    const diff = clamp(owned[0] - owned[1], -cap, cap);
    if (diff > 0) game.teams[1].tickets -= diff * DG.RULES.ticketDrain * dt;
    else if (diff < 0) game.teams[0].tickets += diff * DG.RULES.ticketDrain * dt;
  }

  function checkVictory(game) {
    const [a, b] = game.teams;
    if (a.tickets <= 0 || b.tickets <= 0) {
      game.over = true;
      game.winner = a.tickets > b.tickets ? 0 : 1;
      game.reason = 'morale';
    } else if (game.time >= DG.RULES.timeLimit) {
      game.over = true;
      game.winner = a.tickets === b.tickets ? -1 : a.tickets > b.tickets ? 0 : 1;
      game.reason = 'time';
    }
    if (game.over) {
      a.tickets = Math.max(0, a.tickets); b.tickets = Math.max(0, b.tickets);
      emit(game, { type: 'over', winner: game.winner });
    }
  }

  function step(game) {
    if (game.over) return;
    const dt = DG.RULES.dt;
    game.time += dt; game.tick++;

    if (game.tick % 4 === 1) DG.updateVisibility(game);
    const officers = game.squads.filter((s) => s.def.aura && !s.broken);
    // Shuffle the update order so that neither side gets a standing edge from
    // always moving, shooting or claiming things first.
    const list = game.squads;
    for (let i = list.length - 1; i > 0; i--) {
      const j = (game.rng() * (i + 1)) | 0;
      const t = list[i]; list[i] = list[j]; list[j] = t;
    }
    for (const s of game.squads) updateSquadState(game, s, dt, officers);
    for (const s of game.squads) {
      if (!aliveMen(s)) continue;
      updateSquadMovement(game, s, dt);
      if (s.def.medic) updateMedics(game, s, dt);
      if (s.def.builds) updateEngineers(game, s, dt);
    }
    DG.updateCombat(game, dt);
    updateMines(game);
    updateStructures(game, dt);
    if (game.tick % 3 === 0) updatePoints(game, dt * 3);
    updateEconomy(game, dt);
    if (game.tick % 5 === 0) {
      game.squads = game.squads.filter((s) => s.men.some((m) => m.alive || m.down > 0));
    }
    checkVictory(game);
  }

  Object.assign(DG, {
    createGame, step, order, spawnSquad, coverAt, setTile, emit, aliveMen, fullSize,
    popUsed, popCap, supplySites, nearestSite, buildingHolder, buildingFree, squadById,
    leaveBuilding, threatFor, angleDiff,
  });
})(typeof globalThis.DG === 'object' ? globalThis.DG : (globalThis.DG = {}));
