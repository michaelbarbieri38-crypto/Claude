// Screens and input. The rules live in engine.js; this only shows them.
(function () {
  const { data: D, engine: E, art: A, audio, save } = window.CD;
  const $ = s => document.querySelector(s);
  const app = $('#app'), layer = $('#layer');
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = n => (n < 0 ? '−$' : '$') + Math.round(Math.abs(n)).toLocaleString('en-US');
  const short = n => (Math.abs(n) >= 1e6 ? (n < 0 ? '−' : '') + '$' + (Math.abs(n) / 1e6).toFixed(2) + 'M' : money(n));
  const pct = (x, d = 1) => (x >= 0.0005 ? '+' : x <= -0.0005 ? '−' : '') + Math.abs(x * 100).toFixed(d) + '%';
  const cls = x => (x >= 0.0005 ? 'up' : x <= -0.0005 ? 'down' : 'dim');
  const price = n => '$' + n.toFixed(2);

  let S = null;               // the career being played
  let tab = 'desk';
  let sheet = null;           // { type, id, ... }
  let draft = null;           // unsaved mix for the open client, id -> whole percent
  let titleMode = 'main';
  let marketSort = 'sector';
  const prefs = Object.assign({ sfx: true, music: true, quick: false }, save.prefs());
  audio.prefs.sfx = prefs.sfx;
  audio.prefs.music = prefs.music;

  const persist = () => { if (S) save.store(S); };

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }

  // ------------------------------------------------------------------ title
  function titleScreen() {
    const saved = save.local();
    const has = saved && E.valid(saved.state);
    let body = '';
    if (titleMode === 'new') {
      body = `
        <h2>Open your desk</h2>
        <div><label for="firm">Name on the door</label><input type="text" id="firm" maxlength="24" value="Corner Desk" autocomplete="off"></div>
        <div><label>How forgiving is the city?</label>
          <div class="seg" id="diff">
            <button data-act="diff" data-arg="easy" aria-pressed="false">Gentle</button>
            <button data-act="diff" data-arg="normal" aria-pressed="true">Fair</button>
            <button data-act="diff" data-arg="hard" aria-pressed="false">Cutthroat</button>
          </div>
          <p class="small dim" id="diff-note" style="margin-top:6px">${DIFF.normal}</p>
        </div>
        <button class="ring" data-act="start">${A.icon('bell')} Start week 1</button>
        ${has ? '<p class="small down">Starting over replaces your saved career.</p>' : ''}
        <button class="btn" data-act="title" data-arg="main">Back</button>`;
    } else {
      body = `
        <h1>Corner<br>Desk</h1>
        <p class="dim">Manage other people’s money in Harbor Vale. Keep their nerves, meet their goals, and grow one desk into a legend.</p>
        ${has ? `<button class="ring" data-act="continue">Continue week ${saved.state.week}</button>
          <p class="small dim center">${esc(saved.state.firm)}, ${esc(E.rankOf(saved.state.rep).name)}</p>` : ''}
        <button class="${has ? 'btn' : 'ring'}" data-act="title" data-arg="new">New career</button>
        <div class="grid2">
          <button class="btn" data-act="help">How to play</button>
          <button class="btn" data-act="settings">Settings</button>
        </div>
        <p class="small dim center">Every company, person and price here is made up. Nothing in this game is financial advice.</p>`;
    }
    app.innerHTML = `<div class="title">${A.skyline(has ? saved.state.regime : 'fair')}<div class="body">${body}</div></div>`;
  }
  const DIFF = {
    easy: 'Smaller goals, lower rent, patient clients.',
    normal: 'A real challenge that rewards reading the wire.',
    hard: 'Big goals, high rent, less cash to start. Bankruptcy is on the table.'
  };
  let difficulty = 'normal';

  // ------------------------------------------------------------------ frame
  function header() {
    const r = E.rankOf(S.rep);
    const next = D.RANKS.find(x => x.rep > S.rep);
    const into = next ? (S.rep - r.rep) / (next.rep - r.rep) : 1;
    const reg = E.REGIMES[S.regime].name;
    const fore = S.upgrades.storm ? ` · next: <b>${E.REGIMES[S.nextRegime].name}</b>` : '';
    return `<header class="top">
      <div class="week">Week ${S.week}</div>
      <div class="rank"><div class="row between"><span>${esc(r.name)}</span><span class="num">${S.rep}${next ? '/' + next.rep : ''} rep</span></div><div class="bar"><i style="width:${into * 100}%"></i></div></div>
      <div class="money num ${S.cash < 0 ? 'down' : ''}">${short(S.cash)}</div>
      <div class="weather"><span>Last week: <b>${reg}</b>${fore}</span><span>Rent ${money(E.rent(S))}/wk · managing <b class="num">${short(E.aum(S))}</b></span></div>
    </header>`;
  }

  function footer() {
    const prospectsDot = !S.clients.length;
    const officeDot = D.UPGRADES.some(u => !S.upgrades[u.id] && (!u.needs || S.upgrades[u.needs]) && S.cash >= u.cost + 200);
    const b = (id, label, icon, dot) => `<button data-act="tab" data-arg="${id}" ${tab === id ? 'aria-current="page"' : ''}>${A.icon(icon)}${label}${dot ? '<span class="dot"></span>' : ''}</button>`;
    return `<footer>
      <button class="ring" data-act="bell" ${S.over || !S.clients.length ? 'disabled' : ''}>${A.icon('bell')} ${S.over ? 'Desk closed' : S.clients.length ? 'Ring the bell' : 'Sign a client first'}</button>
      <nav>${b('desk', 'Desk', 'desk', prospectsDot)}${b('market', 'Market', 'market')}${b('office', 'Office', 'office', officeDot)}${b('book', 'Ledger', 'book')}</nav>
    </footer>`;
  }

  function render() {
    if (!S) { titleScreen(); return; }
    const old = app.querySelector('main');
    const scroll = old && old.dataset.tab === tab ? old.scrollTop : 0;
    const view = { desk: deskView, market: marketView, office: officeView, book: bookView }[tab]();
    app.innerHTML = `${header()}<main data-tab="${tab}">${view}</main>${footer()}`;
    app.querySelector('main').scrollTop = scroll;
  }

  // ------------------------------------------------------------------ desk
  function hint() {
    if (S.over) return '';
    if (!S.clients.length) return 'Your desk is empty. Tap someone in the waiting room and sign them.';
    const idle = S.clients.find(c => !Object.keys(c.hold).length);
    if (idle) return `${esc(idle.name)}’s money is still cash. Open the file and invest it.`;
    if (S.week <= 2) return 'Rumors move prices. Check them below, adjust a portfolio if you like, then ring the bell.';
    if (S.week <= 5 && S.clients.length < E.slots(S) && S.prospects.length) return 'You have a free chair. More clients means more fees.';
    if (S.cash < 0) return `You are in debt. Earn your way out within ${6 - S.debtWeeks} weeks or the desk closes.`;
    return '';
  }

  function rumorSlip(ru) {
    const c = E.company(ru.cid);
    const holders = S.clients.filter(cl => cl.hold[ru.cid] > 1).map(cl => cl.name.split(' ')[0]);
    const odds = S.upgrades.analyst ? `<span class="odds">Analyst: ${Math.round(ru.p * 100)}% true</span>` : `<span>${esc(ru.source)}</span>`;
    return `<button class="slip" data-act="company" data-arg="${ru.cid}">
      <div class="src">${odds}<span>${ru.dir > 0 ? '▲ would lift' : '▼ would sink'} ${ru.cid}</span></div>
      <p>${esc(ru.text)}</p>
      ${holders.length ? `<div class="src"><span>Held by ${esc(holders.join(', '))}</span></div>` : ''}
    </button>`;
  }

  function goalBar(cl) {
    const gain = E.value(cl) / cl.start - 1;
    return { gain, fill: Math.max(0, Math.min(1, gain / cl.goal)) };
  }

  function clientCard(cl) {
    const g = goalBar(cl);
    const probs = E.problems(cl);
    return `<button class="card" data-act="client" data-arg="${cl.cid}">
      <div class="row">${A.portrait(cl.key, cl.mood)}
        <div class="grow"><h3>${esc(cl.name)}</h3><div class="small dim">${cl.left} week${cl.left === 1 ? '' : 's'} left · wants ${pct(cl.goal)}</div></div>
        <div style="text-align:right"><div class="client-val num">${short(E.value(cl))}</div><div class="num small ${cls(g.gain)}">${pct(g.gain)}</div></div>
      </div>
      <div class="meters">
        <span>Goal</span><div class="bar"><i class="${g.fill >= 1 ? 'up' : ''}" style="width:${g.fill * 100}%"></i></div><span class="num">${Math.round(g.fill * 100)}%</span>
        <span>Trust</span><div class="bar"><i class="${cl.trust < 30 ? 'down' : 'up'}" style="width:${cl.trust}%"></i></div><span class="num">${Math.round(cl.trust)}</span>
      </div>
      <div class="say">${esc(cl.say)}</div>
      ${probs.length ? `<div class="chips" style="margin-top:8px">${probs.slice(0, 2).map(p => `<span class="chip ${p.kind === 'ban' ? 'bad' : 'warn'}">${esc(p.text)}</span>`).join('')}</div>` : ''}
    </button>`;
  }

  const riskWord = r => ['', 'Very careful', 'Careful', 'Balanced', 'Bold', 'Daring'][r];
  const banChips = ban => ban.map(t => `<span class="chip bad">No ${D.TAGS[t]}</span>`).join('');

  function prospectCard(p) {
    return `<button class="card" data-act="prospect" data-arg="${p.pid}">
      <div class="row">${A.portrait(p.key)}
        <div class="grow"><h3>${esc(p.name)}</h3><div class="small dim">To fund ${esc(p.want)}</div>
          <div class="chips" style="margin-top:4px"><span class="chip">${riskWord(p.risk)}</span><span class="chip num">${pct(p.goal)} in ${p.weeks} wks</span></div></div>
        <div class="client-val num">${short(p.money)}</div>
      </div></button>`;
  }

  function deskView() {
    const h = hint();
    const free = E.slots(S) - S.clients.length;
    return `
      ${S.over ? `<div class="card center stack"><h2>Desk closed</h2><p>${esc(S.over.reason)}</p><button class="btn primary" data-act="newcareer">Start a new career</button></div>` : ''}
      ${h ? `<div class="hint">${h}</div>` : ''}
      <div class="section-title"><h3>This week’s wire</h3><span>rumors settle at the bell</span></div>
      <div class="stack">${S.rumors.map(rumorSlip).join('')}</div>
      <div class="section-title"><h3>Your clients</h3><span>${S.clients.length} of ${E.slots(S)} chairs</span></div>
      <div class="stack">${S.clients.map(clientCard).join('') || '<div class="card dim">Nobody yet.</div>'}</div>
      <div class="section-title"><h3>Waiting room</h3><span>${free > 0 ? `${free} chair${free === 1 ? '' : 's'} free` : 'no free chair'}</span></div>
      <div class="stack">${S.prospects.map(prospectCard).join('') || '<div class="card dim">Nobody is waiting. Come back after the bell.</div>'}</div>`;
  }

  // ------------------------------------------------------------------ market
  const weekChange = id => { const h = S.stocks[id].hist; return h.length > 1 ? h[h.length - 1] / h[h.length - 2] - 1 : 0; };
  const monthChange = id => { const h = S.stocks[id].hist; return h.length > 4 ? h[h.length - 1] / h[h.length - 5] - 1 : 0; };
  const earningsIn = id => (S.calendar[id] === undefined ? null : S.calendar[id] - S.week);

  function badges(id) {
    const out = [];
    const c = E.company(id);
    if (c && S.rumors.some(r => r.cid === id)) out.push('<span class="chip warn">Rumor</span>');
    const e = earningsIn(id);
    if (e === 0) out.push('<span class="chip warn">Reports this week</span>');
    else if (e > 0 && e <= 2) out.push(`<span class="chip">Reports in ${e}w</span>`);
    if (S.upgrades.terminal && c) {
      const v = E.valuation(S, id);
      if (v !== 'fair') out.push(`<span class="chip ${v === 'cheap' ? 'good' : 'bad'}">${v === 'cheap' ? 'Cheap' : 'Dear'}</span>`);
    }
    if (c && c.tags) out.push(...c.tags.map(t => `<span class="chip">${D.TAGS[t]}</span>`));
    return out.join('');
  }

  function assetRow(a, act, arg) {
    const st = S.stocks[a.id], ch = weekChange(a.id);
    const b = badges(a.id);
    return `<button class="card" data-act="${act}" data-arg="${arg || a.id}">
      <div class="row">${A.logo(a.id)}
        <div class="grow"><div><b>${esc(a.name)}</b></div><div class="small dim">${a.id} · ${D.SECTORS[a.sector] || (a.sector === 'bond' ? 'Bonds' : 'Fund')}${a.div ? ` · pays ${(a.div * 100).toFixed(1)}%` : ''}</div></div>
        ${A.spark(st.hist.slice(-13), 58, 26)}
        <div style="text-align:right;min-width:68px"><div class="num">${price(st.price)}</div><div class="num small ${cls(ch)}">${pct(ch)}</div></div>
      </div>${b ? `<div class="chips" style="margin-top:6px">${b}</div>` : ''}</button>`;
  }

  function marketView() {
    const list = D.COMPANIES.slice();
    if (marketSort === 'movers') list.sort((a, b) => weekChange(b.id) - weekChange(a.id));
    else if (marketSort === 'yield') list.sort((a, b) => b.div - a.div);
    else list.sort((a, b) => a.sector.localeCompare(b.sector));
    const seg = (k, l) => `<button data-act="sort" data-arg="${k}" aria-pressed="${marketSort === k}">${l}</button>`;
    return `
      <div class="section-title"><h3>Funds</h3><span>spread the risk</span></div>
      <div class="stack">${D.FUNDS.map(f => assetRow(f, 'company')).join('')}</div>
      <div class="section-title"><h3>Harbor Exchange</h3><span>13-week lines</span></div>
      <div class="seg" style="margin-bottom:10px">${seg('sector', 'By trade')}${seg('movers', 'Movers')}${seg('yield', 'Dividends')}</div>
      <div class="stack">${list.map(c => assetRow(c, 'company')).join('')}</div>`;
  }

  // ------------------------------------------------------------------ office
  function officeView() {
    const items = D.UPGRADES.map(u => {
      const owned = S.upgrades[u.id];
      const locked = u.needs && !S.upgrades[u.needs];
      if (locked) return '';
      return `<div class="card row">
        <div class="grow"><b>${esc(u.name)}</b><div class="small dim">${esc(u.text)}</div></div>
        ${owned ? '<span class="chip good">Yours</span>' : `<button class="btn sm ${S.cash >= u.cost ? 'primary' : ''}" data-act="buy" data-arg="${u.id}" ${S.cash >= u.cost && !S.over ? '' : 'disabled'}>${money(u.cost)}</button>`}
      </div>`;
    }).join('');
    return `${A.office(S.upgrades)}
      <p class="small dim" style="margin:8px 2px">You earn 0.1% of everything you manage each week, plus a bonus when a contract closes well. Bigger desks cost more rent.</p>
      <div class="section-title"><h3>Improve the desk</h3><span class="num">${money(S.cash)} to spend</span></div>
      <div class="stack">${items}</div>`;
  }

  // ------------------------------------------------------------------ ledger
  function bookView() {
    const st = S.stats;
    const rate = st.contracts ? Math.round((100 * st.met) / st.contracts) : 0;
    const got = Object.keys(S.achievements).length;
    return `
      <div class="grid2">
        <div class="stat"><span>Fees and bonuses earned</span><b class="num">${short(st.earned)}</b></div>
        <div class="stat"><span>Contracts finished</span><b class="num">${st.contracts}</b></div>
        <div class="stat"><span>Goals met</span><b class="num">${rate}%</b></div>
        <div class="stat"><span>Clients who walked</span><b class="num">${st.lost}</b></div>
      </div>
      <div class="section-title"><h3>Your cash</h3><span>${S.firmHistory.length} weeks</span></div>
      <div class="card">${A.chart([900].concat(S.firmHistory), { fmt: money, h: 110 })}</div>
      <div class="section-title"><h3>Awards</h3><span>${got} of ${D.ACHIEVEMENTS.length}</span></div>
      <div class="stack">${D.ACHIEVEMENTS.map(a => `<div class="card row" style="${S.achievements[a.id] ? '' : 'opacity:.55'}"><span class="gold" style="font-size:22px">${S.achievements[a.id] ? '★' : '☆'}</span><div class="grow"><b>${a.name}</b><div class="small dim">${a.text}</div></div></div>`).join('')}</div>
      <div class="section-title"><h3>Diary</h3></div>
      <div class="card">${S.journal.length ? S.journal.map(j => `<div class="headline small"><span class="dim num">W${j.week}</span><span class="grow">${esc(j.text)}</span></div>`).join('') : '<span class="dim">Nothing written yet.</span>'}</div>
      <div class="grid2" style="margin-top:14px">
        <button class="btn" data-act="help">How to play</button>
        <button class="btn" data-act="settings">Settings</button>
      </div>`;
  }

  // ------------------------------------------------------------------ sheets
  function sheetShell(head, body, foot, fresh) {
    return `<div class="sheet-wrap" data-act="backdrop"><div class="sheet ${fresh ? 'enter' : ''}" role="dialog" aria-modal="true">
      <div class="sheet-head">${head}<button class="close" data-act="close" aria-label="Close">×</button></div>
      <div class="sheet-body">${body}</div>
      ${foot ? `<div class="sheet-foot">${foot}</div>` : ''}
    </div></div>`;
  }

  function openSheet(s) {
    sheet = s;
    draft = null;
    renderSheet(true);
  }
  function closeSheet() {
    if (sheet && sheet.back) { const b = sheet.back; sheet = b.sheet; draft = b.draft; renderSheet(); return; }
    sheet = null; draft = null;
    renderSheet();
    render();
  }

  function renderSheet(fresh) {
    if (!sheet) { layer.innerHTML = ''; return; }
    const old = layer.querySelector('.sheet-body');
    const scroll = old && !fresh ? old.scrollTop : 0;
    const make = { client: clientSheet, company: companySheet, picker: pickerSheet, prospect: prospectSheet, request: requestSheet, help: helpSheet, settings: settingsSheet, newer: newerSheet }[sheet.type];
    const html = make(fresh);
    if (!html) { sheet = null; layer.innerHTML = ''; return; }
    layer.innerHTML = html;
    const body = layer.querySelector('.sheet-body');
    if (body) body.scrollTop = scroll;
  }

  const clientBy = cid => S.clients.find(c => c.cid === cid);
  const toPct = cl => {
    const w = E.weights(cl), out = {};
    for (const id in w) if (w[id] >= 0.005) out[id] = Math.round(w[id] * 100);
    let extra = Object.values(out).reduce((a, b) => a + b, 0) - 100;
    for (const id in out) { if (extra <= 0) break; out[id]--; extra--; }
    return out;
  };
  const fracs = d => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v / 100]));
  const invested = () => Object.values(draft).reduce((a, b) => a + b, 0);
  const changed = cl => {
    if (!draft) return false;
    const now = toPct(cl);
    const ids = new Set([...Object.keys(now), ...Object.keys(draft)]);
    for (const id of ids) if ((now[id] || 0) !== (draft[id] || 0)) return true;
    return false;
  };
  function tradeCost(cl) {
    const v = E.value(cl);
    let t = 0;
    for (const id of new Set([...Object.keys(cl.hold), ...Object.keys(draft)])) t += Math.abs(((draft[id] || 0) / 100) * v - (cl.hold[id] || 0));
    return t * E.feeRate(S);
  }

  function riskPanel(cl) {
    const w = fracs(draft);
    const scale = E.RISK_SCALE, [lo, hi] = E.COMFORT[cl.risk];
    const at = Math.min(1, E.riskOf(w) / scale);
    const probs = E.problems(cl, w);
    return `<div class="small row between"><b>Risk</b><span class="dim">green is where ${esc(cl.name.split(' ')[0])} is comfortable</span></div>
      <div class="meter"><div class="zone" style="left:${(lo / scale) * 100}%;width:${(Math.min(hi, scale) - lo) / scale * 100}%"></div><div class="pin" style="left:${at * 100}%"></div></div>
      <div class="split"><span>Sleepy</span><span>Wild</span></div>
      <div class="chips" style="margin-top:8px">${probs.length ? probs.map(p => `<span class="chip ${p.kind === 'ban' ? 'bad' : 'warn'}">${esc(p.text)}</span>`).join('') : '<span class="chip good">Suits them</span>'}</div>`;
  }

  function allocRow(id, cl) {
    const a = E.asset(id), v = (E.value(cl) * draft[id]) / 100, ch = weekChange(id);
    return `<div class="alloc">${A.logo(id)}
      <button class="grow" data-act="peek" data-arg="${id}" style="text-align:left"><b>${esc(a.name)}</b><div class="small dim num"><span data-amt="${id}">${money(v)}</span> · <span class="${cls(ch)}">${pct(ch)}</span></div></button>
      <div class="pct num" data-pct="${id}">${draft[id]}%</div>
      <div class="ctl">
        <button data-act="nudge" data-arg="${id}:-5" aria-label="Sell 5 percent">−</button>
        <input type="range" min="0" max="100" step="1" value="${draft[id]}" data-slide="${id}" id="slide-${id}" aria-label="${esc(a.name)} share">
        <button data-act="nudge" data-arg="${id}:5" aria-label="Buy 5 percent">+</button>
      </div></div>`;
  }

  function mixFooter(cl) {
    if (changed(cl)) {
      return `<button class="btn" data-act="revert">Undo</button><button class="btn primary grow" data-act="apply">Place trades · fee ${money(tradeCost(cl))}</button>`;
    }
    return '<button class="btn grow" data-act="close">Done</button>';
  }

  function clientSheet(fresh) {
    const cl = clientBy(sheet.id);
    if (!cl) return null;
    if (!draft) draft = toPct(cl);
    const g = goalBar(cl);
    const ids = Object.keys(draft);
    const head = `${A.portrait(cl.key, cl.mood)}<div class="grow"><h2>${esc(cl.name)}</h2><div class="small dim">For ${esc(cl.want)}</div></div>`;
    const body = `
      <div class="chips"><span class="chip">${riskWord(cl.risk)}</span><span class="chip">Max drop ${Math.round(cl.maxDrop * 100)}%</span><span class="chip">${cl.left} weeks left</span>${banChips(cl.ban)}</div>
      <div class="grid2" style="margin:10px 0">
        <div class="stat"><span>Now</span><b class="num">${money(E.value(cl))}</b></div>
        <div class="stat"><span>Goal</span><b class="num">${money(cl.start * (1 + cl.goal))}</b></div>
        <div class="stat"><span>Gain so far</span><b class="num ${cls(g.gain)}">${pct(g.gain)}</b></div>
        <div class="stat"><span>Worst fall</span><b class="num ${cl.worstDrop > cl.maxDrop ? 'down' : ''}">${(cl.worstDrop * 100).toFixed(1)}%</b></div>
      </div>
      <div class="card">${A.chart(cl.hist, { goal: cl.start * (1 + cl.goal), floor: cl.peak * (1 - cl.maxDrop), span: cl.weeks + 1, fmt: money, h: 110 })}</div>
      <div class="section-title"><h3>Portfolio</h3><span>cash <b class="num" id="cashpct">${100 - invested()}%</b></span></div>
      <div id="riskpanel">${riskPanel(cl)}</div>
      <div>${ids.map(id => allocRow(id, cl)).join('') || '<p class="dim" style="padding:10px 0">All cash. Add a holding or start from a suggested mix.</p>'}</div>
      <div class="stack" style="margin-top:12px">
        <button class="btn block" data-act="picker">+ Add a holding</button>
        <div class="grid2">
          <button class="btn sm" data-act="preset">Suggested mix</button>
          <button class="btn sm" data-act="allcash">Sell it all</button>
        </div>
      </div>`;
    return sheetShell(head, body, mixFooter(cl), fresh);
  }

  // Slider drags update in place so the thumb stays under the finger.
  function refreshDraft() {
    const cl = clientBy(sheet.id);
    for (const id in draft) {
      const p = layer.querySelector(`[data-pct="${id}"]`);
      if (p) p.textContent = draft[id] + '%';
      const m = layer.querySelector(`[data-amt="${id}"]`);
      if (m) m.textContent = money((E.value(cl) * draft[id]) / 100);
    }
    const c = layer.querySelector('#cashpct');
    if (c) c.textContent = 100 - invested() + '%';
    const r = layer.querySelector('#riskpanel');
    if (r) r.innerHTML = riskPanel(cl);
    const f = layer.querySelector('.sheet-foot');
    if (f) f.innerHTML = mixFooter(cl);
  }

  function setShare(id, v) {
    const others = invested() - (draft[id] || 0);
    draft[id] = Math.max(0, Math.min(100 - others, Math.round(v)));
    return draft[id];
  }

  function pickerSheet(fresh) {
    const cl = clientBy(sheet.id);
    const held = new Set(Object.keys(draft));
    const all = D.FUNDS.concat(D.COMPANIES).filter(a => !held.has(a.id));
    const banned = a => (a.tags || []).some(t => cl.ban.includes(t));
    all.sort((a, b) => banned(a) - banned(b));
    const head = `<div class="grow"><h2>Add a holding</h2><div class="small dim">for ${esc(cl.name)}</div></div>`;
    const body = `<div class="stack">${all.map(a => `<div style="${banned(a) ? 'opacity:.5' : ''}">${assetRow(a, 'pick')}${banned(a) ? '<div class="small down">Against their rules</div>' : ''}</div>`).join('')}</div>`;
    return sheetShell(head, body, '', fresh);
  }

  function companySheet(fresh) {
    const id = sheet.id, a = E.asset(id), st = S.stocks[id];
    const c = E.company(id);
    const head = `${A.logo(id)}<div class="grow"><h2>${esc(a.name)}</h2><div class="small dim">${id} · ${D.SECTORS[a.sector] || (a.sector === 'bond' ? 'Bonds' : 'Fund')}</div></div>`;
    const y = st.hist.length > 52 ? st.price / st.hist[0] - 1 : st.price / st.hist[0] - 1;
    const rumor = S.rumors.find(r => r.cid === id);
    const holders = S.clients.filter(cl => cl.hold[id] > 1);
    const facts = [
      ['Price', price(st.price)], ['Last week', `<span class="${cls(weekChange(id))}">${pct(weekChange(id))}</span>`],
      ['Last month', `<span class="${cls(monthChange(id))}">${pct(monthChange(id))}</span>`], [`${st.hist.length - 1} weeks`, `<span class="${cls(y)}">${pct(y)}</span>`],
      ['Dividend', a.div ? (a.div * 100).toFixed(1) + '% a year' : 'none']
    ];
    if (c) {
      facts.push(['Temper', c.vol >= 0.042 ? 'Jumpy' : c.vol >= 0.027 ? 'Lively' : 'Steady']);
      facts.push(['Market pull', c.beta >= 1.2 ? 'Strong' : c.beta <= 0.7 ? 'Weak' : 'Average']);
      const e = earningsIn(id);
      facts.push(['Earnings', e <= 0 ? 'this week' : `in ${e} weeks`]);
      if (S.upgrades.terminal) facts.push(['Ledger says', E.valuation(S, id)]);
    }
    const body = `
      <p class="dim">${esc(a.blurb)}</p>
      <div class="card" style="margin:10px 0">${A.chart(st.hist, { h: 150, fmt: price })}</div>
      ${rumor ? `<div class="stack" style="margin-bottom:12px">${rumorSlip(rumor)}</div>` : ''}
      <div class="grid2">${facts.map(([k, v]) => `<div class="stat"><span>${k}</span><b class="num">${v}</b></div>`).join('')}</div>
      <div class="section-title"><h3>Who holds it</h3></div>
      <div class="stack">${holders.map(cl => `<div class="row card"><span class="grow">${esc(cl.name)}</span><span class="num">${money(cl.hold[id])}</span></div>`).join('') || '<p class="dim">Nobody at your desk.</p>'}</div>
      ${!sheet.back && S.clients.length ? `<div class="section-title"><h3>Put it in a portfolio</h3></div><div class="stack">${S.clients.map(cl => `<button class="btn block" data-act="buyfor" data-arg="${cl.cid}">${esc(cl.name)}</button>`).join('')}</div>` : ''}`;
    return sheetShell(head, body, '', fresh);
  }

  function prospectSheet(fresh) {
    const p = S.prospects.find(x => x.pid === sheet.id);
    if (!p) return null;
    const full = S.clients.length >= E.slots(S);
    const head = `${A.portrait(p.key)}<div class="grow"><h2>${esc(p.name)}</h2><div class="small dim">To fund ${esc(p.want)}</div></div>`;
    const body = `
      <div class="say" style="margin:0 0 12px">${esc(p.hello)}</div>
      <div class="grid2">
        <div class="stat"><span>Brings</span><b class="num">${money(p.money)}</b></div>
        <div class="stat"><span>Your weekly fee</span><b class="num">${money(p.money * E.FEE)}</b></div>
        <div class="stat"><span>Goal</span><b class="num">${pct(p.goal)}</b></div>
        <div class="stat"><span>Deadline</span><b class="num">${p.weeks} weeks</b></div>
        <div class="stat"><span>Temperament</span><b>${riskWord(p.risk)}</b></div>
        <div class="stat"><span>Can stomach a fall of</span><b class="num">${Math.round(p.maxDrop * 100)}%</b></div>
      </div>
      <div class="chips" style="margin-top:10px">${banChips(p.ban) || '<span class="chip">No banned trades</span>'}<span class="chip">No single stock over ${Math.round(E.singleCap(p.risk) * 100)}%</span></div>
      ${full ? '<p class="small down" style="margin-top:10px">Every chair is taken. Finish a contract or add a desk in the Office.</p>' : ''}`;
    const foot = `<button class="btn" data-act="pass" data-arg="${p.pid}">Turn away</button><button class="btn primary grow" data-act="sign" data-arg="${p.pid}" ${full || S.over ? 'disabled' : ''}>Sign ${esc(p.name.split(' ')[0])}</button>`;
    return sheetShell(head, body, foot, fresh);
  }

  function requestSheet(fresh) {
    const q = S.request;
    if (!q) return null;
    const cl = clientBy(q.cid);
    if (!cl) return null;
    const head = `${A.portrait(cl.key)}<div class="grow"><h2>${esc(cl.name)}</h2><div class="small dim">is at the door</div></div>`;
    let body, yes, no;
    if (q.type === 'withdraw') {
      body = `<div class="say" style="margin:0">“I need ${money(q.amount)} back, ${esc(q.why)}.”</div>
        <p class="small dim" style="margin-top:12px">Paying keeps their trust, and the withdrawal will not count against your goal. Making them wait costs trust.</p>`;
      yes = 'Pay it now'; no = 'Ask them to wait';
    } else {
      const c = E.company(q.stock);
      body = `<div class="say" style="margin:0">“My cousin swears by ${esc(c.name)}. Put ${Math.round(q.share * 100)}% of my money in it, would you?”</div>
        <div class="card row" style="margin-top:12px">${A.logo(c.id)}<div class="grow"><b>${esc(c.name)}</b><div class="small dim">${esc(c.blurb)}</div></div></div>
        <p class="small dim" style="margin-top:12px">Doing it pleases them, for better or worse. Refusing stings a little.</p>`;
      yes = 'Buy it'; no = 'Talk them out of it';
    }
    const foot = `<button class="btn grow" data-act="answer" data-arg="0">${no}</button><button class="btn primary grow" data-act="answer" data-arg="1">${yes}</button>`;
    return sheetShell(head, body, foot, fresh);
  }

  function helpSheet(fresh) {
    const body = [
      ['The job', 'Clients hand you money with a goal, a deadline and a limit on how far it may fall. You decide where it sits.'],
      ['A turn is a week', 'Set each portfolio, then ring the bell. Prices move, rumors are settled, and everyone reacts.'],
      ['Rumors', 'Each one may come true or not. Part of the move is already in the price. Good sources are right more often; an analyst tells you the odds.'],
      ['Trust', 'It falls if you break a client’s rules, take more risk than they like, pile into one name, lose too much or leave money idle. At zero they walk.'],
      ['Getting paid', 'A small weekly fee on everything you manage, and a bonus when a contract ends with a gain. Meet the goal calmly for three stars.'],
      ['Staying open', 'Rent is due every week. Six weeks in debt, or deep debt, and the desk closes.'],
      ['Winning', 'Reputation brings richer clients. Reach 300 to become the Legend of Harbor Vale.']
    ].map(([h, t]) => `<h3 style="margin-top:12px">${h}</h3><p>${t}</p>`).join('');
    return sheetShell('<div class="grow"><h2>How to play</h2></div>', body, '<button class="btn primary block" data-act="close">Got it</button>', fresh);
  }

  function settingsSheet(fresh) {
    const tog = (k, label, on) => `<div class="card row between"><span>${label}</span><button class="btn sm ${on ? 'primary' : ''}" data-act="toggle" data-arg="${k}" aria-pressed="${on}">${on ? 'On' : 'Off'}</button></div>`;
    const cloud = save.cloud() === 'on' ? 'Saved on this device and to your account.' : 'Saved in this browser. Copy a backup code to move it or keep it safe.';
    const body = `<div class="stack">
      ${tog('sfx', 'Sound effects', prefs.sfx)}
      ${tog('music', 'Music', prefs.music)}
      ${tog('quick', 'Quick weeks (skip the show)', prefs.quick)}
      <p class="small dim">${cloud}</p>
      ${S ? '<button class="btn" data-act="export">Make a backup code</button>' : ''}
      <textarea id="code" aria-label="Backup code" placeholder="Paste a backup code here to restore it"></textarea>
      <button class="btn" data-act="import">Restore from code</button>
      ${S ? '<button class="btn" data-act="quit">Back to title screen</button>' : ''}
      ${save.local() && save.local().state ? `<button class="btn danger" data-act="wipe">${sheet.confirm ? 'Tap again to erase everything' : 'Erase saved career'}</button>` : ''}
    </div>`;
    return sheetShell('<div class="grow"><h2>Settings</h2></div>', body, '', fresh);
  }

  function newerSheet(fresh) {
    const c = sheet.cloud.state;
    const body = `<p>Your account has a more recent career: <b>${esc(c.firm)}</b>, week ${c.week}. The one open here is week ${S.week}.</p><p class="small dim" style="margin-top:8px">Whichever you keep replaces the other.</p>`;
    const foot = '<button class="btn grow" data-act="keepmine">Keep this one</button><button class="btn primary grow" data-act="loadnewer">Load the newer one</button>';
    return sheetShell('<div class="grow"><h2>Newer save found</h2></div>', body, foot, fresh);
  }

  // ------------------------------------------------------------------ the week show
  let showTimers = [];
  const later = (fn, ms) => showTimers.push(setTimeout(fn, ms));

  function tapeChart(move, seed) {
    // A made-up path through the week that ends where the index really ended.
    let x = seed;
    const r = () => ((x = (x * 48271) % 2147483647) / 2147483647) - 0.5;
    const n = 25, pts = [0];
    for (let i = 1; i < n; i++) pts.push(pts[i - 1] + r());
    const end = pts[n - 1];
    const path = pts.map((p, i) => (p - (end * i) / (n - 1)) * 0.004 + (move * i) / (n - 1));
    const amp = Math.max(0.03, ...path.map(Math.abs));
    const line = path.map((v, i) => `${(i / (n - 1)) * 300},${44 - (v / amp) * 40}`).join(' ');
    return `<svg class="reveal" viewBox="0 0 300 88" preserveAspectRatio="none" aria-hidden="true"><path d="M0 44H300" stroke="#9aa3bd" stroke-dasharray="3 4"/><polyline points="${line}" fill="none" stroke="${move >= 0 ? '#178463' : '#c8402f'}" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>
      <div class="days"><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span></div>`;
  }

  function showWeek(rep) {
    const quick = prefs.quick || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const step = quick ? 0 : 1;
    const idx = rep.moves.HVX;
    showTimers = [];
    const headlines = rep.news.map(n => {
      const mine = n.cid && S.clients.concat(rep.finished).some(c => { const cl = clientBy(c.cid); return cl && cl.hold[n.cid] > 1; });
      const tag = n.kind === 'rumor' ? (n.truth ? 'Rumor true' : 'Rumor false') : n.kind === 'earnings' ? 'Earnings' : n.kind === 'shock' ? 'Surprise' : 'City';
      const mv = n.cid ? rep.moves[n.cid] : null;
      return `<div class="headline"><b class="mark ${n.tone > 0 ? 'up' : n.tone < 0 ? 'down' : 'dim'}">${n.tone > 0 ? '▲' : n.tone < 0 ? '▼' : '•'}</b><div class="grow">${esc(n.text)}<div class="small dim">${tag}${mv != null ? ` · ${n.cid} <span class="num ${cls(mv)}">${pct(mv)}</span>` : ''}${mine ? ' · <span class="gold">you hold it</span>' : ''}</div></div></div>`;
    });
    const clients = rep.clients.map(c => `<div class="card row">${A.portrait(c.key, c.mood)}<div class="grow"><b>${esc(c.name)}</b><div class="small dim">${esc(c.say)}</div></div><div style="text-align:right"><div class="num client-val" data-count="${c.from}:${c.to}">${money(c.from)}</div><div class="num small ${cls(c.ret)}">${pct(c.ret)}</div><div class="num small ${c.dTrust >= 0 ? 'up' : 'down'}">trust ${c.dTrust >= 0 ? '+' : '−'}${Math.abs(Math.round(c.dTrust))}</div></div></div>`);
    const finished = rep.finished.map(f => `<div class="card center stack">
        <div class="row" style="justify-content:center">${A.portrait(f.key, f.stars >= 2 ? 'won' : 'drop')}</div>
        <h2>${f.walked ? `${esc(f.name)} walked out` : f.stars >= 2 ? `Promise kept for ${esc(f.name)}` : `${esc(f.name)}’s contract is over`}</h2>
        ${f.walked ? '' : `<div class="stars">${[0, 1, 2].map(i => `<i class="${i < f.stars ? 'on' : ''}" style="animation-delay:${0.3 + i * 0.35}s">★</i>`).join('')}</div>`}
        <p class="small">Finished <span class="num ${cls(f.gain)}">${pct(f.gain)}</span> against a goal of ${pct(f.goal)}.</p>
        <p class="num">${f.bonus >= 0 ? `Bonus <b class="up">${money(f.bonus)}</b>` : `Settlement <b class="down">${money(f.bonus)}</b>`} · reputation <b class="${f.rep >= 0 ? 'up' : 'down'}">${f.rep >= 0 ? '+' : '−'}${Math.abs(f.rep)}</b></p>
      </div>`);
    const awards = rep.ach.map(id => { const a = D.ACHIEVEMENTS.find(x => x.id === id); return `<div class="card row" style="border-color:var(--gold)"><span class="gold" style="font-size:24px">★</span><div><b>Award: ${a.name}</b><div class="small dim">${a.text}</div></div></div>`; });
    const extra = [];
    if (rep.won) extra.push(`<div class="card center stack" style="border-color:var(--gold)"><h2 class="gold">Legend of Harbor Vale</h2><p>The harbor lights a lamp in your window. You got there in ${S.week - 1} weeks. The desk stays open for as long as you like.</p></div>`);
    if (rep.debt && !rep.over) extra.push(`<div class="card down">You are ${money(-S.cash)} in debt. ${6 - rep.debt} more week${6 - rep.debt === 1 ? '' : 's'} in the red and the desk closes.</div>`);
    if (rep.over) extra.push(`<div class="card center stack" style="border-color:var(--down)"><h2 class="down">Desk closed</h2><p>${esc(S.over.reason)}</p><p class="small dim">${S.stats.contracts} contracts, ${S.stats.met} goals met, ${rep.week} weeks.</p></div>`);

    const net = rep.fees - rep.rent;
    const wrap = document.createElement('div');
    wrap.className = 'week-show' + (rep.crash ? ' shake' : '');
    wrap.setAttribute('role', 'dialog');
    wrap.innerHTML = `<div class="scroll stack">
        <div class="row between"><h2>Week ${rep.week}</h2><span class="num ${cls(idx)}">Index ${pct(idx)}</span></div>
        <div class="tape" style="--dur:${2 * step}s">${tapeChart(idx, rep.week * 97 + S.seed % 1000 + 1)}</div>
        <div class="slot-news"></div>
        <div class="slot-cards stack"></div>
      </div>
      <div class="foot"><button class="btn primary block" data-act="showdone">Skip</button></div>`;
    layer.innerHTML = '';
    layer.appendChild(wrap);
    const newsBox = wrap.querySelector('.slot-news'), cards = wrap.querySelector('.slot-cards');
    const scroller = wrap.querySelector('.scroll'), button = wrap.querySelector('.foot button');
    let done = false;
    const follow = el => { if (step) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
    const add = (box, html, animate) => {
      const d = document.createElement('div');
      d.innerHTML = html;
      const el = d.firstElementChild;
      if (animate) el.classList.add('pop');
      box.appendChild(el);
      return el;
    };
    const queue = [];
    headlines.forEach(h => queue.push([newsBox, h, 'news', 550]));
    if (!headlines.length) queue.push([newsBox, '<p class="dim">A quiet week on the wire.</p>', 'news', 300]);
    clients.forEach((h, i) => queue.push([cards, h, rep.clients[i].ret >= 0 ? 'coin' : 'down', 650]));
    finished.forEach((h, i) => queue.push([cards, h, rep.finished[i].stars >= 2 ? 'fanfare' : rep.finished[i].walked ? 'down' : 'star', 900]));
    awards.forEach(h => queue.push([cards, h, 'star', 500]));
    extra.forEach(h => queue.push([cards, h, rep.over ? 'down' : rep.won ? 'fanfare' : 'no', 700]));
    queue.push([cards, `<div class="card row between small"><span>Fees <b class="up num">${money(rep.fees)}</b> − rent <b class="down num">${money(rep.rent)}</b></span><b class="num ${cls(net / 1000)}">${net >= 0 ? '+' : ''}${money(net)}</b></div>`, null, 0]);

    function count(el, animate) {
      el.querySelectorAll('[data-count]').forEach(n => {
        const [a, b] = n.dataset.count.split(':').map(Number);
        if (!animate) { n.textContent = money(b); return; }
        let i = 0;
        const t = setInterval(() => { i++; n.textContent = money(a + ((b - a) * i) / 12); if (i >= 12) clearInterval(t); }, 40);
        showTimers.push(t);
      });
    }
    function finish() {
      if (done) return;
      done = true;
      showTimers.forEach(t => { clearTimeout(t); clearInterval(t); });
      newsBox.innerHTML = ''; cards.innerHTML = '';
      queue.forEach(([box, h]) => count(add(box, h, false), false));
      button.textContent = rep.over ? 'Close the desk' : `On to week ${S.week}`;
    }
    wrap._finish = finish;
    wrap._done = () => done;

    audio.play(rep.crash ? 'thunder' : 'bell');
    if (!step) { finish(); return; }
    let at = 2100;
    queue.forEach(([box, h, sound, gap], i) => {
      later(() => {
        const el = add(box, h, true);
        count(el, true);
        follow(el);
        if (sound) audio.play(sound);
        if (i === queue.length - 1) { done = true; button.textContent = rep.over ? 'Close the desk' : `On to week ${S.week}`; }
      }, at);
      at += gap;
    });
  }

  function endShow() {
    layer.innerHTML = '';
    tab = 'desk';
    render();
    const m = app.querySelector('main');
    if (m) m.scrollTop = 0;
    if (S.request) openSheet({ type: 'request' });
  }

  // ------------------------------------------------------------------ actions
  function startCareer(state) {
    S = state;
    tab = 'desk'; sheet = null; layer.innerHTML = '';
    persist();
    render();
    if (S.request) openSheet({ type: 'request' });
  }

  const ACT = {
    title(a) { titleMode = a; difficulty = 'normal'; render(); },
    diff(a) {
      difficulty = a;
      document.querySelectorAll('#diff button').forEach(b => b.setAttribute('aria-pressed', b.dataset.arg === a));
      $('#diff-note').textContent = DIFF[a];
    },
    start() {
      const firm = ($('#firm').value || '').trim() || 'Corner Desk';
      const seed = (Date.now() ^ (Math.random() * 0x7fffffff)) >>> 0;
      titleMode = 'main';
      startCareer(E.newGame(seed, { difficulty, firm }));
      audio.play('bell');
      openSheet({ type: 'help' });
    },
    continue() {
      const w = save.local();
      if (w && E.valid(w.state)) startCareer(w.state);
    },
    newcareer() { S = null; titleMode = 'new'; difficulty = 'normal'; render(); },
    tab(a) { tab = a; render(); },
    sort(a) { marketSort = a; render(); },
    client(a) { openSheet({ type: 'client', id: +a }); },
    prospect(a) { openSheet({ type: 'prospect', id: +a }); },
    company(a) { openSheet({ type: 'company', id: a }); },
    help() { openSheet({ type: 'help' }); },
    settings() { openSheet({ type: 'settings' }); },
    close() {
      const cl = sheet && sheet.type === 'client' && clientBy(sheet.id);
      if (cl && changed(cl) && !sheet.warned) { sheet.warned = true; toast('Not traded yet. Close again to discard.'); audio.play('no'); return; }
      closeSheet();
    },
    backdrop(a, ev) { if (ev.target.classList.contains('sheet-wrap') && sheet.type !== 'request' && sheet.type !== 'newer') ACT.close(); },
    sign(a) {
      const r = E.accept(S, +a);
      if (!r.ok) { toast(r.why); audio.play('no'); return; }
      persist(); audio.play('coin'); render();
      openSheet({ type: 'client', id: r.client.cid });
    },
    pass(a) { E.dismiss(S, +a); persist(); closeSheet(); },
    nudge(a) {
      const [id, d] = a.split(':');
      const v = setShare(id, draft[id] + +d);
      const s = layer.querySelector(`[data-slide="${id}"]`);
      if (s) s.value = v;
      sheet.warned = false;
      refreshDraft(); audio.play('step');
    },
    revert() { draft = null; renderSheet(); },
    apply() {
      const clean = fracs(draft);
      const r = E.rebalance(S, sheet.id, clean);
      if (!r.ok) { toast(r.why); audio.play('no'); return; }
      persist(); audio.play('coin');
      toast('Trades placed');
      draft = null; sheet = null; renderSheet(); render();
    },
    preset() {
      const cl = clientBy(sheet.id);
      draft = {};
      for (const [id, w] of Object.entries(E.presetMix(cl))) draft[id] = Math.floor(w * 100);
      renderSheet(); audio.play('tap');
    },
    allcash() { draft = {}; renderSheet(); audio.play('tap'); },
    picker() { openOver({ type: 'picker', id: sheet.id }); },
    peek(a) { openOver({ type: 'company', id: a }); },
    pick(a) {
      const b = sheet.back;
      sheet = b.sheet; draft = b.draft;
      const room = 100 - invested();
      draft[a] = Math.min(room, 10);
      if (!room) toast('No cash left. Sell something to make room.');
      renderSheet(); audio.play('tap');
      const s = layer.querySelector(`[data-slide="${a}"]`);
      if (s) s.scrollIntoView({ block: 'center' });
    },
    buyfor(a) {
      const id = sheet.id;
      openSheet({ type: 'client', id: +a });
      if (!(id in draft)) draft[id] = Math.min(100 - invested(), 10);
      renderSheet();
      const s = layer.querySelector(`[data-slide="${id}"]`);
      if (s) s.scrollIntoView({ block: 'center' });
    },
    buy(a) {
      const r = E.buy(S, a);
      if (!r.ok) { toast(r.why); audio.play('no'); return; }
      persist(); audio.play('coin'); render(); toast('Delivered to the office');
    },
    answer(a) {
      E.answerRequest(S, a === '1');
      persist(); audio.play('tap'); closeSheet();
    },
    bell() {
      if (!S.clients.length || S.over) return;
      const rep = E.ringBell(S);
      persist();
      render();
      showWeek(rep);
    },
    keepmine() { persist(); closeSheet(); },
    loadnewer() { const c = sheet.cloud; save.adopt(c); startCareer(c.state); },
    showdone() {
      const w = layer.querySelector('.week-show');
      if (w && !w._done()) w._finish(); else endShow();
    },
    toggle(a) {
      prefs[a] = !prefs[a];
      save.setPrefs(prefs);
      if (a !== 'quick') audio.set(a, prefs[a]);
      renderSheet(); audio.play('tap');
    },
    export() {
      const t = $('#code');
      t.value = save.encode(S);
      t.select();
      if (navigator.clipboard) navigator.clipboard.writeText(t.value).then(() => toast('Backup code copied'), () => toast('Select the code and copy it'));
    },
    import() {
      const s = save.decode($('#code').value);
      if (!s || !E.valid(s)) { toast('That is not a Corner Desk code'); audio.play('no'); return; }
      startCareer(s); toast('Career restored');
    },
    quit() { S = null; sheet = null; titleMode = 'main'; layer.innerHTML = ''; render(); },
    wipe() {
      if (!sheet.confirm) { sheet.confirm = true; renderSheet(); return; }
      save.store(null);
      S = null; sheet = null; titleMode = 'main'; layer.innerHTML = ''; render();
      toast('Saved career erased');
    }
  };

  // Open a sheet on top of the current one and come back to it afterwards.
  function openOver(next) {
    next.back = { sheet, draft };
    sheet = next;
    renderSheet(true);
    draft = next.back.draft;
  }

  document.addEventListener('click', ev => {
    const el = ev.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const act = el.dataset.act;
    if (act === 'tab' || act === 'sort' || act === 'client' || act === 'company' || act === 'prospect' || act === 'peek') audio.play('tap');
    if (ACT[act]) ACT[act](el.dataset.arg, ev);
  });
  document.addEventListener('input', ev => {
    const id = ev.target.dataset && ev.target.dataset.slide;
    if (!id) return;
    ev.target.value = setShare(id, +ev.target.value);
    sheet.warned = false;
    refreshDraft();
  });
  document.addEventListener('keydown', ev => {
    if (ev.key === 'Escape' && sheet && sheet.type !== 'request' && sheet.type !== 'newer') ACT.close();
  });

  // ------------------------------------------------------------------ boot
  render();
  save.connect().then(cloud => {
    if (!cloud || !cloud.state || !E.valid(cloud.state)) return;
    // A newer career from another device. Ask before swapping out one in play.
    if (!S) { save.adopt(cloud); render(); }
    else openSheet({ type: 'newer', cloud });
  });

  window.CD.debug = { state: () => S, render };
})();
