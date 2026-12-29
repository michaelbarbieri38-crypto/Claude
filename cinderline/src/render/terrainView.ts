import * as THREE from 'three';
import type { TerrainId } from '../sim/data';
import { CHUNK, type Grid } from '../sim/grid';
import { makeRng } from '../sim/rng';
import { pbr } from './materials';
import type { SurfaceName } from './surfaces';

export const LEVEL_HEIGHT = 0.55;
const WATER_Y = -0.45;
const FORD_Y = -0.42;
/** How deep soldiers stand in the ford. */
const WADE_Y = -0.25;
/** Props are rebuilt at most this often, however fast a fire eats the forest. */
const PROP_REFRESH = 0.25;

export function groundY(grid: Grid, x: number, y: number): number {
  const tx = Math.max(0, Math.min(grid.width - 1, Math.floor(x)));
  const ty = Math.max(0, Math.min(grid.height - 1, Math.floor(y)));
  return grid.terrain(tx, ty) === 'ford' ? WADE_Y : grid.level(tx, ty) * LEVEL_HEIGHT;
}

function surfaceY(grid: Grid, x: number, y: number): number {
  if (!grid.inBounds(x, y)) return -1.2;
  const t = grid.terrain(x, y);
  return t === 'water' ? WATER_Y : t === 'ford' ? FORD_Y : grid.level(x, y) * LEVEL_HEIGHT;
}

/** A steady 0–1 value per tile, so redrawing a block does not reshuffle it. */
function noise(x: number, y: number, salt: number): number {
  return makeRng(x * 73856093 + y * 19349663 + salt * 83492791)();
}

/** How many tiles one repeat of a ground texture covers. */
const REPEAT = 4;
const GROUND: Record<TerrainId, SurfaceName> = { grass: 'grass', road: 'gravel', forest: 'litter', water: 'mud', bridge: 'planks', ford: 'mud', rubble: 'gravel', crater: 'mud', burnt: 'litter', sandbags: 'gravel' };

/** One block of ground: a top quad per tile plus cliff faces, in one mesh per texture. */
function buildGround(grid: Grid, chunk: number, materials: Map<SurfaceName, THREE.Material>): THREE.Group {
  const x0 = (chunk % grid.chunksX) * CHUNK;
  const y0 = Math.floor(chunk / grid.chunksX) * CHUNK;
  const parts = new Map<SurfaceName, { pos: number[]; uv: number[]; col: number[] }>();
  const c = new THREE.Color();
  const quad = (surface: SurfaceName, p: number[][], uv: number[][], color: THREE.Color) => {
    let part = parts.get(surface);
    if (!part) parts.set(surface, (part = { pos: [], uv: [], col: [] }));
    for (const i of [0, 1, 2, 0, 2, 3]) {
      part.pos.push(...p[i]);
      part.uv.push(uv[i][0] / REPEAT, uv[i][1] / REPEAT);
      part.col.push(color.r, color.g, color.b);
    }
  };
  for (let y = y0; y < Math.min(grid.height, y0 + CHUNK); y++) {
    for (let x = x0; x < Math.min(grid.width, x0 + CHUNK); x++) {
      const t = grid.terrain(x, y);
      const h = surfaceY(grid, x, y);
      c.set(grid.table[t].color);
      c.multiplyScalar(0.96 + noise(x, y, 1) * 0.08 + grid.level(x, y) * 0.12);
      const corners = [[x, y], [x, y + 1], [x + 1, y + 1], [x + 1, y]];
      quad(GROUND[t], corners.map(([cx, cz]) => [cx, h, cz]), corners, c);

      const side = (nx: number, ny: number, a: number[], b: number[]) => {
        const low = surfaceY(grid, nx, ny);
        if (low >= h) return;
        const wall = new THREE.Color(t === 'bridge' ? '#7a624a' : '#8a7760');
        const along = (p: number[]) => p[0] + p[1];
        quad(
          t === 'bridge' ? 'planks' : 'cliff',
          [[a[0], h, a[1]], [a[0], low, a[1]], [b[0], low, b[1]], [b[0], h, b[1]]],
          [[along(a), h * 2], [along(a), low * 2], [along(b), low * 2], [along(b), h * 2]],
          wall,
        );
      };
      side(x, y + 1, [x, y + 1], [x + 1, y + 1]);
      side(x, y - 1, [x + 1, y], [x, y]);
      side(x + 1, y, [x + 1, y + 1], [x + 1, y]);
      side(x - 1, y, [x, y], [x, y + 1]);
    }
  }
  const group = new THREE.Group();
  for (const [surface, part] of parts) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(part.pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(part.uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(part.col, 3));
    geo.computeVertexNormals();
    let material = materials.get(surface);
    if (!material) materials.set(surface, (material = pbr(surface, '#ffffff', { vertexColors: true })));
    const mesh = new THREE.Mesh(geo, material);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

/** Thin lines along every height step, so slopes read from any camera angle. */
function buildContours(grid: Grid): THREE.LineSegments {
  const pts: number[] = [];
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      const h = grid.level(x, y) * LEVEL_HEIGHT + 0.01;
      const edge = (nx: number, ny: number, x1: number, y1: number, x2: number, y2: number) => {
        if (!grid.inBounds(nx, ny) || grid.level(nx, ny) >= grid.level(x, y)) return;
        pts.push(x1, h, y1, x2, h, y2);
      };
      edge(x, y + 1, x, y + 1, x + 1, y + 1);
      edge(x, y - 1, x, y, x + 1, y);
      edge(x + 1, y, x + 1, y, x + 1, y + 1);
      edge(x - 1, y, x, y, x, y + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: '#3d4a2c' }));
}

interface Placement {
  x: number;
  y: number;
  z: number;
  sx?: number;
  sy?: number;
  sz?: number;
  ry?: number;
  rz?: number;
}

type PropName = 'trunks' | 'crowns' | 'blocks' | 'roofs' | 'walls' | 'rocks' | 'rails' | 'rubble' | 'beams' | 'rims' | 'stumps';

/** Where everything standing on the map goes, read off the grid. */
function placeProps(grid: Grid): Record<PropName, Placement[]> {
  const out: Record<PropName, Placement[]> = {
    trunks: [], crowns: [], blocks: [], roofs: [], walls: [], rocks: [], rails: [], rubble: [], beams: [], rims: [], stumps: [],
  };
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      const h = grid.level(x, y) * LEVEL_HEIGHT;
      const o = grid.obstacle(x, y);
      const t = grid.terrain(x, y);
      const r = (salt: number) => noise(x, y, salt);
      if (o === 'building') {
        out.blocks.push({ x: x + 0.5, y: h + 1, z: y + 0.5 });
        out.roofs.push({ x: x + 0.5, y: h + 2.08, z: y + 0.5 });
      } else if (o === 'wall') {
        out.walls.push({ x: x + 0.5, y: h + 0.35, z: y + 0.5 });
      } else if (o === 'rock') {
        const s = 0.7 + r(2) * 0.5;
        out.rocks.push({ x: x + 0.5, y: h + 0.25, z: y + 0.5, sx: s, sy: s * 0.8, sz: s, ry: r(3) * 6 });
      }
      if (t === 'forest' || t === 'burnt') {
        for (let k = 0; k < 2; k++) {
          const tx = x + 0.25 + k * 0.45 + r(4 + k) * 0.1;
          const tz = y + 0.2 + r(6 + k) * 0.6;
          const s = 0.75 + r(8 + k) * 0.45;
          if (t === 'burnt') out.stumps.push({ x: tx, y: h + 0.14 * s, z: tz, sy: s, rz: (r(10 + k) - 0.5) * 0.5 });
          else {
            out.trunks.push({ x: tx, y: h + 0.25 * s, z: tz, sy: s });
            out.crowns.push({ x: tx, y: h + 0.95 * s, z: tz, sx: s, sy: s, sz: s });
          }
        }
      } else if (t === 'rubble') {
        for (let k = 0; k < 3; k++) {
          const s = 0.45 + r(12 + k) * 0.55;
          out.rubble.push({ x: x + 0.15 + r(15 + k) * 0.7, y: h + 0.07 * s, z: y + 0.15 + r(18 + k) * 0.7, sx: s, sy: s * 0.6, sz: s, ry: r(21 + k) * 6 });
        }
        if (r(24) < 0.4) out.beams.push({ x: x + 0.5, y: h + 0.2, z: y + 0.5, ry: r(25) * 6, rz: (r(26) - 0.5) * 0.7 });
      } else if (t === 'crater') {
        out.rims.push({ x: x + 0.5, y: h + 0.02, z: y + 0.5, ry: r(27) * 6 });
      } else if (t === 'bridge') {
        const wet = (nx: number) => grid.inBounds(nx, y) && grid.terrain(nx, y) === 'water';
        if (wet(x - 1)) out.rails.push({ x: x + 0.05, y: 0.2, z: y + 0.5 });
        if (wet(x + 1)) out.rails.push({ x: x + 0.95, y: 0.2, z: y + 0.5 });
      }
    }
  }
  return out;
}

/** One instanced mesh per prop, sized for the most the map can ever show. */
function buildProps(grid: Grid): { meshes: Record<PropName, THREE.InstancedMesh>; refresh(): void } {
  const start = placeProps(grid);
  // Room for buildings put up during the battle.
  const spare = 160;
  const fallen = start.blocks.length + start.walls.length + spare;
  const room: Record<PropName, number> = {
    trunks: start.trunks.length, crowns: start.crowns.length, blocks: start.blocks.length + spare, roofs: start.roofs.length + spare,
    walls: start.walls.length, rocks: start.rocks.length, rails: start.rails.length,
    rubble: fallen * 3, beams: fallen, rims: 1500, stumps: start.trunks.length,
  };
  // Box faces come in the order +x, -x, +y, -y, +z, -z.
  const facade = pbr('facade', '#c3c8cf');
  const roof = pbr('roof', '#6c7886');
  // A ring of thrown earth around a dark bowl.
  const rim = new THREE.TorusGeometry(0.34, 0.09, 4, 9).rotateX(Math.PI / 2);
  const looks: Record<PropName, [THREE.BufferGeometry, THREE.Material | THREE.Material[]]> = {
    trunks: [new THREE.CylinderGeometry(0.07, 0.1, 0.5, 6), pbr('bark', '#6b5040')],
    crowns: [new THREE.ConeGeometry(0.38, 1.05, 8), pbr('needles', '#3b7046', { flatShading: true })],
    blocks: [new THREE.BoxGeometry(1, 2, 1), [facade, facade, roof, roof, facade, facade]],
    roofs: [new THREE.BoxGeometry(1.04, 0.14, 1.04), pbr('roof', '#5b6673')],
    walls: [new THREE.BoxGeometry(1, 0.7, 1), pbr('masonry', '#a29a8c')],
    rocks: [new THREE.DodecahedronGeometry(0.6), pbr('rock', '#8d8f93', { flatShading: true })],
    rails: [new THREE.BoxGeometry(0.1, 0.4, 1), pbr('planks', '#c2a06f')],
    rubble: [new THREE.DodecahedronGeometry(0.28), pbr('masonry', '#968d80', { flatShading: true })],
    beams: [new THREE.BoxGeometry(0.9, 0.1, 0.12), pbr('planks', '#6d5a47')],
    rims: [rim, pbr('mud', '#6b5a45', { flatShading: true })],
    stumps: [new THREE.CylinderGeometry(0.05, 0.1, 0.3, 5), pbr('bark', '#2a231d')],
  };
  const meshes = {} as Record<PropName, THREE.InstancedMesh>;
  for (const name of Object.keys(looks) as PropName[]) {
    const mesh = new THREE.InstancedMesh(looks[name][0], looks[name][1], Math.max(1, room[name]));
    mesh.receiveShadow = true;
    // The set changes as things fall, so its cached bounds cannot be trusted.
    mesh.frustumCulled = false;
    mesh.castShadow = name !== 'rims' && name !== 'rubble';
    meshes[name] = mesh;
  }
  const o = new THREE.Object3D();
  const fill = (placed: Record<PropName, Placement[]>) => {
    for (const name of Object.keys(meshes) as PropName[]) {
      const mesh = meshes[name];
      const count = Math.min(placed[name].length, room[name]);
      for (let i = 0; i < count; i++) {
        const p = placed[name][i];
        o.position.set(p.x, p.y, p.z);
        o.scale.set(p.sx ?? 1, p.sy ?? 1, p.sz ?? 1);
        o.rotation.set(0, p.ry ?? 0, p.rz ?? 0, 'YXZ');
        o.updateMatrix();
        mesh.setMatrixAt(i, o.matrix);
      }
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
    }
  };
  fill(start);
  return { meshes, refresh: () => fill(placeProps(grid)) };
}

export interface TerrainView {
  group: THREE.Group;
  /** The ground meshes, for picking where the player clicked. */
  ground: THREE.Group;
  update(dt: number): void;
}

export function buildTerrain(grid: Grid): TerrainView {
  const group = new THREE.Group();
  const ground = new THREE.Group();
  const materials = new Map<SurfaceName, THREE.Material>();
  const chunks = [...grid.chunkStamps].map((stamp, i) => {
    const mesh = buildGround(grid, i, materials);
    ground.add(mesh);
    return { mesh, stamp };
  });
  const props = buildProps(grid);
  group.add(ground, buildContours(grid), ...Object.values(props.meshes));
  const surface = pbr('ripples', '#4f9fd0', { transparent: true, opacity: 0.55, depthWrite: false, envMapIntensity: 1.6 });
  const plane = new THREE.PlaneGeometry(grid.width, grid.height);
  const uv = plane.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * grid.width) / 6, (uv.getY(i) * grid.height) / 6);
  const water = new THREE.Mesh(plane, surface);
  water.rotation.x = -Math.PI / 2;
  water.position.set(grid.width / 2, WATER_Y + 0.08, grid.height / 2);
  water.receiveShadow = true;
  group.add(water);
  // All four maps of the ripple surface share one drift.
  const maps = [surface.map!, surface.normalMap!, surface.roughnessMap!];
  let drawn = grid.version;
  let wait = 0;
  return {
    group,
    ground,
    update(dt) {
      for (const map of maps) map.offset.set((map.offset.x + dt * 0.025) % 1, (map.offset.y + dt * 0.012) % 1);
      // One block a frame keeps a big collapse from stalling the screen.
      const stale = chunks.findIndex((c, i) => c.stamp !== grid.chunkStamps[i]);
      if (stale >= 0) {
        const chunk = chunks[stale];
        ground.remove(chunk.mesh);
        for (const m of chunk.mesh.children) (m as THREE.Mesh).geometry.dispose();
        chunk.mesh = buildGround(grid, stale, materials);
        chunk.stamp = grid.chunkStamps[stale];
        ground.add(chunk.mesh);
      }
      wait -= dt;
      if (drawn !== grid.version && wait <= 0) {
        drawn = grid.version;
        wait = PROP_REFRESH;
        props.refresh();
      }
    },
  };
}
