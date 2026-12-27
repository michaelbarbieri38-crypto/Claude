// Menus, HUD and the frame loop.
(function (DG) {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

  const store = {
    get(k, d) { try { const v = localStorage.getItem('deadground.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('deadground.' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
  };

  const setup = Object.assign({ faction: 'compact', enemy: 'random', difficulty: 'normal', theme: 'random' }, store.get('setup', {}));
  const app = {
    game: null, ai: null, me: 0, paused: false, speed: 1, acc: 0, last: 0,
    view: { selected: new Set(), box: null, drag: null },
    targeting: null, moveMode: 'attack', sheet: null, hudTimer: 0, tutorial: null,
  };
  let R, audio;
  const iconCache = {};

  function iconURL(role, color) {
    const key = role + color;
    if (!iconCache[key]) {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      DG.drawIcon(c.getContext('2d'), role, 32, 32, 58, color);
      iconCache[key] = c.toDataURL();
    }
    return iconCache[key];
  }

  // ---------------------------------------------------------------- menus
  function screen(name) {
    for (const id of ['menu', 'help', 'result', 'pausemenu']) $(id).classList.toggle('show', id === name);
    $('hud').classList.toggle('show', !!app.game && name !== 'menu');
  }

  function chips(container, options, current, onPick) {
    container.innerHTML = '';
    for (const [value, label] of options) {
      const b = document.createElement('button');
      b.className = 'chip' + (value === current ? ' on' : '');
      b.textContent = label;
      b.onclick = () => { audio.unlock(); audio.play('click'); onPick(value); };
      container.appendChild(b);
    }
  }

  function renderMenu() {
    const box = $('factions');
    box.innerHTML = '';
    for (const f of Object.values(DG.FACTIONS)) {
      const d = document.createElement('button');
      d.className = 'faction' + (setup.faction === f.id ? ' on' : '');
      d.style.setProperty('--c', f.color);
      const units = f.units.map((k) => `<img alt="" title="${esc(DG.UNITS[k].name)}" src="${iconURL(DG.UNITS[k].role, f.color)}">`).join('');
      d.innerHTML = `<b>${esc(f.name)}</b><i>${esc(f.tagline)}</i>` + (setup.faction === f.id ? `<span>${esc(f.blurb)}</span><span class="icons">${units}</span><span><u>${esc(f.support.name)}:</u> ${esc(f.support.desc)}</span>` : '');
      d.onclick = () => { audio.unlock(); audio.play('click'); setup.faction = f.id; renderMenu(); };
      box.appendChild(d);
    }
    const factionOpts = [['random', 'Random'], ...Object.values(DG.FACTIONS).map((f) => [f.id, f.short])];
    chips($('enemyChips'), factionOpts, setup.enemy, (v) => { setup.enemy = v; renderMenu(); });
    chips($('diffChips'), Object.entries(DG.DIFFICULTY).map(([k, d]) => [k, d.name]), setup.difficulty, (v) => { setup.difficulty = v; renderMenu(); });
    chips($('mapChips'), [['random', 'Random'], ...DG.THEMES.map((t) => [t, t[0].toUpperCase() + t.slice(1)])], setup.theme, (v) => { setup.theme = v; renderMenu(); });
    const rec = store.get('record', { won: 0, lost: 0 });
    $('record').textContent = rec.won + rec.lost ? `Your record: ${rec.won} won, ${rec.lost} lost` : 'New here? Start with the tutorial.';
  }

  function startMatch(opts) {
    opts = opts || {};
    store.set('setup', setup);
    const seed = opts.seed || (Math.random() * 1e9) | 0;
    const ids = Object.keys(DG.FACTIONS);
    const enemy = setup.enemy === 'random' ? ids[Math.floor(Math.random() * ids.length)] : setup.enemy;
    app.tutorial = null;
    const game = DG.createGame({
      seed, theme: setup.theme, factions: [setup.faction, enemy],
      difficulty: ['normal', setup.difficulty], recordEvents: true,
    });
    enterBattle(game, DG.createAI(game, 1));
    toast(`${DG.FACTIONS[setup.faction].name} vs ${DG.FACTIONS[enemy].name}. Capture and hold the flags.`, 4200);
  }

  function startTutorial() {
    store.set('setup', setup);
    app.tutorial = DG.createTutorial(setup.faction);
    // The practice enemy just holds its ground: no computer commander.
    enterBattle(app.tutorial.game, null);
    app.tutorial.start();
    showLesson();
    // Open on the player's own soldiers, not on the base.
    const own = mySquads();
    R.cam.x = own.reduce((n, s) => n + s.x, 0) / own.length;
    R.cam.y = own[0].y - 2;
    R.clampCamera();
  }

  function enterBattle(game, ai) {
    app.game = game;
    app.ai = ai;
    app.view.selected.clear();
    app.paused = false; app.speed = 1; app.acc = 0; app.targeting = null; app.moveMode = 'attack';
    setPaused(false);
    closeSheet();
    screen(null);
    $('banner').classList.remove('show');
    $('lesson').classList.remove('show');
    $('hud').classList.toggle('lesson', !!app.tutorial);
    layout();
    R.setGame(app.game, app.me);
    $('speed').textContent = '1×';
    buildSquadStrip(true);
    updateHud(true);
  }

  function showLesson() {
    const t = app.tutorial, step = t.steps[t.step];
    const box = $('lesson');
    box.querySelector('small').textContent = `Tutorial ${t.step + 1} of ${t.steps.length}`;
    box.querySelector('p').textContent = step.text;
    $('lessonNext').textContent = step.last ? 'Play a battle' : 'Skip step';
    $('lessonSkip').style.display = step.last ? 'none' : '';
    box.classList.add('show');
  }

  function leaveTutorial() {
    app.tutorial = null;
    app.game = null;
    $('lesson').classList.remove('show');
    screen('menu');
    renderMenu();
  }

  let toastTimer = 0;
  function toast(msg, ms) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), ms || 2200);
  }

  // ---------------------------------------------------------------- selection and orders
  // Sorted so that cards keep their places.
  const mySquads = () => app.game.squads.filter((s) => s.team === app.me && DG.aliveMen(s)).sort((a, b) => a.id - b.id);

  function squadAt(p, team) {
    let best = null, bd = 34;
    for (const s of app.game.squads) {
      if (!DG.aliveMen(s)) continue;
      if (team !== undefined && (team === app.me) !== (s.team === app.me)) continue;
      if (s.team !== app.me && !s.visible[app.me]) continue;
      const badge = R.toScreen(s.x, s.y);
      let d = Math.hypot(badge.x - p.x, badge.y - Math.max(20, R.cam.zoom * 1.5) - p.y);
      for (const m of s.men) if (m.alive) {
        const q = R.toScreen(m.x, m.y);
        d = Math.min(d, Math.hypot(q.x - p.x, q.y - p.y) + 6);
      }
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }

  function select(ids) {
    app.view.selected = new Set(ids);
    app.targeting = null;
    closeSheet();
    updateHud(true);
  }

  function selectedSquads() {
    return [...app.view.selected].map((id) => DG.squadById(app.game, id)).filter((s) => s && DG.aliveMen(s));
  }

  function buildingAtWorld(w) {
    const map = app.game.map;
    if (w.x < 0 || w.y < 0 || w.x >= map.w || w.y >= map.h) return -1;
    return map.buildingAt[(w.y | 0) * map.w + (w.x | 0)];
  }

  function issueMove(world, type, squads) {
    squads = squads || selectedSquads();
    if (!squads.length) return;
    type = type || app.moveMode;
    const bid = buildingAtWorld(world);
    let room = bid >= 0 ? DG.buildingFree(app.game, bid) : 0;
    // Keep the group's shape loosely so squads do not stack on one spot.
    const n = squads.length;
    const cx = squads.reduce((a, s) => a + s.x, 0) / n, cy = squads.reduce((a, s) => a + s.y, 0) / n;
    const dir = Math.atan2(world.y - cy, world.x - cx) + Math.PI / 2;
    const order = squads.slice().sort((a, b) => ((a.x - cx) * Math.cos(dir) + (a.y - cy) * Math.sin(dir)) - ((b.x - cx) * Math.cos(dir) + (b.y - cy) * Math.sin(dir)));
    let ok = false, broken = 0;
    order.forEach((s, i) => {
      if (s.broken) { broken++; return; }
      const row = Math.floor(i / 4), col = (i % 4) - (Math.min(4, n - row * 4) - 1) / 2;
      let x = world.x + Math.cos(dir) * col * 3.2 - Math.sin(dir) * row * 3;
      let y = world.y + Math.sin(dir) * col * 3.2 + Math.cos(dir) * row * 3;
      let building = -1;
      if (bid >= 0 && !s.def.vehicle && room >= 1) { building = bid; room -= DG.aliveMen(s); x = world.x; y = world.y; }
      ok = DG.order(app.game, app.me, { type, squad: s.id, x, y, building }) || ok;
    });
    if (broken) toast('Broken squads will not take orders until they rally.');
    if (ok) {
      R.marker(world.x, world.y, type === 'move' ? '#9fd8ff' : type === 'rush' ? '#f2c94c' : '#8cf07a');
      audio.play('order');
    }
    app.moveMode = 'attack';
    updateHud(true);
  }

  const handlers = {
    view: app.view,
    touched() { audio.unlock(); },
    dragOrigin(p) {
      if (!app.game || app.targeting) return false;
      const s = squadAt(p, app.me);
      return !!s && app.view.selected.has(s.id);
    },
    tap(p, dbl) {
      if (!app.game || app.game.over) return;
      const world = R.toWorld(p.x, p.y);
      if (app.targeting) return finishTargeting(world);
      if (app.sheet) { closeSheet(); return; }
      const own = squadAt(p, app.me);
      if (own) {
        audio.play('click');
        if (dbl) select(mySquads().filter((s) => s.key === own.key).map((s) => s.id));
        else if (app.view.selected.size && !app.view.selected.has(own.id) && buildingAtWorld(world) >= 0 && own.building === buildingAtWorld(world)) issueMove(world);
        else select([own.id]);
        return;
      }
      if (!app.view.selected.size) return;
      const foe = squadAt(p, 1 - app.me);
      issueMove(foe ? { x: foe.x, y: foe.y } : world);
    },
    altTap(p) { if (app.game && app.view.selected.size) issueMove(R.toWorld(p.x, p.y)); },
    longPress(p) {
      const s = squadAt(p);
      if (s) showUnitInfo(s);
    },
    boxSelect(b) {
      const x0 = Math.min(b.x0, b.x1), x1 = Math.max(b.x0, b.x1), y0 = Math.min(b.y0, b.y1), y1 = Math.max(b.y0, b.y1);
      const ids = mySquads().filter((s) => { const p = R.toScreen(s.x, s.y); return p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1; }).map((s) => s.id);
      if (ids.length) { audio.play('click'); select(ids); }
    },
    orderDrag(from, to) {
      const world = R.toWorld(to.x, to.y);
      const foe = squadAt(to, 1 - app.me);
      issueMove(foe ? { x: foe.x, y: foe.y } : world);
    },
  };

  function finishTargeting(world) {
    const t = app.targeting, game = app.game;
    app.targeting = null;
    $('banner').classList.remove('show');
    if (t.kind === 'support') {
      const hq = game.map.hq[app.me];
      const angle = Math.atan2(hq.y - world.y, hq.x - world.x) + Math.PI / 2;
      if (DG.order(game, app.me, { type: 'support', x: world.x, y: world.y, angle })) audio.play('alert');
      else toast('Cannot call support there (too close to the enemy base, or not ready).');
    } else if (t.kind === 'build') {
      if (DG.order(game, app.me, { type: 'build', squad: t.squad, what: t.what, x: world.x, y: world.y })) { R.marker(world.x, world.y, '#f2c94c'); audio.play('order'); }
      else toast('Cannot build there.');
    } else if (t.kind === 'smoke') {
      DG.order(game, app.me, { type: 'ability', ability: 'smoke', squad: t.squad, x: world.x, y: world.y });
    }
    updateHud(true);
  }

  function startTargeting(t, text) {
    app.targeting = t;
    closeSheet();
    $('bannerText').textContent = text;
    $('banner').classList.add('show');
  }

  // ---------------------------------------------------------------- HUD
  function buildSquadStrip(force) {
    const strip = $('squads');
    const squads = mySquads();
    const sig = squads.map((s) => s.id).join(',') + '|' + app.game.teams[app.me].queue.map((q) => q.key).join(',');
    if (!force && sig === strip.dataset.sig) return;
    strip.dataset.sig = sig;
    strip.innerHTML = '';
    const f = DG.FACTIONS[app.game.teams[app.me].faction];
    for (const s of squads) {
      const b = document.createElement('button');
      b.className = 'card';
      b.dataset.id = s.id;
      b.setAttribute('aria-label', s.def.name);
      b.innerHTML = `<img alt="" src="${iconURL(s.def.role, '#fff')}"><small></small><i class="hp"><em></em></i><i class="mo"><em></em></i><span></span>`;
      let lastTap = 0;
      b.onclick = () => {
        audio.unlock(); audio.play('click');
        const now = performance.now();
        const sq = DG.squadById(app.game, s.id);
        if (!sq) return;
        if (now - lastTap < 350) { R.cam.x = sq.x; R.cam.y = sq.y; R.clampCamera(); }
        lastTap = now;
        select([s.id]);
      };
      strip.appendChild(b);
    }
    for (const q of app.game.teams[app.me].queue) {
      const d = document.createElement('div');
      d.className = 'card queued';
      d.innerHTML = `<img alt="" src="${iconURL(DG.UNITS[q.key].role, f.color)}"><small></small><i class="hp"><em></em></i>`;
      strip.appendChild(d);
    }
  }

  function updateSquadStrip() {
    buildSquadStrip(false);
    const queue = app.game.teams[app.me].queue;
    let qi = 0;
    for (const el of $('squads').children) {
      if (el.classList.contains('queued')) {
        const q = queue[qi++];
        if (!q) continue;
        el.querySelector('small').textContent = qi === 1 ? Math.ceil(q.t) + 's' : 'wait';
        el.querySelector('em').style.width = (qi === 1 ? 100 * (1 - q.t / q.total) : 0) + '%';
        continue;
      }
      const s = DG.squadById(app.game, +el.dataset.id);
      if (!s) continue;
      const n = DG.aliveMen(s), full = DG.fullSize(s);
      el.classList.toggle('on', app.view.selected.has(s.id));
      el.classList.toggle('hurt', s.broken || s.supp > 55);
      el.querySelector('small').textContent = s.def.vehicle ? Math.round(100 * s.men[0].hp / s.def.hp) + '%' : n + '/' + full;
      el.querySelector('.hp em').style.width = 100 * (s.def.vehicle ? s.men[0].hp / s.def.hp : n / full) + '%';
      el.querySelector('.mo em').style.width = (s.def.vehicle ? 100 : s.morale) + '%';
      el.querySelector('span').textContent = s.broken ? 'broken' : s.supp > 70 ? 'pinned' : s.supp > 40 ? 'fire!' : s.threat && s.contactT > app.game.time - 2 ? 'contact' : '';
    }
  }

  function commandButtons() {
    const squads = selectedSquads();
    const bar = $('commands');
    if (!squads.length) {
      bar.classList.remove('show');
      bar.dataset.sig = '';
      return;
    }
    const inf = squads.filter((s) => !s.def.vehicle);
    const one = squads.length === 1 ? squads[0] : null;
    const items = [];
    items.push({ id: 'attack', label: 'Advance', on: app.moveMode === 'attack', hint: 'Move and stop to fight', act: () => { app.moveMode = 'attack'; toast('Advance: tap where to go. They halt to fight.'); } });
    items.push({ id: 'move', label: 'Move', on: app.moveMode === 'move', act: () => { app.moveMode = 'move'; toast('Move: they keep going and fire on the run.'); } });
    items.push({ id: 'rush', label: 'Sprint', on: app.moveMode === 'rush', act: () => { app.moveMode = 'rush'; toast('Sprint: fast, no shooting. Tap a destination.'); } });
    items.push({ id: 'hold', label: 'Halt', act: () => squads.forEach((s) => DG.order(app.game, app.me, { type: 'hold', squad: s.id })) });
    items.push({ id: 'retreat', label: 'Retreat', cls: 'warn', act: () => squads.forEach((s) => DG.order(app.game, app.me, { type: 'retreat', squad: s.id })) });
    if (inf.length) items.push({ id: 'dig', label: 'Dig in', act: () => { inf.forEach((s) => DG.order(app.game, app.me, { type: 'dig', squad: s.id })); toast('Digging foxholes. Stay put for a few seconds.'); } });
    const short = inf.filter((s) => DG.aliveMen(s) < DG.fullSize(s));
    if (short.length) {
      const near = short.some((s) => DG.nearestSite(app.game, app.me, s.x, s.y).d <= DG.RULES.reinforceRadius);
      items.push({ id: 'reinf', label: 'Refill', off: !near, act: () => {
        if (!near) return toast('Refill works next to your base or a forward post. Retreat there first.');
        short.forEach((s) => DG.order(app.game, app.me, { type: 'reinforce', squad: s.id }));
      } });
    }
    const smoker = squads.find((s) => s.def.abilities && s.def.abilities.includes('smoke'));
    if (smoker) items.push({ id: 'smoke', label: smoker.abilityCd > 0 ? `Smoke ${Math.ceil(smoker.abilityCd)}` : 'Smoke', off: smoker.abilityCd > 0, act: () => startTargeting({ kind: 'smoke', squad: smoker.id }, 'Tap where to throw smoke') });
    const rushers = squads.filter((s) => s.def.abilities && s.def.abilities.includes('rush'));
    if (rushers.length) items.push({ id: 'charge', label: rushers[0].abilityCd > 0 ? `Charge ${Math.ceil(rushers[0].abilityCd)}` : 'Charge', off: rushers[0].abilityCd > 0, act: () => rushers.forEach((s) => DG.order(app.game, app.me, { type: 'ability', ability: 'rush', squad: s.id })) });
    const builder = squads.find((s) => s.def.builds);
    if (builder) for (const what of builder.def.builds) {
      const spec = DG.STRUCTURES[what];
      items.push({ id: 'b' + what, label: `${spec.name}<b>${spec.cost}</b>`, cls: 'build', off: app.game.teams[app.me].req < spec.cost, act: () => startTargeting({ kind: 'build', squad: builder.id, what }, `Tap where to put the ${spec.name.toLowerCase()}`) });
    }
    if (one) items.push({ id: 'info', label: 'Info', act: () => showUnitInfo(one) });
    items.push({ id: 'clear', label: '✕', act: () => select([]) });

    bar.classList.add('show');
    const sig = items.map((i) => i.id + i.label + (i.off ? 0 : 1) + (i.on ? 1 : 0)).join('|');
    if (bar.dataset.sig === sig) return;
    bar.dataset.sig = sig;
    const scroll = bar.scrollLeft;
    bar.innerHTML = '';
    for (const it of items) {
      const b = document.createElement('button');
      b.className = 'cmd ' + (it.cls || '') + (it.off ? ' off' : '') + (it.on ? ' on' : '');
      b.innerHTML = it.label;
      b.onclick = () => { audio.unlock(); audio.play('click'); it.act(); updateHud(true); };
      bar.appendChild(b);
    }
    bar.scrollLeft = scroll;
  }

  function updateHud(force) {
    const game = app.game;
    if (!game) return;
    const mine = game.teams[app.me], theirs = game.teams[1 - app.me];
    $('req').textContent = Math.floor(mine.req);
    $('pop').textContent = `${DG.popUsed(game, app.me)}/${DG.popCap(game, app.me)}`;
    $('t0').textContent = Math.ceil(Math.max(0, mine.tickets));
    $('t1').textContent = Math.ceil(Math.max(0, theirs.tickets));
    const max = DG.RULES.tickets;
    const bar0 = $('bar0'), bar1 = $('bar1');
    bar0.style.width = 100 * Math.max(0, mine.tickets) / max + '%';
    bar1.style.width = 100 * Math.max(0, theirs.tickets) / max + '%';
    bar0.style.background = DG.FACTIONS[mine.faction].color;
    bar1.style.background = DG.FACTIONS[theirs.faction].color;
    const flags = $('flags');
    if (flags.children.length !== game.points.length) flags.innerHTML = game.points.map(() => '<i></i>').join('');
    game.points.forEach((p, i) => {
      const el = flags.children[i];
      el.style.background = p.owner < 0 ? '#777' : DG.FACTIONS[game.teams[p.owner].faction].color;
      el.classList.toggle('fight', p.contested);
    });
    const left = Math.max(0, DG.RULES.timeLimit - game.time);
    $('clock').textContent = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
    const sp = DG.FACTIONS[mine.faction].support;
    const sb = $('support');
    sb.innerHTML = mine.supportCd > 0 ? `${sp.name}<b>${Math.ceil(mine.supportCd)}s</b>` : `${sp.name}<b>${sp.cost}</b>`;
    sb.classList.toggle('off', mine.supportCd > 0 || mine.req < sp.cost);
    updateSquadStrip();
    commandButtons();
    if (app.sheet === 'recruit') updateRecruit();
    if (force) app.hudTimer = 0;
  }

  // ---------------------------------------------------------------- sheets
  function closeSheet() {
    app.sheet = null;
    $('sheet').classList.remove('show');
  }

  function openRecruit() {
    if (app.sheet === 'recruit') return closeSheet();
    app.sheet = 'recruit';
    app.targeting = null;
    $('banner').classList.remove('show');
    const game = app.game, T = game.teams[app.me], f = DG.FACTIONS[T.faction];
    const sheet = $('sheet');
    sheet.innerHTML = `<header><b>Recruit — ${esc(f.name)}</b><button id="sheetClose">✕</button></header><div id="sites" class="chips"></div><div id="roster"></div>`;
    const roster = sheet.querySelector('#roster');
    for (const key of f.units) {
      const u = DG.UNITS[key];
      const b = document.createElement('button');
      b.className = 'unit';
      b.dataset.key = key;
      b.innerHTML = `<img alt="" src="${iconURL(u.role, f.color)}"><span><b>${esc(u.name)}</b><small>${esc(u.desc)}</small></span><span class="price"><b>${u.cost}</b><small>${u.pop} pop</small></span>`;
      b.onclick = () => {
        if (DG.order(game, app.me, { type: 'buy', unit: key })) { audio.play('order'); toast(`${u.name} is on the way.`); }
        else if (T.req < u.cost) toast('Not enough requisition yet.');
        else if (T.queue.length >= 4) toast('The queue is full.');
        else toast('No room: you are at your population limit.');
        updateHud(true);
      };
      roster.appendChild(b);
    }
    sheet.querySelector('#sheetClose').onclick = closeSheet;
    sheet.classList.add('show');
    renderSites();
    updateRecruit();
  }

  function renderSites() {
    const game = app.game, box = document.querySelector('#sites');
    if (!box) return;
    const sites = DG.supplySites(game, app.me);
    box.dataset.n = sites.length;
    if (sites.length < 2) { box.innerHTML = ''; return; }
    const current = sites.some((s) => s.id === game.teams[app.me].spawnAt) ? game.teams[app.me].spawnAt : 0;
    let n = 0;
    chips(box, sites.map((s) => [s.id, s.hq ? 'Arrive at base' : `${DG.STRUCTURES[s.type].name} ${++n}`]), current, (v) => {
      DG.order(game, app.me, { type: 'spawnAt', id: v });
      renderSites();
    });
  }

  function updateRecruit() {
    const game = app.game, T = game.teams[app.me];
    const used = DG.popUsed(game, app.me), cap = DG.popCap(game, app.me);
    for (const b of document.querySelectorAll('#roster .unit')) {
      const u = DG.UNITS[b.dataset.key];
      b.classList.toggle('off', T.req < u.cost || used + u.pop > cap);
    }
    const box = document.querySelector('#sites');
    if (box && +box.dataset.n !== DG.supplySites(game, app.me).length) renderSites();
  }

  function showUnitInfo(s) {
    const def = s.def, f = DG.FACTIONS[app.game.teams[s.team].faction];
    app.sheet = 'info';
    const weapons = [...new Set(def.men.concat(def.extra || []).join('+').split('+'))].map((k) => DG.WEAPONS[k]);
    const sheet = $('sheet');
    sheet.innerHTML = `<header><b>${esc(def.name)}</b><button id="sheetClose">✕</button></header>
      <p><img alt="" src="${iconURL(def.role, f.color)}"> ${esc(def.desc)}</p>
      <p>${esc(f.name)} · ${def.vehicle ? 'vehicle' : DG.aliveMen(s) + ' of ' + DG.fullSize(s) + ' soldiers'}${s.vet ? ' · veteran ' + '★'.repeat(s.vet) : ''}</p>
      <table><tr><th>Weapon</th><th>Range</th><th>Good against</th></tr>${weapons.map((w) => `<tr><td>${esc(w.name)}</td><td>${w.range * 2} m</td><td>${w.atOnly ? 'armour, buildings' : w.flame ? 'trenches, buildings' : w.indirect ? 'dug-in troops' : w.blast ? 'clusters' : w.ap >= 1 ? 'infantry, light armour' : 'infantry'}</td></tr>`).join('')}</table>`;
    sheet.querySelector('#sheetClose').onclick = closeSheet;
    sheet.classList.add('show');
  }

  // ---------------------------------------------------------------- match events
  function handleEvents(events) {
    const game = app.game;
    R.consume(events);
    for (const e of events) {
      const near = e.x === undefined ? 1 : Math.max(0, 1 - Math.hypot(e.x - R.cam.x, e.y - R.cam.y) / 30) * Math.min(1, R.cam.zoom / 16 + 0.35);
      if (e.type === 'shot') { if (R.visibleAt(e.x, e.y) || R.visibleAt(e.x1, e.y1)) audio.play(e.snd, near * 0.8); }
      else if (e.type === 'launch') audio.play(e.snd, near);
      else if (e.type === 'boom') audio.play('boom', near);
      else if (e.type === 'flame') audio.play('fire', near * 0.6);
      else if (e.type === 'collapse') audio.play('boom', near);
      else if (e.type === 'deployed' && e.team === app.me) audio.play('deploy', 0.8);
      else if (e.type === 'broke' && e.team === app.me) { toast('A squad has broken and is falling back!'); audio.play('alert', 0.8); }
      else if (e.type === 'surrender' && e.team === app.me) toast('Your soldiers are surrendering!');
      else if (e.type === 'point') {
        const name = game.points[e.id].name;
        if (e.owner === app.me) { toast(`${name} captured.`); audio.play('point'); }
        else if (e.owner < 0 && e.by !== app.me) toast(`We are losing ${name}!`);
      } else if (e.type === 'built' && e.team === app.me) toast(`${DG.STRUCTURES[e.what].name} ready.`);
      else if (e.type === 'support' && e.team !== app.me) { toast(`Incoming ${DG.FACTIONS[game.teams[e.team].faction].support.name}!`, 3000); audio.play('alert'); }
      else if (e.type === 'over') setTimeout(showResult, 1400);
    }
    events.length = 0;
  }

  function showResult() {
    const game = app.game;
    if (!game || !game.over) return;
    const won = game.winner === app.me;
    const rec = store.get('record', { won: 0, lost: 0 });
    if (game.winner >= 0) { won ? rec.won++ : rec.lost++; store.set('record', rec); }
    $('resultTitle').textContent = game.winner < 0 ? 'Stalemate' : won ? 'Victory' : 'Defeat';
    $('resultTitle').style.color = game.winner < 0 ? '#ddd' : won ? '#8cf07a' : '#ff6a5d';
    const m = game.teams[app.me].stats, e = game.teams[1 - app.me].stats;
    const best = mySquads().sort((a, b) => b.kills - a.kills)[0];
    const rows = [['Enemy soldiers put down', m.killed, e.killed], ['Soldiers lost', m.lost, e.lost], ['Squads recruited', m.recruited, e.recruited], ['Requisition spent', m.spent, e.spent]];
    $('resultBody').innerHTML = `<p>${game.reason === 'time' ? 'Time ran out.' : won ? 'The enemy’s will to fight is gone.' : 'Your army’s will to fight is gone.'} The battle lasted ${Math.floor(game.time / 60)}:${String(Math.floor(game.time % 60)).padStart(2, '0')}.</p>
      <table><tr><th></th><th>You</th><th>Enemy</th></tr>${rows.map((r) => `<tr><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td></tr>`).join('')}</table>
      ${best && best.kills ? `<p>Best squad: <b>${esc(best.def.name)}</b> with ${best.kills}.</p>` : ''}`;
    closeSheet();
    screen('result');
  }

  // ---------------------------------------------------------------- loop
  // If the phone cannot keep up, draw fewer pixels.
  let slowFor = 0, average = 16;
  function adaptResolution(dt) {
    average += (dt * 1000 - average) * 0.05;
    slowFor = average > 27 ? slowFor + dt : 0;
    if (slowFor > 3 && Math.min(R.dprCap, window.devicePixelRatio || 1) > 1) {
      R.dprCap = Math.max(1, Math.min(R.dprCap, window.devicePixelRatio || 1) - 0.25);
      R.resize();
      slowFor = 0; average = 16;
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - (app.last || now)) / 1000);
    app.last = now;
    const game = app.game;
    if (!game) return;
    adaptResolution(dt);
    if (!app.paused && !game.over) {
      app.acc += dt * app.speed;
      let n = 0;
      while (app.acc >= DG.RULES.dt && n++ < 8) {
        for (const s of game.squads) for (const m of s.men) { m.px = m.x; m.py = m.y; }
        if (app.ai) DG.updateAI(game, app.ai);
        DG.step(game);
        app.acc -= DG.RULES.dt;
      }
      if (n >= 8) app.acc = 0;
    }
    if (app.tutorial && app.tutorial.update(app)) { audio.play('point'); showLesson(); }
    handleEvents(game.events);
    // Selected squads that died drop out of the selection.
    for (const id of app.view.selected) {
      const s = DG.squadById(game, id);
      if (!s || !DG.aliveMen(s)) app.view.selected.delete(id);
    }
    R.draw(app.view, app.paused ? 0 : dt, app.paused ? 1 : Math.min(1, app.acc / DG.RULES.dt));
    app.hudTimer -= dt;
    if (app.hudTimer <= 0) {
      app.hudTimer = 0.2;
      updateHud();
      R.drawMinimap($('minimap'));
    }
  }

  function layout() {
    R.insets.top = $('top').offsetHeight || 60;
    R.insets.bottom = window.innerHeight < 520 && window.innerWidth > window.innerHeight ? 100 : 150;
    R.resize();
  }

  function setPaused(p) {
    app.paused = p;
    $('pauseBtn').textContent = p ? '▶' : '❚❚';
    $('pausedTag').classList.toggle('show', p);
  }

  function init() {
    audio = DG.createAudio();
    audio.muted = store.get('muted', false);
    R = DG.createRenderer($('field'), $('fog'));
    DG.createInput($('field'), R, handlers);
    window.addEventListener('resize', layout);
    window.addEventListener('orientationchange', () => setTimeout(layout, 250));

    $('start').onclick = () => { audio.unlock(); audio.play('deploy'); startMatch(); };
    $('howto').onclick = () => { audio.unlock(); screen('help'); };
    $('helpBack').onclick = () => screen(app.game && !app.game.over ? 'pausemenu' : 'menu');
    $('pauseBtn').onclick = () => { setPaused(!app.paused); };
    $('speed').onclick = () => {
      app.speed = app.speed === 1 ? 2 : app.speed === 2 ? 0.5 : 1;
      $('speed').textContent = app.speed === 0.5 ? '½×' : app.speed + '×';
    };
    $('menuBtn').onclick = () => { setPaused(true); screen('pausemenu'); $('mute').textContent = audio.muted ? 'Sound: off' : 'Sound: on'; };
    $('resume').onclick = () => { setPaused(false); screen(null); };
    $('mute').onclick = () => { audio.muted = !audio.muted; store.set('muted', audio.muted); $('mute').textContent = audio.muted ? 'Sound: off' : 'Sound: on'; };
    $('pauseHelp').onclick = () => screen('help');
    $('quit').onclick = () => { if (app.tutorial) return leaveTutorial(); app.game = null; screen('menu'); renderMenu(); };
    $('tutorialStart').onclick = () => { audio.unlock(); audio.play('deploy'); startTutorial(); };
    $('lessonSkip').onclick = leaveTutorial;
    $('lessonNext').onclick = () => {
      audio.play('click');
      if (app.tutorial.steps[app.tutorial.step].last) return leaveTutorial();
      app.tutorial.advance();
      showLesson();
    };
    $('again').onclick = () => startMatch();
    $('toMenu').onclick = () => { app.game = null; screen('menu'); renderMenu(); };
    $('recruit').onclick = () => { audio.unlock(); audio.play('click'); openRecruit(); };
    $('support').onclick = () => {
      audio.unlock();
      const T = app.game.teams[app.me], sp = DG.FACTIONS[T.faction].support;
      if (T.supportCd > 0) return toast(`${sp.name} is ready in ${Math.ceil(T.supportCd)}s.`);
      if (T.req < sp.cost) return toast(`${sp.name} needs ${sp.cost} requisition.`);
      startTargeting({ kind: 'support' }, `Tap the target for ${sp.name}`);
    };
    $('selectAll').onclick = () => {
      audio.unlock(); audio.play('click');
      // Everyone who fights in the line; builders, medics and guns stay put.
      select(mySquads().filter((s) => !s.def.builds && !s.def.medic && s.def.role !== 'arty').map((s) => s.id));
    };
    $('bannerCancel').onclick = () => { app.targeting = null; $('banner').classList.remove('show'); };
    const mm = $('minimap');
    const jump = (e) => {
      if (!app.game) return;
      const r = mm.getBoundingClientRect();
      R.cam.x = (e.clientX - r.left) / r.width * app.game.map.w;
      R.cam.y = (e.clientY - r.top) / r.height * app.game.map.h;
      R.clampCamera();
    };
    mm.addEventListener('pointerdown', (e) => { mm.setPointerCapture(e.pointerId); jump(e); });
    mm.addEventListener('pointermove', (e) => { if (e.buttons) jump(e); });

    document.addEventListener('visibilitychange', () => { if (document.hidden && app.game && !app.game.over) setPaused(true); });
    document.addEventListener('keydown', (e) => {
      if (!app.game) return;
      if (e.key === ' ') { e.preventDefault(); setPaused(!app.paused); }
      if (e.key === 'Escape') { select([]); app.targeting = null; $('banner').classList.remove('show'); }
    });

    renderMenu();
    screen('menu');
    R.resize();
    requestAnimationFrame(frame);
  }

  DG.app = app;
  Object.defineProperty(app, 'renderer', { get: () => R });
  DG.ui = { init, startMatch, startTutorial, select, setup };
  if (typeof document !== 'undefined') init();
})(typeof globalThis.DG === 'object' ? globalThis.DG : (globalThis.DG = {}));
