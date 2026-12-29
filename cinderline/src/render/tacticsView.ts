/** Smoke clouds and the rings that warn where shells are about to land. */
import * as THREE from 'three';
import type { World } from '../sim/world';
import { groundY } from './terrainView';

const PUFFS = 14;
const MAX_CLOUDS = 30;
const MAX_WARNINGS = 8;

export class TacticsView {
  readonly group = new THREE.Group();
  private smoke: THREE.InstancedMesh;
  private warnings: THREE.InstancedMesh;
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
  }

  update(dt: number): void {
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
