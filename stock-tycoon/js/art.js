// All artwork is drawn here as SVG strings, from scratch.
(function (root) {
  const CD = (root.CD = root.CD || {});

  const svg = (vb, body, cls) => `<svg viewBox="${vb}" class="${cls || ''}" aria-hidden="true">${body}</svg>`;

  // ---------- client portraits ----------
  const LOOKS = {
    rosa: { skin: '#d99a6c', hair: '#3b2418', style: 'bun', shirt: '#c8553d', extra: 'flour' },
    otto: { skin: '#e8bd98', hair: '#d9d9d6', style: 'cap', shirt: '#2f4b6e', extra: 'beard' },
    june: { skin: '#8a5a3c', hair: '#1d1310', style: 'curls', shirt: '#3f9c8b', extra: 'earring' },
    dario: { skin: '#c4895f', hair: '#20150f', style: 'short', shirt: '#d9a441', extra: 'mustache' },
    mabel: { skin: '#f0cbb0', hair: '#9a9aa6', style: 'bob', shirt: '#6b4c7a', extra: 'glasses' },
    kip: { skin: '#e3a982', hair: '#c4622d', style: 'spikes', shirt: '#2b8a9e', extra: 'freckles' },
    sol: { skin: '#a9714c', hair: '#4a3427', style: 'long', shirt: '#5a8a4a', extra: 'leaf' },
    ines: { skin: '#eec1a0', hair: '#6e2f22', style: 'long', shirt: '#24344f', extra: 'glasses' },
    guild: { skin: '#d8a47f', hair: '#6b6258', style: 'cap', shirt: '#7a5a3a', extra: 'beard' },
    vera: { skin: '#f2d0b8', hair: '#181820', style: 'bob', shirt: '#b3263e', extra: 'earring' },
    amir: { skin: '#b57d55', hair: '#2a2020', style: 'short', shirt: '#e6e9ee', extra: 'glasses' },
    pearl: { skin: '#e9bf9f', hair: '#cfc8c0', style: 'bun', shirt: '#4d6b8a', extra: 'pearls' },
    mayor: { skin: '#c99470', hair: '#3a3a44', style: 'hat', shirt: '#33415c', extra: 'medal' },
    lux: { skin: '#f4d6c4', hair: '#e8c268', style: 'tall', shirt: '#7d2e68', extra: 'pearls' },
    found: { skin: '#94633f', hair: '#e4e0da', style: 'curls', shirt: '#2f6f5e', extra: 'leaf' }
  };

  function portrait(key, mood) {
    const L = LOOKS[key] || LOOKS.dario;
    const { skin, hair, shirt, style, extra } = L;
    let back = '', top = '', acc = '';
    if (style === 'long') back = `<path d="M24 46c0-22 12-32 26-32s26 10 26 32v36H24z" fill="${hair}"/>`;
    if (style === 'bob') back = `<path d="M25 44c0-20 11-30 25-30s25 10 25 30l1 24H24z" fill="${hair}"/>`;
    if (style === 'curls') back = [[30, 30], [42, 20], [58, 20], [70, 30], [25, 44], [75, 44], [28, 57], [72, 57]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="11" fill="${hair}"/>`).join('');
    if (style === 'bun') back = `<circle cx="50" cy="16" r="11" fill="${hair}"/>`;
    if (style === 'tall') back = `<ellipse cx="50" cy="20" rx="20" ry="18" fill="${hair}"/><circle cx="29" cy="42" r="9" fill="${hair}"/><circle cx="71" cy="42" r="9" fill="${hair}"/>`;

    const fringe = `<path d="M29 43c0-17 9-24 21-24s21 7 21 24c-6-2-10-9-12-13-6 8-18 12-30 13z" fill="${hair}"/>`;
    if (style === 'short') top = `<path d="M29 42c-1-18 9-25 21-25s22 7 21 25c-3-9-6-12-8-13-8 3-20 3-26 0-4 3-6 7-8 13z" fill="${hair}"/>`;
    else if (style === 'spikes') top = `<path d="M28 42l1-18 8 5 3-13 9 9 8-11 4 12 11-4-2 11 4 9c-6-4-9-9-10-12-10 5-24 5-31 1z" fill="${hair}"/>`;
    else if (style === 'cap') top = `<path d="M28 36c0-13 10-20 22-20s22 7 22 20z" fill="${shirt}"/><path d="M26 35h48l6 6H24z" fill="#141c2e"/><circle cx="50" cy="25" r="3" fill="#d9a441"/>`;
    else if (style === 'hat') top = `<rect x="34" y="6" width="32" height="24" rx="3" fill="#1c2236"/><rect x="34" y="23" width="32" height="5" fill="#d9a441"/><rect x="22" y="28" width="56" height="6" rx="3" fill="#1c2236"/>`;
    else top = fringe;

    const up = mood === 'up' || mood === 'won';
    const bad = mood === 'ban' || mood === 'drop' || mood === 'hot';
    const meh = mood === 'cold' || mood === 'down' || mood === 'conc' || mood === 'idle';
    const mouth = up ? `<path d="M41 58q9 10 18 0z" fill="#7a2e2e"/><path d="M43 59h14" stroke="#fff" stroke-width="2"/>`
      : bad ? `<ellipse cx="50" cy="62" rx="6" ry="4.5" fill="#7a2e2e"/>`
      : meh ? `<path d="M43 62q7-3 14 0" stroke="#7a2e2e" stroke-width="2.5" fill="none" stroke-linecap="round"/>`
      : `<path d="M43 59q7 5 14 0" stroke="#7a2e2e" stroke-width="2.5" fill="none" stroke-linecap="round"/>`;
    const brows = bad ? `<path d="M36 38l10 3M64 38l-10 3" stroke="#3a2a22" stroke-width="2.2" stroke-linecap="round"/>`
      : up ? `<path d="M36 39q5-4 10-1M54 38q5-3 10 1" stroke="#3a2a22" stroke-width="2" fill="none" stroke-linecap="round"/>`
      : `<path d="M37 39h8M55 39h8" stroke="#3a2a22" stroke-width="2" stroke-linecap="round"/>`;

    if (extra === 'glasses') acc = `<g fill="none" stroke="#2a3148" stroke-width="2"><circle cx="41" cy="46" r="7"/><circle cx="59" cy="46" r="7"/><path d="M48 46h4"/></g>`;
    if (extra === 'beard') acc = `<path d="M31 50c2 20 9 26 19 26s17-6 19-26c-5 8-9 6-19 6s-14 2-19-6z" fill="${hair}"/>${mouth}`;
    if (extra === 'mustache') acc = `<path d="M50 55c-5-3-10-1-13 3 5 1 9 1 13-1 4 2 8 2 13 1-3-4-8-6-13-3z" fill="${hair}"/>`;
    if (extra === 'earring') acc = `<circle cx="29" cy="56" r="3" fill="#f2c14e"/><circle cx="71" cy="56" r="3" fill="#f2c14e"/>`;
    if (extra === 'freckles') acc = `<g fill="#b9704a"><circle cx="36" cy="53" r="1.2"/><circle cx="40" cy="55" r="1.2"/><circle cx="60" cy="55" r="1.2"/><circle cx="64" cy="53" r="1.2"/></g>`;
    if (extra === 'flour') acc = `<ellipse cx="63" cy="54" rx="5" ry="3" fill="#fff" opacity=".7"/>`;
    if (extra === 'leaf') acc = `<path d="M68 24c10-8 16-2 16-2s-4 10-16 2z" fill="#7bc47f"/>`;
    if (extra === 'pearls') acc = [34, 40, 46, 52, 58, 64].map((x, i) => `<circle cx="${x + 1}" cy="${[78, 82, 84, 84, 82, 78][i]}" r="3" fill="#f6f1e6"/>`).join('');
    if (extra === 'medal') acc = `<path d="M42 74l8 14 8-14" stroke="#b3263e" stroke-width="4" fill="none"/><circle cx="50" cy="91" r="6" fill="#f2c14e"/>`;

    return svg('0 0 100 100', `
      <circle cx="50" cy="50" r="50" fill="#22304e"/>
      ${back}
      <path d="M14 100c3-22 18-30 36-30s33 8 36 30z" fill="${shirt}"/>
      <rect x="43" y="60" width="14" height="16" rx="6" fill="${skin}"/>
      <ellipse cx="50" cy="46" rx="21" ry="24" fill="${skin}"/>
      <circle cx="29.5" cy="49" r="4" fill="${skin}"/><circle cx="70.5" cy="49" r="4" fill="${skin}"/>
      ${brows}
      <circle cx="41" cy="46" r="2.6" fill="#1b1b26"/><circle cx="59" cy="46" r="2.6" fill="#1b1b26"/>
      <path d="M50 47q-3 7 1 8" stroke="#00000033" stroke-width="2" fill="none" stroke-linecap="round"/>
      ${mouth}
      ${top}${acc}`, 'portrait');
  }

  // ---------- company marks ----------
  const G = {
    QBT: ['#6c7bff', '<path d="M11 30c2-14 12-21 20-22-1 10-8 18-16 18l-2 6z" fill="#fff"/><path d="M12 31l11-13" stroke="#6c7bff" stroke-width="2"/>'],
    NMB: ['#3fa7d6', '<path d="M11 24a6 6 0 016-7 8 8 0 0115 2 5 5 0 01-1 10H16a5 5 0 01-5-5z" fill="#fff"/><path d="M15 33h14M19 37h8" stroke="#fff" stroke-width="2" stroke-linecap="round"/>'],
    TDW: ['#1f8a8a', '<g stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"><path d="M9 16q6-6 11 0t11 0"/><path d="M9 24q6-6 11 0t11 0"/><path d="M9 32q6-6 11 0t11 0"/></g>'],
    EMB: ['#b4532a', '<path d="M20 7c3 8 11 10 10 19a10 10 0 01-20 0c0-5 3-7 5-9 0 3 1 4 3 5-1-6 0-11 2-15z" fill="#fff"/>'],
    MRW: ['#a44a9a', '<path d="M16 8h8M18 8v9l-8 13a3 3 0 003 4h14a3 3 0 003-4l-8-13V8" stroke="#fff" stroke-width="3" fill="none" stroke-linejoin="round"/><circle cx="19" cy="27" r="2.5" fill="#fff"/>'],
    SFN: ['#e4962e', '<circle cx="20" cy="20" r="6" fill="#fff"/><g stroke="#fff" stroke-width="3" stroke-linecap="round"><path d="M20 7v3M20 30v3M7 20h3M30 20h3M11 11l2 2M27 27l2 2M29 11l-2 2M13 27l-2 2"/></g>'],
    CRM: ['#c58a4b', '<path d="M8 20c0-7 5-10 12-10s12 3 12 10c0 2-2 3-3 3v8H11v-8c-1 0-3-1-3-3z" fill="#fff"/><path d="M15 16l3 5M23 16l3 5" stroke="#c58a4b" stroke-width="2"/>'],
    BRN: ['#3569a8', '<path d="M7 20q10-13 21 0-11 13-21 0z" fill="#fff"/><path d="M26 20l8-7v14z" fill="#fff"/><circle cx="13" cy="18" r="2" fill="#3569a8"/>'],
    PLC: ['#d0583f', '<path d="M10 15q7-9 13 0l11 4-12 2q4 14-8 13-9-2-5-13z" fill="#fff"/><circle cx="17" cy="15" r="1.8" fill="#d0583f"/>'],
    CBR: ['#2f55c4', '<rect x="11" y="9" width="18" height="20" rx="4" fill="#fff"/><path d="M14 13h12v7H14z" fill="#2f55c4"/><circle cx="16" cy="25" r="2" fill="#2f55c4"/><circle cx="24" cy="25" r="2" fill="#2f55c4"/><path d="M14 30l-4 5M26 30l4 5" stroke="#fff" stroke-width="3"/>'],
    LTN: ['#8a6a1f', '<path d="M15 12h10M20 7v5" stroke="#fff" stroke-width="3"/><path d="M13 15h14l-2 17H15z" fill="#fff"/><ellipse cx="20" cy="24" rx="3" ry="5" fill="#f2c14e"/>'],
    THS: ['#7c5cbf', '<circle cx="20" cy="17" r="7" fill="#fff"/><path d="M13 14l-3-6 7 3 3-5 3 5 7-3-3 6z" fill="#fff"/><path d="M20 23v12M20 31l-7-4M20 29l7-4" stroke="#fff" stroke-width="3" fill="none"/>'],
    PPK: ['#e0567a', '<rect x="8" y="12" width="24" height="17" rx="2" fill="#fff"/><path d="M8 14l12 9 12-9" stroke="#e0567a" stroke-width="2.5" fill="none"/><path d="M5 33h11M24 33h9" stroke="#fff" stroke-width="2"/>'],
    MPR: ['#5b3fa8', '<g stroke="#fff" stroke-width="2.4" fill="none"><circle cx="20" cy="18" r="11"/><path d="M20 7v22M9 18h22M12 10l16 16M28 10L12 26M20 18l-8 17M20 18l8 17"/></g>'],
    GGW: ['#2e9e62', '<rect x="10" y="10" width="20" height="20" rx="5" fill="#fff" transform="rotate(12 20 20)"/><g fill="#2e9e62"><circle cx="15" cy="16" r="2.4"/><circle cx="20" cy="20" r="2.4"/><circle cx="25" cy="24" r="2.4"/></g>'],
    CPS: ['#9a3d2e', '<path d="M13 8h14q7 12 0 25H13q-7-13 0-25z" fill="#fff"/><path d="M10 15h20M10 26h20" stroke="#9a3d2e" stroke-width="2"/>'],
    ANV: ['#5c6577', '<path d="M7 13h19q4 1 8 0-3 8-11 8v5l5 6H12l5-6v-5q-8-1-10-8z" fill="#fff"/>'],
    STC: ['#7a6a5a', '<g fill="#fff"><rect x="8" y="24" width="11" height="8"/><rect x="21" y="24" width="11" height="8"/><rect x="14" y="15" width="11" height="8"/><path d="M20 6l5 7H15z"/></g>'],
    HVX: ['#d9a441', '<g fill="#141c2e"><rect x="9" y="22" width="5" height="10"/><rect x="17" y="16" width="5" height="16"/><rect x="25" y="9" width="5" height="23"/></g>'],
    GRN: ['#46c9a0', '<path d="M9 31C9 15 20 9 32 9c0 15-7 23-18 22z" fill="#10251f"/><path d="M11 32l13-14" stroke="#46c9a0" stroke-width="2.4"/>'],
    BND: ['#8aa0c8', '<path d="M7 16l13-8 13 8z" fill="#141c2e"/><path d="M11 18h4v11h-4zM18 18h4v11h-4zM25 18h4v11h-4zM8 31h24v3H8z" fill="#141c2e"/>']
  };
  function logo(id) {
    const [bg, body] = G[id] || ['#555', ''];
    return svg('0 0 40 40', `<rect width="40" height="40" rx="10" fill="${bg}"/>${body}`, 'logo');
  }
  const color = id => (G[id] || ['#888'])[0];

  // ---------- the harbor skyline behind the title ----------
  function skyline(regime) {
    const sky = { fair: ['#1c3a6b', '#e9a55a'], calm: ['#182d52', '#7d9ac4'], rough: ['#1d2438', '#6b6f8a'], storm: ['#0e111d', '#3c3a52'] }[regime || 'fair'];
    let bld = '', x = 0, i = 0;
    const hs = [42, 66, 34, 80, 52, 38, 72, 46, 90, 40, 58, 36, 62, 48];
    while (x < 400) {
      const w = 22 + ((i * 13) % 17), h = hs[i % hs.length];
      bld += `<rect x="${x}" y="${150 - h}" width="${w}" height="${h}" fill="#0d1426"/>`;
      if (i % 3 === 0) bld += `<path d="M${x} ${150 - h}l${w / 2}-12 ${w / 2} 12z" fill="#0d1426"/>`;
      for (let wy = 150 - h + 8; wy < 142; wy += 12) for (let wx = x + 5; wx < x + w - 5; wx += 9)
        if ((wx * 7 + wy * 3) % 5 < 2) bld += `<rect x="${wx}" y="${wy}" width="3" height="5" fill="#f2c14e" opacity="${0.4 + ((wx + wy) % 4) * 0.15}"/>`;
      x += w + 2; i++;
    }
    const extras = regime === 'storm' || regime === 'rough'
      ? Array.from({ length: 40 }, (_, k) => `<path class="rain" style="animation-delay:-${(k % 10) / 10}s" d="M${(k * 47) % 400} ${(k * 29) % 130}l-3 9" stroke="#9fb0d0" stroke-width="1" opacity=".5"/>`).join('')
      : `<circle cx="318" cy="${regime === 'calm' ? 40 : 78}" r="20" fill="${regime === 'calm' ? '#e8eefc' : '#ffd27a'}"/>`;
    return svg('0 0 400 190', `
      <defs><linearGradient id="sky-${regime}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient></defs>
      <rect width="400" height="160" fill="url(#sky-${regime})"/>
      ${extras}${bld}
      <path d="M356 150V74h10v76z" fill="#c8553d"/><path d="M356 92h10M356 112h10M356 132h10" stroke="#f6f1e6" stroke-width="7"/><path d="M353 74h16l-8-12z" fill="#0d1426"/><circle class="lamp" cx="361" cy="72" r="4" fill="#ffe7a3"/>
      <rect y="150" width="400" height="40" fill="#0a1a33"/>
      <g class="waves" stroke="#5f86c4" stroke-width="1.5" opacity=".55" fill="none"><path d="M10 160h30M90 168h44M170 158h24M240 174h50M330 164h34M40 180h36M200 184h30"/></g>
      <g class="boat"><path d="M60 156h46l-8 10H68z" fill="#c8553d"/><path d="M82 156v-26l18 22H82z" fill="#f6f1e6"/></g>`, 'skyline');
  }

  // ---------- your office, which fills up as you buy things ----------
  function office(up) {
    const has = k => !!up[k];
    const desk = (x, y) => `<g transform="translate(${x} ${y})"><rect width="62" height="8" rx="2" fill="#a9713f"/><rect x="5" y="8" width="5" height="24" fill="#7d5230"/><rect x="52" y="8" width="5" height="24" fill="#7d5230"/><rect x="16" y="-22" width="30" height="20" rx="3" fill="#141c2e"/><path d="M20-8l6-6 5 4 9-8" stroke="#46c9a0" stroke-width="2" fill="none"/><rect x="28" y="-2" width="6" height="2" fill="#555"/></g>`;
    let b = `<rect width="360" height="200" fill="#2a3a5e"/><rect y="150" width="360" height="50" fill="#5a3b28"/>`;
    for (let x = 0; x < 360; x += 36) b += `<path d="M${x} 150l-14 50" stroke="#47301f" stroke-width="1.5"/>`;
    b += `<g transform="translate(20 22)"><rect width="92" height="70" rx="4" fill="#d9a441"/><rect x="5" y="5" width="82" height="60" fill="#79a7d9"/><path d="M5 50h14V34h12v16h8V25h16v25h10V38h14v12h8v15H5z" fill="#1b2744"/><path d="M46 5v60M5 34h82" stroke="#d9a441" stroke-width="3"/></g>`;
    b += `<g transform="translate(150 24)"><circle cx="20" cy="20" r="20" fill="#f6f1e6" stroke="#d9a441" stroke-width="4"/><path d="M20 8v12l8 6" stroke="#141c2e" stroke-width="3" fill="none"/></g>`;
    if (has('wire')) b += `<g transform="translate(206 30)"><rect width="40" height="30" rx="3" fill="#7d5230"/><path d="M8 30v20q6 6 14 0t12 4" stroke="#f6f1e6" stroke-width="8" fill="none"/><circle cx="30" cy="12" r="5" fill="#d9a441"/></g>`;
    if (has('storm')) b += `<g transform="translate(264 24)"><rect x="8" width="14" height="52" rx="7" fill="#cfe3f5"/><rect x="12" y="20" width="6" height="30" fill="#c8553d"/><circle cx="15" cy="52" r="10" fill="#c8553d"/></g>`;
    if (has('analyst')) b += `<g transform="translate(296 92)"><circle cx="24" cy="16" r="13" fill="#d8a47f"/><path d="M11 14q2-16 16-14t11 14q-10-6-27 0z" fill="#3a2a22"/><path d="M4 62q2-32 20-32t20 32z" fill="#3f9c8b"/><g stroke="#141c2e" fill="none" stroke-width="1.6"><circle cx="19" cy="17" r="4"/><circle cx="30" cy="17" r="4"/></g></g>`;
    b += desk(36, 134);
    if (has('desk2')) b += desk(122, 134);
    if (has('desk3')) b += desk(208, 134);
    if (has('desk4')) b += desk(122, 168);
    if (has('terminal')) b += `<g transform="translate(118 72)"><rect width="56" height="36" rx="4" fill="#0d1426" stroke="#8aa0c8" stroke-width="2"/><path d="M6 26l10-8 8 5 10-14 8 7 8-10" stroke="#46c9a0" stroke-width="2" fill="none"/></g>`;
    if (has('tea')) b += `<g transform="translate(300 152)"><ellipse cx="22" cy="22" rx="18" ry="15" fill="#d9a441"/><path d="M38 18q14-8 14-2-6 4-10 14M6 14q-10 2-4 14" stroke="#d9a441" stroke-width="5" fill="none"/><rect x="14" y="4" width="16" height="5" rx="2" fill="#f2c14e"/><path class="steam" d="M54 8q-6-7 0-13" stroke="#fff" stroke-width="2" fill="none" opacity=".6"/></g>`;
    if (has('clerk')) b += `<g transform="translate(240 80)"><rect width="34" height="44" rx="3" fill="#f6f1e6"/><path d="M6 10h22M6 18h22M6 26h14" stroke="#8a8f9c" stroke-width="2"/><circle cx="24" cy="34" r="7" fill="#c8553d"/></g>`;
    if (has('broker')) b += `<g transform="translate(6 146)"><rect x="6" y="20" width="22" height="30" rx="4" fill="#24344f"/><circle cx="17" cy="11" r="10" fill="#c4895f"/><rect x="4" y="0" width="26" height="5" fill="#141c2e"/></g>`;
    b += `<g transform="translate(330 20)"><path d="M12 0v14" stroke="#d9a441" stroke-width="2"/><path d="M0 30q12-34 24 0z" fill="#d9a441"/><ellipse cx="12" cy="31" rx="8" ry="3" fill="#ffe7a3"/></g>`;
    return svg('0 0 360 200', b, 'office');
  }

  // ---------- little charts ----------
  function spark(data, w, h, col) {
    if (!data || data.length < 2) data = [data && data[0] || 1, data && data[0] || 1];
    const lo = Math.min(...data), hi = Math.max(...data), r = hi - lo || 1;
    const pts = data.map((v, i) => `${((i / (data.length - 1)) * (w - 4) + 2).toFixed(1)},${(h - 3 - ((v - lo) / r) * (h - 6)).toFixed(1)}`).join(' ');
    const c = col || (data[data.length - 1] >= data[0] ? 'var(--up)' : 'var(--down)');
    return `<svg viewBox="0 0 ${w} ${h}" class="spark" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${c}" stroke-width="1.8" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
  }

  // Area chart with min/max labels and an optional goal line.
  function chart(data, opts) {
    opts = opts || {};
    const w = 340, h = opts.h || 130;
    const d = data.length < 2 ? [data[0], data[0]] : data;
    let lo = Math.min(...d, opts.goal || Infinity, opts.floor || Infinity), hi = Math.max(...d, opts.goal || -Infinity);
    const pad = (hi - lo) * 0.12 || hi * 0.02 || 1; lo -= pad; hi += pad;
    const n = Math.max(d.length, opts.span || 0);
    const X = i => 4 + (i / (n - 1 || 1)) * (w - 8);
    const Y = v => h - 4 - ((v - lo) / (hi - lo)) * (h - 8);
    const fmt = opts.fmt || (v => v.toFixed(2));
    const line = d.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ');
    const col = d[d.length - 1] >= d[0] ? 'var(--up)' : 'var(--down)';
    let marks = '';
    for (const [v, label, c] of [[opts.goal, 'goal', 'var(--gold)'], [opts.floor, 'their limit', 'var(--down)']]) {
      if (!v) continue;
      marks += `<line x1="4" x2="${w - 4}" y1="${Y(v)}" y2="${Y(v)}" stroke="${c}" stroke-dasharray="5 5" stroke-width="1.2"/><text x="${w - 6}" y="${Y(v) - 4}" text-anchor="end" fill="${c}">${label} ${fmt(v)}</text>`;
    }
    return `<svg viewBox="0 0 ${w} ${h}" class="chart" role="img" aria-label="History from ${fmt(d[0])} to ${fmt(d[d.length - 1])}">
      <polygon points="${X(0)},${h} ${line} ${X(d.length - 1)},${h}" fill="${col}" opacity=".14"/>
      <polyline points="${line}" fill="none" stroke="${col}" stroke-width="2.2" stroke-linejoin="round"/>
      <circle cx="${X(d.length - 1)}" cy="${Y(d[d.length - 1])}" r="3.5" fill="${col}"/>
      ${marks}<text x="6" y="12">${fmt(Math.max(...d))}</text><text x="6" y="${h - 5}">${fmt(Math.min(...d))}</text></svg>`;
  }

  const ICONS = {
    desk: '<path d="M3 9h18M5 9v11M19 9v11M8 9V5h8v4"/>',
    market: '<path d="M3 20h18M4 16l5-6 4 4 7-9"/>',
    office: '<path d="M4 21V4h11v17M15 10h5v11M3 21h18M8 8h3M8 12h3M8 16h3"/>',
    book: '<path d="M5 4h13a1 1 0 011 1v15H7a2 2 0 01-2-2zM5 18a2 2 0 012-2h12M9 8h6"/>',
    bell: '<path d="M6 17c1-2 1-4 1-7a5 5 0 0110 0c0 3 0 5 1 7zM10 20h4M12 3v2"/>',
    gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.2 2.2M16.2 16.2l2.2 2.2M18.4 5.6l-2.2 2.2M7.8 16.2l-2.2 2.2"/>'
  };
  const icon = k => `<svg viewBox="0 0 24 24" class="icon" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k]}</svg>`;

  CD.art = { portrait, logo, color, skyline, office, spark, chart, icon };
})(typeof window !== 'undefined' ? window : globalThis);
