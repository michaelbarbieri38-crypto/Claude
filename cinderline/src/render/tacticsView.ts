/** Smoke, strike warnings, and what engineers have built or are building. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { World } from '../sim/world';
import { groundY } from './terrainView';
import { TEAM_COLORS } from './unitView';

const PUFFS = 14;
const MAX_CLOUDS = 30;
const MAX_WARNINGS = 8;
const MAX_BAGS = 400;
const MAX_WORKS = 64;
const MAX_MINES = 64;
const MAX_ROOFS = 48;

export class TacticsView {
  readonly group = new THREE.Group();
  private smoke: THREE.InstancedMesh;
  private warnings: THREE.InstancedMesh;
  private bags: THREE.InstancedMesh;
  private works: THREE.InstancedMesh;
  private mines: THREE.InstancedMesh;
  private roofs: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();
  private time = 0;

  constructor(private world: World) {
    this.smoke = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(0.9, 0),
      new THREE.MeshLambertMaterial({ color: '#cfd4d8', transparent: true, opacity: 0.55, depthWrite: false }),
      PUFFS * MAX_CLOUDS,
    );
    this.smoke.count = 0;
    this.smoke.frustumCulled = false;
    this.group.add(this.smoke);
    this.warnings = new THREE.InstancedMesh(
      new THREE.RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2),
      // Drawn over everything, so a warning is never hidden behind a roof.
      new THREE.MeshBasicMaterial({ color: '#ff3b30', transparent: true, depthTest: false }),
      MAX_WARNINGS,
    );
    this.warnings.count = 0;
    this.warnings.frustumCulled = false;
    this.warnings.renderOrder = 3;
    this.group.add(this.warnings);

    const add = (geometry: THREE.BufferGeometry, material: THREE.Material, count: number) => {
      const mesh = new THREE.InstancedMesh(geometry, material, count);
      mesh.count = 0;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return mesh;
    };
    // Two rows of bags along the edges of the tile.
    const row = new THREE.BoxGeometry(0.9, 0.22, 0.22);
    const bags = mergeGeometries([row.clone().translate(0, 0.11, -0.34), row.clone().translate(0, 0.11, 0.34), row.clone().translate(0, 0.33, -0.34)])!;
    this.bags = add(bags, new THREE.MeshLambertMaterial({ color: '#b3a06a' }), MAX_BAGS);
    this.works = add(
      new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
      new THREE.MeshBasicMaterial({ color: '#ffe14d', transparent: true, opacity: 0.35, depthWrite: false }),
      MAX_WORKS,
    );
    this.mines = add(new THREE.CylinderGeometry(0.24, 0.3, 0.12, 10).translate(0, 0.06, 0), new THREE.MeshLambertMaterial({ color: '#26211c' }), MAX_MINES);
    this.roofs = add(new THREE.BoxGeometry(1, 0.08, 1), new THREE.MeshLambertMaterial({ color: TEAM_COLORS[0] }), MAX_ROOFS);
  }

  private built(): void {
    const { grid, engineering } = this.world;
    const o = this.dummy;
    const put = (mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) => {
      o.position.set(x, y, z);
      o.scale.set(sx, sy, sz);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    };
    const done = (mesh: THREE.InstancedMesh, n: number) => {
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
    };
    let n = 0;
    for (const i of engineering.sandbags) {
      const x = i % grid.width;
      const y = Math.floor(i / grid.width);
      // A shell can blow them away.
      if (n >= MAX_BAGS || grid.terrain(x, y) !== 'sandbags') continue;
      put(this.bags, n++, x + 0.5, groundY(grid, x + 0.5, y + 0.5), y + 0.5);
    }
    done(this.bags, n);

    n = 0;
    for (const w of engineering.works.values()) {
      if (n >= MAX_WORKS || w.team !== 0) continue;
      const x = w.x + w.w / 2;
      const z = w.y + w.h / 2;
      const share = w.progress / this.world.tactics.engineering[w.kind].seconds;
      // Grows as the work goes on.
      put(this.works, n++, x, Math.max(0, groundY(grid, x, z)) + 0.05, z, w.w * 0.95, 0.12 + share * 0.9, w.h * 0.95);
    }
    done(this.works, n);

    n = 0;
    for (const m of engineering.mines) {
      // The other side's mines stay hidden.
      if (n >= MAX_MINES || m.team !== 0) continue;
      put(this.mines, n++, m.x + 0.5, groundY(grid, m.x + 0.5, m.y + 0.5), m.y + 0.5);
    }
    done(this.mines, n);

    n = 0;
    for (const g of engineering.garrisons.values()) {
      if (n >= MAX_ROOFS) continue;
      const x = g.x + g.w / 2;
      const z = g.y + g.h / 2;
      put(this.roofs, n++, x, groundY(grid, x, z) + 2.18, z, g.w * 0.8, 1, g.h * 0.8);
    }
    done(this.roofs, n);
    o.scale.set(1, 1, 1);
  }

  update(dt: number): void {
    this.built();
    this.time += dt;
    const { grid, smoke } = this.world;
    const o = this.dummy;
    let n = 0;
    for (const c of smoke.clouds.slice(-MAX_CLOUDS)) {
      // Thins out over its last three seconds.
      const fade = Math.min(1, c.left / 3);
      for (let i = 0; i < PUFFS; i++) {
        // Spread on a sunflower pattern so the cloud fills its circle evenly.
        const r = c.radius * Math.sqrt((i + 0.5) / PUFFS);
        const a = i * 2.4 + this.time * 0.15;
        const x = c.x + Math.cos(a) * r;
        const z = c.y + Math.sin(a) * r;
        o.position.set(x, groundY(grid, x, z) + 0.6 + 0.2 * Math.sin(this.time * 1.3 + i), z);
        o.scale.setScalar(fade * (0.85 + 0.15 * Math.sin(this.time * 0.9 + i * 2)));
        o.updateMatrix();
        this.smoke.setMatrixAt(n++, o.matrix);
      }
    }
    this.smoke.count = n;
    this.smoke.instanceMatrix.needsUpdate = true;

    let w = 0;
    for (const s of this.world.support.pending.slice(0, MAX_WARNINGS)) {
      const def = this.world.tactics.strikes[s.kind];
      o.position.set(s.x, groundY(grid, s.x, s.y) + 0.1, s.y);
      o.scale.setScalar((def.spread + def.splash) * (1 + 0.06 * Math.sin(this.time * 8)));
      o.updateMatrix();
      this.warnings.setMatrixAt(w++, o.matrix);
    }
    this.warnings.count = w;
    this.warnings.instanceMatrix.needsUpdate = true;
  }
}
