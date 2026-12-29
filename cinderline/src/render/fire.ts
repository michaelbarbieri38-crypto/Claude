import * as THREE from 'three';
import type { World } from '../sim/world';
import { groundY } from './terrainView';

const MAX_TILES = 400;
const FLAMES = 2;

/** Flames and smoke over every burning tile. */
export class FireView {
  readonly group = new THREE.Group();
  private flames: THREE.InstancedMesh;
  private smoke: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();
  private time = 0;

  constructor(private world: World) {
    this.flames = new THREE.InstancedMesh(
      new THREE.ConeGeometry(0.26, 0.9, 5).translate(0, 0.45, 0),
      new THREE.MeshBasicMaterial({ color: '#ff8a1f', transparent: true, opacity: 0.9 }),
      MAX_TILES * FLAMES,
    );
    this.smoke = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(0.4, 0),
      new THREE.MeshBasicMaterial({ color: '#3b3836', transparent: true, opacity: 0.4, depthWrite: false }),
      MAX_TILES,
    );
    for (const m of [this.flames, this.smoke]) {
      m.count = 0;
      m.frustumCulled = false;
      this.group.add(m);
    }
  }

  update(dt: number): void {
    this.time += dt;
    const { grid, destruction } = this.world;
    const o = this.dummy;
    let tiles = 0;
    for (const i of destruction.fires.keys()) {
      if (tiles >= MAX_TILES) break;
      const x = (i % grid.width) + 0.5;
      const z = Math.floor(i / grid.width) + 0.5;
      const y = groundY(grid, x, z);
      for (let k = 0; k < FLAMES; k++) {
        const flicker = 0.75 + 0.35 * Math.sin(this.time * 9 + i * 1.7 + k * 2.4);
        o.position.set(x + (k ? 0.22 : -0.2), y + 0.1, z + (k ? -0.18 : 0.2));
        o.scale.set(1, flicker * (k ? 1.3 : 1), 1);
        o.updateMatrix();
        this.flames.setMatrixAt(tiles * FLAMES + k, o.matrix);
      }
      const rise = (this.time * 0.35 + (i % 17) / 17) % 1;
      o.position.set(x + rise * 0.6, y + 1.2 + rise * 2.2, z);
      o.scale.setScalar((0.5 + rise) * Math.min(1, (1 - rise) * 3));
      o.updateMatrix();
      this.smoke.setMatrixAt(tiles, o.matrix);
      tiles++;
    }
    this.flames.count = tiles * FLAMES;
    this.smoke.count = tiles;
    this.flames.instanceMatrix.needsUpdate = true;
    this.smoke.instanceMatrix.needsUpdate = true;
  }
}
