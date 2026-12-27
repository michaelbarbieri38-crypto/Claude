// Map tiles and the procedural, rotationally symmetric battlefield generator.
(function (DG) {
  'use strict';

  const T = {
    GROUND: 0, ROAD: 1, TREE: 2, WALL: 3, RUBBLE: 4, CRATER: 5, TRENCH: 6,
    BUILDING: 7, WATER: 8, SANDBAG: 9, FIELD: 10, WRECK: 11, BRIDGE: 12,
  };

  // cover: protection when standing on the tile. edge: protection when the tile is
  // between a soldier and the shooter. sight: how much the tile blocks vision.
  // move: path cost (0 = impassable). veh: vehicle path cost.
  const TILE = [];
  const def = (id, cover, edge, sight, move, veh) => { TILE[id] = { cover, edge, sight, move, veh }; };
  def(T.GROUND,   0.0,  0.0,  0,    1,    1);
  def(T.ROAD,     0.0,  0.0,  0,    0.8,  0.65);
  def(T.TREE,     0.30, 0.28, 0.34, 1.35, 0);
  def(T.WALL,     0.0,  0.55, 0.12, 2.2,  2.2);
  def(T.RUBBLE,   0.42, 0.25, 0.05, 1.6,  2.0);
  def(T.CRATER,   0.45, 0.0,  0,    1.3,  1.4);
  def(T.TRENCH,   0.68, 0.0,  0,    1.1,  2.5);
  def(T.BUILDING, 0.62, 0.55, 1,    0,    0);
  def(T.WATER,    0.0,  0.0,  0,    0,    0);
  def(T.SANDBAG,  0.20, 0.62, 0,    1.6,  2.0);
  def(T.FIELD,    0.16, 0.0,  0.07, 1.05, 1);
  def(T.WRECK,    0.20, 0.60, 0.25, 2.0,  2.5);
  def(T.BRIDGE,   0.0,  0.0,  0,    0.85, 0.8);

  const W = 52, H = 76;
  const THEMES = ['village', 'fields', 'town', 'river'];

  function createMap(seed, theme) {
    const rng = DG.makeRng(seed * 7 + 11);
    theme = theme && theme !== 'random' ? theme : rng.pick(THEMES);
    const tiles = new Uint8Array(W * H);
    const buildings = [];
    const map = { w: W, h: H, tiles, theme, seed, buildings, points: [], hq: [], version: 1, buildingAt: new Int16Array(W * H).fill(-1) };

    const idx = (x, y) => y * W + x;
    const inb = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
    const get = (x, y) => (inb(x, y) ? tiles[idx(x, y)] : T.WATER);
    // Every feature is placed twice, rotated 180 degrees, so neither side is favoured.
    const set = (x, y, t) => {
      if (!inb(x, y)) return;
      tiles[idx(x, y)] = t;
      tiles[idx(W - 1 - x, H - 1 - y)] = t;
    };

    const cx = W / 2, cy = H / 2;
    const HQy = H - 5;
    const points = [
      { x: cx, y: cy, name: 'Crossroads' },
      { x: 9.5, y: cy + 9.5, name: 'West Farm' },
      { x: W - 9.5, y: cy - 9.5, name: 'East Farm' },
      { x: W - 13.5, y: cy + 17.5, name: 'South Mill' },
      { x: 13.5, y: cy - 17.5, name: 'North Mill' },
    ];

    const clearOfHQ = (x, y) => !(Math.abs(x - cx) < 8 && (y > H - 11 || y < 10));
    const clearOfPoints = (x, y, r) => points.every((p) => Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y) > r);

    // Fields (soft cover in open ground)
    const fieldCount = theme === 'fields' ? 14 : theme === 'town' ? 3 : 7;
    for (let i = 0; i < fieldCount; i++) {
      const fx = rng.int(1, W - 10), fy = rng.int(H / 2, H - 12), fw = rng.int(4, 9), fh = rng.int(3, 6);
      for (let y = fy; y < fy + fh; y++) for (let x = fx; x < fx + fw; x++) if (get(x, y) === T.GROUND) set(x, y, T.FIELD);
      // hedgerow / stone wall on one side, with gaps
      if (rng.chance(0.7)) {
        const wy = rng.chance(0.5) ? fy - 1 : fy + fh;
        for (let x = fx; x < fx + fw; x++) if (!rng.chance(0.22) && clearOfHQ(x, wy)) set(x, wy, T.WALL);
      }
    }

    // Roads
    const roadX = Math.floor(cx) - 1;
    const bend = rng.int(-6, 6);
    for (let y = H / 2; y < H; y++) {
      const f = (y - H / 2) / (H / 2);
      const off = Math.round(Math.sin(f * Math.PI) * bend);
      set(roadX + off, y, T.ROAD);
      set(roadX + off + 1, y, T.ROAD);
    }
    const crossY = Math.floor(cy);
    for (let x = 0; x < W / 2 + 1; x++) set(x, crossY, T.ROAD);

    // River across the middle with bridges
    const bridgeXs = [];
    if (theme === 'river') {
      const bx = [rng.int(8, 13), Math.floor(cx) - 2];
      bridgeXs.push(...bx);
      for (let x = 0; x < W; x++) {
        const wob = x < W / 2 ? Math.round(Math.sin(x * 0.28) * 1.2) : 0;
        for (let y = crossY - 2 + wob; y <= crossY - 1 + wob; y++) set(x, y, T.WATER);
      }
      const bridge = (bxx) => {
        for (let x = bxx; x < bxx + 4; x++) for (let y = crossY - 4; y < crossY + 4; y++) {
          if (get(x, y) === T.WATER) set(x, y, T.BRIDGE);
        }
      };
      bx.forEach(bridge);
    }

    // Buildings
    function freeRect(x, y, w, h) {
      for (let j = y - 1; j <= y + h; j++) for (let i = x - 1; i <= x + w; i++) {
        const t = get(i, j);
        if (!inb(i, j) || t === T.BUILDING || t === T.ROAD || t === T.WATER || t === T.BRIDGE) return false;
        if (!clearOfHQ(i, j) || !clearOfPoints(i, j, 2.4)) return false;
      }
      // keep the two halves from overlapping
      if (y + h >= H / 2 - 1 && y - 1 <= H / 2) {
        const mx = W - x - w, my = H - y - h;
        if (!(mx >= x + w + 1 || x >= mx + w + 1 || my >= y + h + 1 || y >= my + h + 1)) return false;
      }
      return true;
    }
    function addBuilding(x, y, w, h, kind) {
      const pair = [[x, y], [W - x - w, H - y - h]];
      for (const [bx, by] of pair) {
        const id = buildings.length;
        const b = { id, x: bx, y: by, w, h, kind: kind || 'house', hp: 90 * w * h, maxHp: 90 * w * h, ruined: false };
        buildings.push(b);
        for (let j = by; j < by + h; j++) for (let i = bx; i < bx + w; i++) {
          tiles[idx(i, j)] = T.BUILDING;
          map.buildingAt[idx(i, j)] = id;
        }
      }
    }
    const around = (p, count, spread) => {
      let placed = 0;
      for (let tries = 0; tries < 200 && placed < count; tries++) {
        const w = rng.int(3, 5), h = rng.int(2, 4);
        const x = Math.round(p.x + rng.range(-spread, spread) - w / 2);
        const y = Math.round(p.y + rng.range(-spread, spread) - h / 2);
        if (freeRect(x, y, w, h)) { addBuilding(x, y, w, h); placed++; }
      }
    };
    const perPoint = theme === 'town' ? 6 : theme === 'village' ? 4 : 2;
    around(points[0], theme === 'town' ? 6 : 3, theme === 'town' ? 11 : 8);
    around(points[1], perPoint, 7);
    around(points[3], perPoint, 7);
    if (theme === 'town') around({ x: cx, y: cy + 14 }, 8, 14);
    if (theme === 'village') around({ x: cx + 5, y: cy + 11 }, 3, 8);

    // Tree clusters
    const groves = theme === 'fields' ? 16 : theme === 'town' ? 8 : 18;
    for (let i = 0; i < groves; i++) {
      const gx = rng.int(0, W - 1), gy = rng.int(H / 2, H - 1), r = rng.range(1, 3.4);
      for (let y = Math.floor(gy - r); y <= gy + r; y++) for (let x = Math.floor(gx - r); x <= gx + r; x++) {
        const t = get(x, y);
        if ((t === T.GROUND || t === T.FIELD) && Math.hypot(x - gx, y - gy) <= r && rng.chance(0.55) && clearOfHQ(x, y)) set(x, y, T.TREE);
      }
    }

    // Craters, rubble and stray walls so there is always something to crawl behind
    for (let i = 0; i < 70; i++) {
      const x = rng.int(0, W - 1), y = rng.int(H / 2, H - 9);
      if (get(x, y) === T.GROUND || get(x, y) === T.FIELD) set(x, y, rng.chance(0.55) ? T.CRATER : T.RUBBLE);
    }
    for (let i = 0; i < (theme === 'town' ? 18 : 10); i++) {
      const x = rng.int(2, W - 6), y = rng.int(H / 2, H - 12), len = rng.int(2, 5), horiz = rng.chance(0.7);
      for (let k = 0; k < len; k++) {
        const xx = x + (horiz ? k : 0), yy = y + (horiz ? 0 : k);
        if (get(xx, yy) === T.GROUND && clearOfHQ(xx, yy)) set(xx, yy, T.WALL);
      }
    }

    // A little cover ringing every capture point
    for (const p of [points[0], points[1], points[3]]) {
      for (let i = 0; i < 9; i++) {
        const a = rng.range(0, Math.PI * 2), r = rng.range(1.5, 4);
        const x = Math.floor(p.x + Math.cos(a) * r), y = Math.floor(p.y + Math.sin(a) * r);
        const t = get(x, y);
        if (t === T.GROUND || t === T.FIELD || t === T.ROAD) set(x, y, rng.pick([T.CRATER, T.RUBBLE, T.SANDBAG, T.WALL]));
      }
    }

    map.points = points.map((p, i) => ({ id: i, x: p.x, y: p.y, name: p.name, owner: -1, capturing: -1, progress: 0, contested: false }));
    map.hq = [{ x: cx, y: HQy }, { x: cx, y: H - HQy }];
    ensureConnected(map);
    return map;
  }

  // Carve a way through if random scatter has walled off an objective.
  function ensureConnected(map) {
    const goals = [...map.points, map.hq[1]];
    for (const g of goals) {
      for (const vehicle of [false, true]) {
        const path = DG.findPath(map, map.hq[0].x, map.hq[0].y, g.x, g.y, vehicle);
        if (path) continue;
        let x = map.hq[0].x, y = map.hq[0].y;
        for (let i = 0; i < 300 && Math.hypot(g.x - x, g.y - y) > 1; i++) {
          const a = Math.atan2(g.y - y, g.x - x);
          x += Math.cos(a) * 0.7; y += Math.sin(a) * 0.7;
          for (let dx = -1; dx <= 0; dx++) for (let dy = -1; dy <= 0; dy++) {
            const tx = Math.floor(x) + dx, ty = Math.floor(y) + dy;
            if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) continue;
            const k = ty * map.w + tx, m = (map.h - 1 - ty) * map.w + (map.w - 1 - tx);
            for (const c of [k, m]) {
              const t = map.tiles[c];
              if (t === T.WATER) map.tiles[c] = T.BRIDGE;
              else if (t === T.TREE || t === T.WALL) map.tiles[c] = T.GROUND;
            }
          }
        }
      }
    }
  }

  DG.T = T;
  DG.TILE = TILE;
  DG.THEMES = THEMES;
  DG.createMap = createMap;
})(typeof globalThis.DG === 'object' ? globalThis.DG : (globalThis.DG = {}));
