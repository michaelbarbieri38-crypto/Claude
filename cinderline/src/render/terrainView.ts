import * as THREE from 'three';
import type { Grid } from '../sim/grid';
import { makeRng } from '../sim/rng';

export const LEVEL_HEIGHT = 0.55;
const WATER_Y = -0.45;

export function groundY(grid: Grid, x: number, y: number): number {
  const tx = Math.max(0, Math.min(grid.width - 1, Math.floor(x)));
  const ty = Math.max(0, Math.min(grid.height - 1, Math.floor(y)));
  return grid.level(tx, ty) * LEVEL_HEIGHT;
}

function surfaceY(grid: Grid, x: number, y: number): number {
  if (!grid.inBounds(x, y)) return -1.2;
  return grid.terrain(x, y) === 'water' ? WATER_Y : grid.level(x, y) * LEVEL_HEIGHT;
}

/** Ground surface: one top quad per tile plus cliff faces where the height drops. */
function buildGround(grid: Grid): THREE.Mesh {
  const pos: number[] = [];
  const col: number[] = [];
  const rng = makeRng(99);
  const c = new THREE.Color();
  const quad = (p: number[][], color: THREE.Color) => {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      pos.push(...p[i]);
      col.push(color.r, color.g, color.b);
    }
  };
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      const t = grid.terrain(x, y);
      const h = surfaceY(grid, x, y);
      c.set(grid.table[t].color);
      c.multiplyScalar(0.94 + rng() * 0.12 + grid.level(x, y) * 0.12);
      quad([[x, h, y], [x, h, y + 1], [x + 1, h, y + 1], [x + 1, h, y]], c);

      const side = (nx: number, ny: number, a: number[], b: number[]) => {
        const low = surfaceY(grid, nx, ny);
        if (low >= h) return;
        const wall = new THREE.Color(t === 'bridge' ? '#5e4a36' : '#6b5a45');
        quad([[a[0], h, a[1]], [a[0], low, a[1]], [b[0], low, b[1]], [b[0], h, b[1]]], wall);
      };
      side(x, y + 1, [x, y + 1], [x + 1, y + 1]);
      side(x, y - 1, [x + 1, y], [x, y]);
      side(x + 1, y, [x + 1, y + 1], [x + 1, y]);
      side(x - 1, y, [x, y], [x, y + 1]);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.receiveShadow = true;
  return mesh;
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
}

function instanced(geo: THREE.BufferGeometry, color: string, at: Placement[]): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color, flatShading: true }), at.length);
  const o = new THREE.Object3D();
  at.forEach((p, i) => {
    o.position.set(p.x, p.y, p.z);
    o.scale.set(p.sx ?? 1, p.sy ?? 1, p.sz ?? 1);
    o.rotation.set(0, p.ry ?? 0, 0);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function buildProps(grid: Grid): THREE.Object3D[] {
  const rng = makeRng(5);
  const trunks: Placement[] = [];
  const crowns: Placement[] = [];
  const blocks: Placement[] = [];
  const roofs: Placement[] = [];
  const windows: Placement[] = [];
  const walls: Placement[] = [];
  const rocks: Placement[] = [];
  const rails: Placement[] = [];
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      const h = grid.level(x, y) * LEVEL_HEIGHT;
      const o = grid.obstacle(x, y);
      if (o === 'building') {
        blocks.push({ x: x + 0.5, y: h + 1, z: y + 0.5 });
        roofs.push({ x: x + 0.5, y: h + 2.08, z: y + 0.5 });
        windows.push({ x: x + 0.5, y: h + 0.75, z: y + 0.5 }, { x: x + 0.5, y: h + 1.5, z: y + 0.5 });
      } else if (o === 'wall') {
        walls.push({ x: x + 0.5, y: h + 0.35, z: y + 0.5 });
      } else if (o === 'rock') {
        const s = 0.7 + rng() * 0.5;
        rocks.push({ x: x + 0.5, y: h + 0.25, z: y + 0.5, sx: s, sy: s * 0.8, sz: s, ry: rng() * 6 });
      }
      const t = grid.terrain(x, y);
      if (t === 'forest') {
        for (let k = 0; k < 2; k++) {
          const tx = x + 0.25 + k * 0.45 + rng() * 0.1;
          const tz = y + 0.2 + rng() * 0.6;
          const s = 0.75 + rng() * 0.45;
          trunks.push({ x: tx, y: h + 0.25 * s, z: tz, sy: s });
          crowns.push({ x: tx, y: h + 0.95 * s, z: tz, sx: s, sy: s, sz: s });
        }
      }
      if (t === 'bridge') {
        const wet = (nx: number) => grid.inBounds(nx, y) && grid.terrain(nx, y) === 'water';
        if (wet(x - 1)) rails.push({ x: x + 0.05, y: 0.2, z: y + 0.5 });
        if (wet(x + 1)) rails.push({ x: x + 0.95, y: 0.2, z: y + 0.5 });
      }
    }
  }
  return [
    instanced(new THREE.CylinderGeometry(0.07, 0.1, 0.5, 5), '#5a4330', trunks),
    instanced(new THREE.ConeGeometry(0.38, 1.05, 6), '#2f5d38', crowns),
    instanced(new THREE.BoxGeometry(1, 2, 1), '#a7adb5', blocks),
    instanced(new THREE.BoxGeometry(1, 0.16, 1), '#5b6673', roofs),
    instanced(new THREE.BoxGeometry(1.02, 0.22, 1.02), '#35465a', windows),
    instanced(new THREE.BoxGeometry(1, 0.7, 1), '#8b8478', walls),
    instanced(new THREE.DodecahedronGeometry(0.6), '#77797c', rocks),
    instanced(new THREE.BoxGeometry(0.1, 0.4, 1), '#c2a06f', rails),
  ];
}

export function buildTerrain(grid: Grid): { group: THREE.Group; ground: THREE.Mesh } {
  const group = new THREE.Group();
  const ground = buildGround(grid);
  group.add(ground, buildContours(grid), ...buildProps(grid));
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(grid.width, grid.height),
    new THREE.MeshLambertMaterial({ color: '#5fb0d8', transparent: true, opacity: 0.35 }),
  );
  water.rotation.x = -Math.PI / 2;
  water.position.set(grid.width / 2, WATER_Y + 0.08, grid.height / 2);
  group.add(water);
  return { group, ground };
}
