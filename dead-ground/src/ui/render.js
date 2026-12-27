// Everything drawn on the battlefield canvas. All art is procedural.
(function (DG) {
  'use strict';

  const TS = 32; // pixels per tile on the baked terrain layer

  function hash(x, y, n) {
    let h = (x * 374761393 + y * 668265263 + (n || 0) * 2246822519) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function paintGround(c, map, x, y) {
    const px = x * TS, py = y * TS;
    // Smooth patches of light and dark, without visible block edges.
    const noise = (cx, cy) => {
      const gx = Math.floor(cx / 5), gy = Math.floor(cy / 5), fx = cx / 5 - gx, fy = cy / 5 - gy;
      const top = hash(gx, gy) * (1 - fx) + hash(gx + 1, gy) * fx;
      return top * (1 - fy) + (hash(gx, gy + 1) * (1 - fx) + hash(gx + 1, gy + 1) * fx) * fy;
    };
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      const v = noise(x + i / 4, y + j / 4);
      c.fillStyle = `rgb(${76 + v * 22 | 0},${86 + v * 20 | 0},${49 + v * 14 | 0})`;
      c.fillRect(px + i * TS / 4, py + j * TS / 4, TS / 4, TS / 4);
    }
    for (let i = 0; i < 9; i++) {
      c.fillStyle = hash(x, y, i) > 0.5 ? 'rgba(255,245,200,0.06)' : 'rgba(0,0,0,0.09)';
      c.fillRect(px + hash(x, y, i + 20) * TS, py + hash(x, y, i + 40) * TS, 2 + hash(x, y, i + 60) * 3, 2);
    }
  }

  function paintTile(c, map, x, y) {
    const T = DG.T;
    const t = map.tiles[y * map.w + x];
    const px = x * TS, py = y * TS;
    const at = (i, j) => (i < 0 || j < 0 || i >= map.w || j >= map.h ? -1 : map.tiles[j * map.w + i]);
    paintGround(c, map, x, y);
    const rnd = (n) => hash(x, y, n);
    const disc = (cx, cy, r, col) => { c.fillStyle = col; c.beginPath(); c.arc(cx, cy, r, 0, 6.3); c.fill(); };

    if (t === T.ROAD || t === T.BRIDGE) {
      c.fillStyle = t === T.BRIDGE ? '#7b6a51' : '#7d7259';
      c.fillRect(px, py, TS, TS);
      if (t === T.BRIDGE) {
        c.fillStyle = 'rgba(0,0,0,0.25)';
        for (let i = 0; i < 4; i++) c.fillRect(px, py + i * 8 + 6, TS, 2);
      } else {
        for (let i = 0; i < 12; i++) disc(px + rnd(i) * TS, py + rnd(i + 30) * TS, 1 + rnd(i + 60) * 1.5, rnd(i + 90) > 0.5 ? '#8d8268' : '#6c634d');
      }
    } else if (t === T.WATER) {
      c.fillStyle = '#2f5261'; c.fillRect(px, py, TS, TS);
      c.strokeStyle = 'rgba(180,220,235,0.25)'; c.lineWidth = 1.5;
      for (let i = 0; i < 2; i++) {
        const yy = py + 7 + i * 15 + rnd(i) * 5;
        c.beginPath(); c.moveTo(px + 4, yy); c.quadraticCurveTo(px + 14, yy - 4, px + 26, yy); c.stroke();
      }
      c.fillStyle = 'rgba(190,175,130,0.55)';
      if (at(x, y - 1) !== T.WATER && at(x, y - 1) !== T.BRIDGE) c.fillRect(px, py, TS, 3);
      if (at(x, y + 1) !== T.WATER && at(x, y + 1) !== T.BRIDGE) c.fillRect(px, py + TS - 3, TS, 3);
    } else if (t === T.FIELD) {
      c.fillStyle = '#8a7c3f'; c.fillRect(px, py, TS, TS);
      c.strokeStyle = 'rgba(225,200,110,0.45)'; c.lineWidth = 2;
      for (let i = 0; i < 5; i++) {
        c.beginPath(); c.moveTo(px + 3 + i * 6.5, py + 1); c.lineTo(px + 4 + i * 6.5 + rnd(i) * 2, py + TS - 1); c.stroke();
      }
    } else if (t === T.TREE) {
      disc(px + 19, py + 20, 13, 'rgba(0,0,0,0.3)');
      disc(px + 16 + rnd(1) * 4 - 2, py + 15 + rnd(2) * 4 - 2, 12 + rnd(3) * 3, '#2f4526');
      disc(px + 13, py + 12, 7, '#3d5a2e');
      disc(px + 12 + rnd(4) * 8, py + 10 + rnd(5) * 6, 3.5, '#4c6d37');
    } else if (t === T.WALL) {
      const h = at(x - 1, y) === T.WALL || at(x + 1, y) === T.WALL;
      const v = at(x, y - 1) === T.WALL || at(x, y + 1) === T.WALL;
      const stones = (dx, dy) => {
        for (let i = 0; i < 5; i++) {
          const cx = px + 16 + dx * (i * 6.6 - 13), cy = py + 16 + dy * (i * 6.6 - 13);
          disc(cx + 2, cy + 3, 4.6, 'rgba(0,0,0,0.3)');
          disc(cx, cy, 4.6, rnd(i) > 0.5 ? '#98917f' : '#847e6e');
          disc(cx - 1, cy - 1, 1.8, '#aba493');
        }
      };
      if (h || !v) stones(1, 0);
      if (v) stones(0, 1);
    } else if (t === T.RUBBLE) {
      for (let i = 0; i < 13; i++) {
        const cx = px + 3 + rnd(i) * 26, cy = py + 3 + rnd(i + 20) * 26, s = 2 + rnd(i + 40) * 4;
        c.fillStyle = 'rgba(0,0,0,0.3)'; c.fillRect(cx - s / 2 + 1.5, cy - s / 2 + 2, s, s);
        c.fillStyle = ['#8c8577', '#73695c', '#9b7a62', '#a49d8d'][(rnd(i + 60) * 4) | 0];
        c.fillRect(cx - s / 2, cy - s / 2, s, s);
      }
    } else if (t === T.CRATER) {
      disc(px + 16, py + 16, 14, '#6b5d40');
      disc(px + 16, py + 16, 10.5, '#43382a');
      disc(px + 17, py + 18, 6, '#322a20');
      for (let i = 0; i < 6; i++) disc(px + 16 + Math.cos(i + rnd(i) * 3) * 13, py + 16 + Math.sin(i + rnd(i) * 3) * 13, 1.8, '#7d6c4a');
    } else if (t === T.TRENCH) {
      const joins = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]].filter(([i, j]) => at(x + i, y + j) === T.TRENCH);
      const stroke = (w, col) => {
        c.strokeStyle = col; c.lineWidth = w; c.lineCap = 'round';
        c.beginPath(); c.moveTo(px + 16, py + 16); c.lineTo(px + 16.1, py + 16);
        for (const [i, j] of joins) { c.moveTo(px + 16, py + 16); c.lineTo(px + 16 + i * 17, py + 16 + j * 17); }
        c.stroke();
      };
      stroke(28, '#8a764c'); stroke(21, '#5a4a30'); stroke(14, '#2e261a');
    } else if (t === T.SANDBAG) {
      for (let i = 0; i < 6; i++) {
        const cx = px + 6 + (i % 3) * 10 + (i > 2 ? 3 : 0), cy = py + (i > 2 ? 20 : 11);
        c.fillStyle = 'rgba(0,0,0,0.3)'; c.beginPath(); c.ellipse(cx + 2, cy + 3, 6.5, 4.5, 0, 0, 6.3); c.fill();
        c.fillStyle = rnd(i) > 0.5 ? '#b3a071' : '#9f8c60'; c.beginPath(); c.ellipse(cx, cy, 6.5, 4.5, 0, 0, 6.3); c.fill();
      }
    } else if (t === T.WRECK) {
      disc(px + 16, py + 16, 15, '#2c2a25');
      c.fillStyle = '#4b4339'; c.fillRect(px + 5, py + 7, 22, 18);
      c.fillStyle = '#2a2621'; c.fillRect(px + 10, py + 11, 11, 9);
      c.strokeStyle = '#66594a'; c.lineWidth = 3; c.beginPath(); c.moveTo(px + 16, py + 15); c.lineTo(px + 29, py + 3 + rnd(1) * 8); c.stroke();
    }
  }

  // Simple glyphs that identify what a squad is, used on the map and the HUD.
  function drawIcon(c, role, x, y, s, color) {
    c.save();
    c.translate(x, y);
    c.strokeStyle = color; c.fillStyle = color; c.lineWidth = Math.max(1.4, s * 0.14); c.lineCap = 'round'; c.lineJoin = 'round';
    const line = (...p) => { c.beginPath(); c.moveTo(p[0] * s, p[1] * s); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i] * s, p[i + 1] * s); c.stroke(); };
    const ring = (r) => { c.beginPath(); c.arc(0, 0, r * s, 0, 6.3); c.stroke(); };
    switch (role) {
      case 'line': line(-0.32, 0, 0, -0.28, 0.32, 0); line(-0.32, 0.28, 0, 0, 0.32, 0.28); break;
      case 'mg': line(-0.25, 0.3, -0.25, -0.3); line(0, 0.3, 0, -0.3); line(0.25, 0.3, 0.25, -0.3); break;
      case 'sniper': ring(0.24); line(-0.42, 0, 0.42, 0); line(0, -0.42, 0, 0.42); break;
      case 'at': line(-0.3, 0.3, 0.3, -0.3); line(0.02, -0.34, 0.34, -0.34, 0.34, -0.02); line(-0.34, 0.1, -0.1, 0.34); break;
      case 'engineer': line(-0.3, 0.3, 0.12, -0.12); ring(0); c.beginPath(); c.arc(0.2 * s, -0.2 * s, 0.17 * s, 0.6, 5.5); c.stroke(); break;
      case 'medic': c.fillRect(-0.11 * s, -0.34 * s, 0.22 * s, 0.68 * s); c.fillRect(-0.34 * s, -0.11 * s, 0.68 * s, 0.22 * s); break;
      case 'arty': ring(0.3); c.beginPath(); c.arc(0, 0, 0.11 * s, 0, 6.3); c.fill(); break;
      case 'vehicle': c.strokeRect(-0.36 * s, -0.08 * s, 0.72 * s, 0.3 * s); line(-0.12, -0.08, -0.12, -0.27, 0.14, -0.27, 0.14, -0.08); line(0.14, -0.2, 0.42, -0.2); break;
      case 'officer': c.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = (i % 2 ? 0.17 : 0.4) * s; c.lineTo(Math.cos(a) * r, Math.sin(a) * r); } c.fill(); break;
      case 'assault': c.beginPath(); c.moveTo(0, -0.38 * s); c.lineTo(0.34 * s, 0.28 * s); c.lineTo(0, 0.1 * s); c.lineTo(-0.34 * s, 0.28 * s); c.closePath(); c.fill(); break;
      default: ring(0.25);
    }
    c.restore();
  }

  function createRenderer(canvas, fogLayer) {
    const ctx = canvas.getContext('2d', { alpha: false });
    const R = {
      canvas, ctx, TS,
      cam: { x: 26, y: 62, zoom: 22 },
      w: 0, h: 0, dpr: 1, dprCap: 2, insets: { top: 0, bottom: 0 },
      terrain: null, fog: null, particles: [], tracers: [], blasts: [], markers: [], shake: 0,
      game: null, me: 0,
    };

    R.resize = function () {
      R.dpr = Math.min(R.dprCap, window.devicePixelRatio || 1);
      R.w = canvas.clientWidth; R.h = canvas.clientHeight;
      canvas.width = Math.round(R.w * R.dpr); canvas.height = Math.round(R.h * R.dpr);
      R.clampCamera();
    };

    R.setGame = function (game, me) {
      R.game = game; R.me = me || 0;
      const map = game.map;
      R.terrain = document.createElement('canvas');
      R.terrain.width = map.w * TS; R.terrain.height = map.h * TS;
      const c = R.terrain.getContext('2d');
      for (let y = 0; y < map.h; y++) for (let x = 0; x < map.w; x++) paintTile(c, map, x, y);
      map.dirty = [];
      // As its own page element the fog is stretched by the graphics chip,
      // which is far cheaper than redrawing it over the whole screen.
      R.fog = fogLayer || document.createElement('canvas');
      R.fog.width = map.w * 4; R.fog.height = map.h * 4;
      R.particles = []; R.tracers = []; R.blasts = []; R.markers = [];
      const hq = map.hq[R.me];
      R.cam.x = hq.x; R.cam.y = hq.y - 8;
      R.cam.zoom = Math.max(R.minZoom(), Math.min(30, R.w / 19));
      R.clampCamera();
    };

    R.minZoom = () => (R.game ? Math.max(5, Math.min(R.w / R.game.map.w, R.h / R.game.map.h)) : 5);
    R.clampCamera = function () {
      if (!R.game) return;
      const map = R.game.map, cam = R.cam;
      cam.zoom = Math.max(R.minZoom(), Math.min(64, cam.zoom));
      const hw = R.w / 2 / cam.zoom, hh = R.h / 2 / cam.zoom;
      const padT = R.insets.top / cam.zoom, padB = R.insets.bottom / cam.zoom;
      cam.x = hw * 2 >= map.w ? map.w / 2 : Math.max(hw, Math.min(map.w - hw, cam.x));
      cam.y = hh * 2 >= map.h + padT + padB ? map.h / 2 + (padB - padT) / 2 : Math.max(hh - padT, Math.min(map.h - hh + padB, cam.y));
    };
    R.toWorld = (sx, sy) => ({ x: (sx - R.w / 2) / R.cam.zoom + R.cam.x, y: (sy - R.h / 2) / R.cam.zoom + R.cam.y });
    R.toScreen = (x, y) => ({ x: (x - R.cam.x) * R.cam.zoom + R.w / 2, y: (y - R.cam.y) * R.cam.zoom + R.h / 2 });

    R.marker = (x, y, color) => R.markers.push({ x, y, color, t: 0.9 });

    function puff(x, y, n, color, speed, life, size) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 6.3, v = Math.random() * speed;
        R.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, life: life * (0.5 + Math.random()), size: size * (0.5 + Math.random()), color });
      }
      if (R.particles.length > 700) R.particles.splice(0, R.particles.length - 700);
    }

    R.consume = function (events) {
      const game = R.game, me = R.me;
      for (const e of events) {
        if (e.type === 'shot') {
          if (!R.visibleAt(e.x, e.y) && !R.visibleAt(e.x1, e.y1)) continue;
          R.tracers.push({ x0: e.x, y0: e.y, x1: e.x1, y1: e.y1, t: 0.09, heavy: e.snd === 'hmg' || e.snd === 'cannon' || e.snd === 'sniper' });
          if (e.hit) puff(e.x1, e.y1, 2, '#7e2d22', 1.2, 0.3, 0.09);
          else puff(e.x1, e.y1, 1, '#b8a878', 0.6, 0.35, 0.1);
        } else if (e.type === 'boom') {
          R.blasts.push({ x: e.x, y: e.y, r: e.r, t: 0 });
          puff(e.x, e.y, 10 + (e.r * 5) | 0, '#55493a', e.r * 3, 0.7, 0.22);
          puff(e.x, e.y, 6, '#ffb347', e.r * 2.5, 0.25, 0.2);
          puff(e.x, e.y, 4, 'rgba(70,70,70,0.7)', 0.7, 1.8, 0.5);
          const d = Math.hypot(e.x - R.cam.x, e.y - R.cam.y);
          if (e.r > 1.5 && d < 18) R.shake = Math.min(7, R.shake + e.r * 1.4 * (1 - d / 18));
        } else if (e.type === 'flame') {
          for (let i = 0; i < 6; i++) {
            const a = e.a + (Math.random() - 0.5) * 0.45, v = e.r * (1.5 + Math.random() * 1.6);
            R.particles.push({ x: e.x + Math.cos(e.a) * 0.4, y: e.y + Math.sin(e.a) * 0.4, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, life: 0.3 + Math.random() * 0.25, size: 0.16 + Math.random() * 0.2, color: Math.random() < 0.6 ? '#ff8a1f' : '#ffd34d' });
          }
        } else if (e.type === 'death') {
          if (e.vehicle) continue;
          const c = R.terrain.getContext('2d');
          c.save();
          c.translate(e.x * TS, e.y * TS); c.rotate(Math.random() * 6.3);
          c.fillStyle = 'rgba(90,20,15,0.45)'; c.beginPath(); c.ellipse(1, 1, 8, 6, 0, 0, 6.3); c.fill();
          c.fillStyle = 'rgba(28,30,24,0.75)'; c.fillRect(-6, -2.5, 11, 5);
          c.beginPath(); c.arc(7, 0, 2.8, 0, 6.3); c.fill();
          c.restore();
        } else if (e.type === 'collapse') {
          puff(e.x, e.y, 40, '#8f877a', 5, 1.4, 0.4);
          R.shake = Math.min(8, R.shake + 4);
        } else if (e.type === 'point' && e.by === me) {
          R.marker(game.points[e.id].x, game.points[e.id].y, '#fff');
        }
      }
    };

    // ------------------------------------------------------------ fog of war
    let fogTimer = 0;
    function updateFog(dt) {
      fogTimer -= dt;
      if (fogTimer > 0) return;
      fogTimer = 0.25;
      const c = R.fog.getContext('2d'), game = R.game, map = game.map;
      c.globalCompositeOperation = 'source-over';
      c.clearRect(0, 0, R.fog.width, R.fog.height);
      c.fillStyle = 'rgba(6,10,16,0.46)';
      c.fillRect(0, 0, R.fog.width, R.fog.height);
      c.globalCompositeOperation = 'destination-out';
      const reveal = (x, y, r) => {
        // Cast rays so walls and buildings throw real shadows.
        const N = 36;
        c.beginPath();
        for (let i = 0; i <= N; i++) {
          const a = i / N * 6.2832, dx = Math.cos(a), dy = Math.sin(a);
          let d = 1, block = 0, last = -1;
          for (; d < r; d += 0.8) {
            const tx = (x + dx * d) | 0, ty = (y + dy * d) | 0;
            if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) break;
            const k = ty * map.w + tx;
            if (k === last) continue;
            last = k;
            const s = DG.TILE[map.tiles[k]].sight;
            if (s >= 1) { d += 1.2; break; }
            if (d > 2) block += s;
            if (block >= 1) break;
          }
          const px = (x + dx * d) * 4, py = (y + dy * d) * 4;
          if (i) c.lineTo(px, py); else c.moveTo(px, py);
        }
        c.fill();
      };
      c.fillStyle = 'rgba(0,0,0,1)';
      for (const s of game.squads) if (s.team === R.me && DG.aliveMen(s)) reveal(s.x, s.y, s.def.sight);
      for (const site of DG.supplySites(game, R.me)) reveal(site.x, site.y, 11);
    }
    R.visibleAt = function (x, y) {
      const g = R.game;
      for (const s of g.squads) if (s.team === R.me && Math.hypot(s.x - x, s.y - y) < s.def.sight + 1) return true;
      const hq = g.map.hq[R.me];
      return Math.hypot(hq.x - x, hq.y - y) < 12;
    };

    // ------------------------------------------------------------ pieces
    function drawBuildings(c) {
      const game = R.game, map = game.map;
      for (const b of map.buildings) {
        if (b.ruined) continue;
        const x = b.x * TS, y = b.y * TS, w = b.w * TS, h = b.h * TS;
        let holder = DG.buildingHolder(game, b.id);
        if (holder >= 0 && holder !== R.me && !game.squads.some((s) => s.building === b.id && s.visible[R.me])) holder = -1;
        c.fillStyle = 'rgba(0,0,0,0.32)';
        c.fillRect(x + 8, y + 9, w, h);
        if (b.kind === 'bunker') {
          c.fillStyle = '#8b8d86'; c.fillRect(x, y, w, h);
          c.fillStyle = '#777a72'; c.fillRect(x + 7, y + 7, w - 14, h - 14);
          c.fillStyle = '#23241f';
          c.fillRect(x + 12, y + 2, w - 24, 4); c.fillRect(x + 12, y + h - 6, w - 24, 4);
        } else {
          c.globalAlpha = holder >= 0 ? 0.42 : 1;
          const tones = [['#8e4f39', '#a15c43'], ['#5d626c', '#6f747f'], ['#8a7050', '#9d825f'], ['#6e4a45', '#83595300']];
          const tone = tones[(hash(b.x, b.y) * 3) | 0];
          const horiz = w >= h;
          c.fillStyle = tone[0]; c.fillRect(x, y, w, h);
          c.fillStyle = tone[1]; c.fillRect(x, y, horiz ? w : w / 2, horiz ? h / 2 : h);
          c.strokeStyle = 'rgba(0,0,0,0.22)'; c.lineWidth = 1;
          c.beginPath();
          if (horiz) for (let i = 8; i < w; i += 9) { c.moveTo(x + i, y); c.lineTo(x + i, y + h); }
          else for (let i = 8; i < h; i += 9) { c.moveTo(x, y + i); c.lineTo(x + w, y + i); }
          c.stroke();
          c.strokeStyle = 'rgba(255,255,255,0.3)'; c.lineWidth = 2; c.beginPath();
          if (horiz) { c.moveTo(x + 2, y + h / 2); c.lineTo(x + w - 2, y + h / 2); }
          else { c.moveTo(x + w / 2, y + 2); c.lineTo(x + w / 2, y + h - 2); }
          c.stroke();
          c.fillStyle = '#4b4440'; c.fillRect(x + w * 0.7, y + h * 0.18, 8, 10);
          c.globalAlpha = 1;
        }
        const hurt = b.hp / b.maxHp;
        if (hurt < 0.7) {
          c.fillStyle = 'rgba(15,10,8,0.6)';
          for (let i = 0; i < (1 - hurt) * 9; i++) { c.beginPath(); c.arc(x + hash(b.id, i, 1) * w, y + hash(b.id, i, 2) * h, 4 + hash(b.id, i, 3) * 6, 0, 6.3); c.fill(); }
        }
        c.lineWidth = holder >= 0 ? 3 : 1.5;
        c.strokeStyle = holder >= 0 ? DG.FACTIONS[game.teams[holder].faction].color : 'rgba(0,0,0,0.55)';
        c.strokeRect(x, y, w, h);
      }
    }

    function drawStructures(c) {
      const game = R.game;
      for (const st of game.structures) {
        const x = st.x * TS, y = st.y * TS;
        const col = DG.FACTIONS[game.teams[st.team].faction].color;
        if (st.team !== R.me && (!R.visibleAt(st.x, st.y) || (st.type === 'mine'))) continue;
        if (!st.done) {
          c.setLineDash([6, 5]); c.strokeStyle = col; c.lineWidth = 2;
          c.strokeRect(x - 26, y - 26, 52, 52); c.setLineDash([]);
          c.fillStyle = 'rgba(0,0,0,0.6)'; c.fillRect(x - 26, y + 30, 52, 6);
          c.fillStyle = col; c.fillRect(x - 25, y + 31, 50 * st.progress, 4);
          continue;
        }
        if (st.type === 'fob') {
          c.fillStyle = 'rgba(0,0,0,0.3)'; c.fillRect(x - 26, y - 20, 58, 48);
          c.fillStyle = '#7a7652'; c.fillRect(x - 30, y - 24, 56, 46);
          c.strokeStyle = '#b3a071'; c.lineWidth = 6; c.setLineDash([9, 3]); c.strokeRect(x - 30, y - 24, 56, 46); c.setLineDash([]);
          c.fillStyle = '#5b5a3f'; c.beginPath(); c.moveTo(x - 20, y + 12); c.lineTo(x - 2, y - 14); c.lineTo(x + 16, y + 12); c.fill();
          c.strokeStyle = '#ddd'; c.lineWidth = 2; c.beginPath(); c.moveTo(x + 18, y + 8); c.lineTo(x + 18, y - 34); c.stroke();
          c.fillStyle = col; c.fillRect(x + 19, y - 34, 18, 12);
        } else if (st.type === 'tunnel') {
          c.fillStyle = '#6b5a3c'; c.beginPath(); c.arc(x, y, 22, 0, 6.3); c.fill();
          c.fillStyle = '#15110c'; c.beginPath(); c.arc(x, y + 2, 12, 0, 6.3); c.fill();
          c.strokeStyle = col; c.lineWidth = 3; c.beginPath(); c.arc(x, y + 2, 14, Math.PI, 0); c.stroke();
        }
      }
      for (const mine of game.mines) {
        if (mine.team !== R.me && !mine.spotted) continue;
        const x = mine.x * TS, y = mine.y * TS;
        c.fillStyle = '#222'; c.beginPath(); c.arc(x, y, 6, 0, 6.3); c.fill();
        c.fillStyle = mine.team === R.me ? '#d8c24a' : '#e33'; c.beginPath(); c.arc(x, y, 2.5, 0, 6.3); c.fill();
      }
    }

    function drawSoldier(c, game, s, m, alpha) {
      const f = DG.FACTIONS[game.teams[s.team].faction];
      const x = (m.px === undefined ? m.x : m.px + (m.x - m.px) * alpha) * TS;
      const y = (m.py === undefined ? m.y : m.py + (m.y - m.py) * alpha) * TS;
      const a = m.facing;
      const prone = m.supp > 55 && m.still > 0.2;
      const w = m.weapons[0].w;
      c.save();
      c.translate(x, y);
      c.fillStyle = 'rgba(0,0,0,0.35)'; c.beginPath(); c.ellipse(2.5, 3.5, 7.5, 6, 0, 0, 6.3); c.fill();
      c.rotate(a);
      if (s.hidden && s.team === R.me) c.globalAlpha = 0.55;
      // weapon
      const long = w.snd === 'hmg' || w.indirect ? 15 : w.atOnly ? 14 : w.snd === 'sniper' || w.snd === 'mg' ? 13 : w.snd === 'smg' ? 8 : 11;
      c.strokeStyle = '#15140f'; c.lineWidth = w.atOnly || w.indirect ? 4.5 : w.snd === 'hmg' || w.flame ? 3.5 : 2.4;
      c.beginPath(); c.moveTo(1, 2.5); c.lineTo(long, 2.5); c.stroke();
      // body and helmet
      c.fillStyle = f.dark; c.beginPath(); c.ellipse(0, 0, prone ? 9 : 5.5, prone ? 4.8 : 6.8, 0, 0, 6.3); c.fill();
      c.strokeStyle = f.color; c.lineWidth = 1.8; c.stroke();
      c.fillStyle = f.helmet; c.beginPath(); c.arc(prone ? 3 : 0.5, 0, 3.6, 0, 6.3); c.fill();
      if (game.time - m.flash < 0.09 && !w.lob) {
        c.fillStyle = '#ffe58a'; c.beginPath(); c.moveTo(long, 2.5); c.lineTo(long + 9, -0.5); c.lineTo(long + 9, 5.5); c.fill();
      }
      c.restore();
    }

    function drawVehicle(c, game, s, alpha) {
      const m = s.men[0];
      if (!m.alive) return;
      const f = DG.FACTIONS[game.teams[s.team].faction];
      const x = (m.px === undefined ? m.x : m.px + (m.x - m.px) * alpha) * TS;
      const y = (m.py === undefined ? m.y : m.py + (m.y - m.py) * alpha) * TS;
      if (s.heading === undefined || m.still === 0) s.heading = m.facing;
      const tank = s.key === 'd_mauler', truck = s.key === 'f_technical';
      const L = tank ? 62 : truck ? 40 : 52, W = tank ? 36 : truck ? 22 : 30;
      c.save(); c.translate(x, y);
      c.fillStyle = 'rgba(0,0,0,0.35)'; c.save(); c.translate(5, 7); c.rotate(s.heading); c.fillRect(-L / 2, -W / 2, L, W); c.restore();
      c.rotate(s.heading);
      c.fillStyle = '#1d1c18';
      if (truck) for (const [i, j] of [[-14, -13], [10, -13], [-14, 8], [10, 8]]) c.fillRect(i, j, 9, 5);
      else { c.fillRect(-L / 2, -W / 2, L, 7); c.fillRect(-L / 2, W / 2 - 7, L, 7); }
      c.fillStyle = f.dark; c.fillRect(-L / 2 + 2, -W / 2 + 4, L - 4, W - 8);
      c.fillStyle = 'rgba(255,255,255,0.13)'; c.fillRect(L / 2 - 14, -W / 2 + 5, 10, W - 10);
      c.strokeStyle = f.color; c.lineWidth = 2; c.strokeRect(-L / 2 + 2, -W / 2 + 4, L - 4, W - 8);
      c.restore();
      const turret = game.time - m.flash < 2 ? m.facing : s.heading;
      c.save(); c.translate(x, y); c.rotate(turret);
      c.strokeStyle = '#1d1c18'; c.lineWidth = tank ? 7 : 4;
      c.beginPath(); c.moveTo(0, 0); c.lineTo(tank ? 46 : 28, 0); c.stroke();
      c.fillStyle = f.color; c.beginPath(); c.arc(0, 0, tank ? 13 : truck ? 6 : 10, 0, 6.3); c.fill();
      c.fillStyle = f.dark; c.beginPath(); c.arc(-2, 0, tank ? 7 : 4, 0, 6.3); c.fill();
      if (game.time - m.flash < 0.12) { c.fillStyle = '#ffe58a'; c.beginPath(); c.arc(tank ? 52 : 34, 0, tank ? 10 : 5, 0, 6.3); c.fill(); }
      c.restore();
    }

    function drawBadge(c, game, s, selected) {
      const me = s.team === R.me;
      const f = DG.FACTIONS[game.teams[s.team].faction];
      const p = R.toScreen(s.x, s.y);
      if (p.x < -40 || p.y < -40 || p.x > R.w + 40 || p.y > R.h + 40) return;
      const size = selected ? 26 : 22;
      const bx = p.x, by = p.y - Math.max(20, R.cam.zoom * 1.5);
      c.save();
      c.fillStyle = s.broken ? '#eee' : me ? f.dark : '#4a0f0f';
      c.strokeStyle = selected ? '#fff' : me ? f.color : '#ff5a4d';
      c.lineWidth = selected ? 2.5 : 1.8;
      c.beginPath();
      if (me) c.roundRect(bx - size / 2, by - size / 2, size, size, 6);
      else { c.moveTo(bx, by - size * 0.62); c.lineTo(bx + size * 0.62, by); c.lineTo(bx, by + size * 0.62); c.lineTo(bx - size * 0.62, by); c.closePath(); }
      c.fill(); c.stroke();
      drawIcon(c, s.def.role, bx, by, size * 0.82, s.broken ? '#333' : '#fff');
      // strength bar
      const full = DG.fullSize(s), n = DG.aliveMen(s);
      const frac = s.def.vehicle ? s.men[0].hp / s.def.hp : n / full;
      const barW = size + 4, barY = by + size / 2 + (me ? 2 : 6);
      c.fillStyle = 'rgba(0,0,0,0.65)'; c.fillRect(bx - barW / 2, barY, barW, 4);
      c.fillStyle = frac > 0.6 ? '#6ddc5a' : frac > 0.3 ? '#f2c94c' : '#ff5a4d';
      c.fillRect(bx - barW / 2 + 0.5, barY + 0.5, (barW - 1) * frac, 3);
      if (me && !s.def.vehicle && s.morale < 95) {
        c.fillStyle = 'rgba(0,0,0,0.65)'; c.fillRect(bx - barW / 2, barY + 5, barW, 3);
        c.fillStyle = '#7fc8ff'; c.fillRect(bx - barW / 2 + 0.5, barY + 5.5, (barW - 1) * s.morale / 100, 2);
      }
      let tag = s.broken ? 'BROKEN' : s.supp > 70 ? 'PINNED' : '';
      if (!tag && me) tag = s.reinforcing ? 'REFILL' : s.digT >= 0 ? 'DIGGING' : s.ammo < 0.15 ? 'LOW AMMO' : s.job ? 'BUILDING' : '';
      if (tag) {
        c.font = '700 9px system-ui, sans-serif'; c.textAlign = 'center';
        const tw = c.measureText(tag).width + 8;
        c.fillStyle = s.broken || s.supp > 70 ? '#ffdf5e' : '#cfe3ff';
        c.fillRect(bx - tw / 2, by - size / 2 - 14, tw, 11);
        c.fillStyle = '#111'; c.fillText(tag, bx, by - size / 2 - 5.5);
      }
      if (s.vet) {
        c.fillStyle = '#ffd34d';
        for (let i = 0; i < s.vet; i++) c.fillRect(bx + size / 2 + 2, by - size / 2 + i * 5, 5, 3);
      }
      c.restore();
    }

    function drawPoints(c, game) {
      const zoom = R.cam.zoom;
      for (const p of game.points) {
        const s = R.toScreen(p.x, p.y);
        const col = p.owner < 0 ? '#d8d8d0' : DG.FACTIONS[game.teams[p.owner].faction].color;
        const r = DG.RULES.captureRadius * zoom;
        c.strokeStyle = col; c.globalAlpha = 0.55; c.lineWidth = 2; c.setLineDash([8, 8]);
        c.beginPath(); c.arc(s.x, s.y, r, 0, 6.3); c.stroke(); c.setLineDash([]); c.globalAlpha = 1;
        c.strokeStyle = '#e8e4d6'; c.lineWidth = 2; c.beginPath(); c.moveTo(s.x, s.y + 4); c.lineTo(s.x, s.y - 24); c.stroke();
        c.fillStyle = col; c.beginPath(); c.moveTo(s.x + 1, s.y - 24); c.lineTo(s.x + 20, s.y - 19); c.lineTo(s.x + 1, s.y - 13); c.fill();
        if (p.progress > 0 && p.capturing >= 0) {
          c.strokeStyle = DG.FACTIONS[game.teams[p.capturing].faction].color; c.lineWidth = 4;
          c.beginPath(); c.arc(s.x, s.y, 11, -Math.PI / 2, -Math.PI / 2 + p.progress * 6.283); c.stroke();
        }
        if (zoom > 13) {
          c.font = '600 11px system-ui, sans-serif'; c.textAlign = 'center';
          c.fillStyle = 'rgba(0,0,0,0.65)'; c.fillText(p.name + (p.contested ? ' ⚔' : ''), s.x + 1, s.y + 18);
          c.fillStyle = col; c.fillText(p.name + (p.contested ? ' ⚔' : ''), s.x, s.y + 17);
        }
      }
    }

    R.draw = function (view, dt, alpha) {
      const game = R.game;
      if (!game) return;
      const map = game.map, c = ctx, cam = R.cam;
      if (map.dirty && map.dirty.length) {
        const tc = R.terrain.getContext('2d');
        const done = new Set();
        for (const k of map.dirty) {
          const x = k % map.w, y = (k / map.w) | 0;
          // Neighbours too, so joined shapes (trenches, walls) stay connected.
          for (let j = y - 1; j <= y + 1; j++) for (let i = x - 1; i <= x + 1; i++) {
            const n = j * map.w + i;
            if (i < 0 || j < 0 || i >= map.w || j >= map.h || done.has(n)) continue;
            if (n !== k && map.tiles[n] !== DG.T.TRENCH && map.tiles[n] !== DG.T.WALL) continue;
            done.add(n);
            paintTile(tc, map, i, j);
          }
        }
        map.dirty = [];
      }
      updateFog(dt);

      R.shake = Math.max(0, R.shake - dt * 22);
      const sx = (Math.random() - 0.5) * R.shake, sy = (Math.random() - 0.5) * R.shake;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.fillStyle = '#10140f'; c.fillRect(0, 0, canvas.width, canvas.height);
      const scale = cam.zoom / TS * R.dpr;
      c.setTransform(scale, 0, 0, scale, (R.w / 2 - cam.x * cam.zoom + sx) * R.dpr, (R.h / 2 - cam.y * cam.zoom + sy) * R.dpr);
      c.drawImage(R.terrain, 0, 0);

      drawStructures(c);

      // Soldiers in the open, then roofs, then soldiers inside buildings.
      const shown = game.squads.filter((s) => s.team === R.me || s.visible[R.me]);
      for (const s of shown) {
        if (s.building >= 0) continue;
        if (s.def.vehicle) drawVehicle(c, game, s, alpha);
        else for (const m of s.men) {
          if (m.alive) drawSoldier(c, game, s, m, alpha);
          else if (m.down > 0) {
            c.fillStyle = 'rgba(120,25,20,0.55)'; c.beginPath(); c.arc(m.x * TS, m.y * TS, 8, 0, 6.3); c.fill();
            c.fillStyle = '#fff'; c.fillRect(m.x * TS - 1.5, m.y * TS - 5, 3, 10); c.fillRect(m.x * TS - 5, m.y * TS - 1.5, 10, 3);
          }
        }
      }
      drawBuildings(c);
      for (const s of shown) if (s.building >= 0) for (const m of s.men) if (m.alive) drawSoldier(c, game, s, m, alpha);

      // Projectiles
      for (const p of game.projectiles) {
        const f = Math.min(1, (p.t + alpha * DG.RULES.dt) / p.dur);
        const x = (p.x0 + (p.x1 - p.x0) * f) * TS;
        let y = (p.y0 + (p.y1 - p.y0) * f) * TS;
        const lift = p.w.lob ? Math.sin(f * Math.PI) * (p.w.indirect ? 110 : 34) : 0;
        if (lift) { c.fillStyle = 'rgba(0,0,0,0.35)'; c.beginPath(); c.arc(x, y, 3, 0, 6.3); c.fill(); }
        y -= lift;
        if (p.w.snd === 'rocket' || p.key === 'tankgun') {
          c.strokeStyle = 'rgba(255,200,110,0.85)'; c.lineWidth = 3;
          const a = Math.atan2(p.y1 - p.y0, p.x1 - p.x0);
          c.beginPath(); c.moveTo(x - Math.cos(a) * 18, y - Math.sin(a) * 18); c.lineTo(x, y); c.stroke();
        }
        c.fillStyle = p.w.fire ? '#ff9a2e' : '#1b1a15'; c.beginPath(); c.arc(x, y, p.w.indirect ? 5 : 3.5, 0, 6.3); c.fill();
      }

      c.lineCap = 'round';
      for (let i = R.tracers.length - 1; i >= 0; i--) {
        const t = R.tracers[i];
        t.t -= dt;
        if (t.t <= 0) { R.tracers.splice(i, 1); continue; }
        c.strokeStyle = t.heavy ? 'rgba(255,215,120,0.95)' : 'rgba(255,240,180,0.7)';
        c.lineWidth = t.heavy ? 2.6 : 1.5;
        const k = 1 - t.t / 0.09;
        const a = k * 0.6, b = Math.min(1, a + 0.45);
        c.beginPath();
        c.moveTo((t.x0 + (t.x1 - t.x0) * a) * TS, (t.y0 + (t.y1 - t.y0) * a) * TS);
        c.lineTo((t.x0 + (t.x1 - t.x0) * b) * TS, (t.y0 + (t.y1 - t.y0) * b) * TS);
        c.stroke();
      }

      for (const z of game.zones) {
        const age = game.time - z.born;
        if (z.type === 'smoke') {
          for (let i = 0; i < 7; i++) {
            const a = i * 0.9 + age * 0.12;
            c.fillStyle = `rgba(205,208,200,${0.34 * Math.min(1, z.t / 3)})`;
            c.beginPath(); c.arc((z.x + Math.cos(a) * z.r * 0.45) * TS, (z.y + Math.sin(a * 1.3) * z.r * 0.4) * TS, z.r * TS * 0.55 * Math.min(1, age + 0.3), 0, 6.3); c.fill();
          }
        } else {
          for (let i = 0; i < 9; i++) {
            const a = i * 0.7;
            c.fillStyle = i % 2 ? 'rgba(255,140,30,0.7)' : 'rgba(255,210,70,0.6)';
            c.beginPath(); c.arc((z.x + Math.cos(a) * z.r * 0.6 * hash(i, 1)) * TS, (z.y + Math.sin(a) * z.r * 0.6) * TS, 5 + Math.abs(Math.sin(age * 9 + i)) * 7, 0, 6.3); c.fill();
          }
        }
      }

      for (let i = R.blasts.length - 1; i >= 0; i--) {
        const b = R.blasts[i];
        b.t += dt;
        if (b.t > 0.35) { R.blasts.splice(i, 1); continue; }
        const k = b.t / 0.35;
        c.fillStyle = `rgba(255,${200 - k * 120 | 0},80,${0.85 * (1 - k)})`;
        c.beginPath(); c.arc(b.x * TS, b.y * TS, b.r * TS * (0.35 + k * 0.6), 0, 6.3); c.fill();
      }
      for (let i = R.particles.length - 1; i >= 0; i--) {
        const p = R.particles[i];
        p.t += dt;
        if (p.t > p.life) { R.particles.splice(i, 1); continue; }
        p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 1 - 3 * dt; p.vy *= 1 - 3 * dt;
        c.globalAlpha = 1 - p.t / p.life;
        c.fillStyle = p.color; c.beginPath(); c.arc(p.x * TS, p.y * TS, p.size * TS, 0, 6.3); c.fill();
      }
      c.globalAlpha = 1;

      if (fogLayer) {
        fogLayer.style.transform = `translate(${R.w / 2 - cam.x * cam.zoom + sx}px, ${R.h / 2 - cam.y * cam.zoom + sy}px) scale(${cam.zoom / 4})`;
      } else c.drawImage(R.fog, 0, 0, map.w * TS, map.h * TS);

      // ---- overlay in screen coordinates
      c.setTransform(R.dpr, 0, 0, R.dpr, 0, 0);
      drawPoints(c, game);

      for (const id of view.selected) {
        const s = DG.squadById(game, id);
        if (!s) continue;
        const p = R.toScreen(s.x, s.y);
        if (s.order.type !== 'hold') {
          const d = R.toScreen(s.order.x, s.order.y);
          c.strokeStyle = s.order.type === 'retreat' ? '#f2c94c' : s.order.type === 'move' ? '#9fd8ff' : '#8cf07a';
          c.lineWidth = 2; c.setLineDash([6, 6]);
          c.beginPath(); c.moveTo(p.x, p.y);
          if (s.path) for (let i = s.pathI; i < s.path.length; i++) { const w = R.toScreen(s.path[i].x, s.path[i].y); c.lineTo(w.x, w.y); }
          else c.lineTo(d.x, d.y);
          c.stroke(); c.setLineDash([]);
          c.beginPath(); c.arc(d.x, d.y, 7, 0, 6.3); c.stroke();
        }
        const reach = Math.max(...s.men.filter((m) => m.alive).map((m) => m.weapons[0].w.range), 0);
        c.strokeStyle = 'rgba(255,255,255,0.22)'; c.lineWidth = 1;
        c.beginPath(); c.arc(p.x, p.y, reach * cam.zoom, 0, 6.3); c.stroke();
      }

      for (const s of shown) if (DG.aliveMen(s)) drawBadge(c, game, s, view.selected.has(s.id));

      for (const st of game.strikes) {
        if (st.team !== R.me && st.t < 0) continue;
        const p = R.toScreen(st.x, st.y);
        const col = st.team === R.me ? '#8cf07a' : '#ff5a4d';
        c.strokeStyle = col; c.lineWidth = 2;
        const r = (st.id === 'barrage' ? 5 : st.id === 'airstrike' ? 6 : 1.5) * cam.zoom;
        c.beginPath();
        if (st.id === 'airstrike') {
          c.moveTo(p.x - Math.cos(st.angle) * r, p.y - Math.sin(st.angle) * r);
          c.lineTo(p.x + Math.cos(st.angle) * r, p.y + Math.sin(st.angle) * r);
          c.lineWidth = cam.zoom * 2.5; c.globalAlpha = 0.25;
        } else c.arc(p.x, p.y, r, 0, 6.3);
        c.stroke(); c.globalAlpha = 1;
      }

      for (let i = R.markers.length - 1; i >= 0; i--) {
        const m = R.markers[i];
        m.t -= dt;
        if (m.t <= 0) { R.markers.splice(i, 1); continue; }
        const p = R.toScreen(m.x, m.y);
        c.strokeStyle = m.color; c.globalAlpha = Math.min(1, m.t * 2); c.lineWidth = 2.5;
        c.beginPath(); c.arc(p.x, p.y, 6 + m.t * 18, 0, 6.3); c.stroke(); c.globalAlpha = 1;
      }

      if (view.box) {
        const b = view.box;
        c.fillStyle = 'rgba(140,240,122,0.14)'; c.strokeStyle = '#8cf07a'; c.lineWidth = 1.5;
        c.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0); c.strokeRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
      }
      if (view.drag) {
        c.strokeStyle = '#8cf07a'; c.lineWidth = 3; c.setLineDash([8, 6]);
        c.beginPath(); c.moveTo(view.drag.x0, view.drag.y0); c.lineTo(view.drag.x1, view.drag.y1); c.stroke(); c.setLineDash([]);
        c.beginPath(); c.arc(view.drag.x1, view.drag.y1, 12, 0, 6.3); c.stroke();
      }
    };

    R.drawMinimap = function (mc) {
      const game = R.game;
      if (!game) return;
      const map = game.map, c = mc.getContext('2d');
      const k = mc.width / map.w;
      c.drawImage(R.terrain, 0, 0, mc.width, mc.height);
      c.drawImage(R.fog, 0, 0, mc.width, mc.height);
      c.fillStyle = '#d9d3c0';
      for (const b of map.buildings) if (!b.ruined) c.fillRect(b.x * k, b.y * k, b.w * k, b.h * k);
      for (const p of game.points) {
        c.fillStyle = p.owner < 0 ? '#ddd' : DG.FACTIONS[game.teams[p.owner].faction].color;
        c.beginPath(); c.arc(p.x * k, p.y * k, 4.5, 0, 6.3); c.fill();
        c.strokeStyle = '#000'; c.lineWidth = 1; c.stroke();
      }
      for (const s of game.squads) {
        if (s.team !== R.me && !s.visible[R.me]) continue;
        c.fillStyle = s.team === R.me ? '#9dff8a' : '#ff5a4d';
        const r = s.def.vehicle ? 3.5 : 2.5;
        c.fillRect(s.x * k - r, s.y * k - r, r * 2, r * 2);
      }
      const a = R.toWorld(0, 0), b = R.toWorld(R.w, R.h);
      c.strokeStyle = '#fff'; c.lineWidth = 1.5;
      c.strokeRect(a.x * k, a.y * k, (b.x - a.x) * k, (b.y - a.y) * k);
    };

    return R;
  }

  DG.createRenderer = createRenderer;
  DG.drawIcon = drawIcon;
})(typeof globalThis.DG === 'object' ? globalThis.DG : (globalThis.DG = {}));
