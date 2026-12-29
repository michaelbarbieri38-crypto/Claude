import * as THREE from 'three';
import type { Grid } from '../sim/grid';
import type { GameEvent } from '../sim/world';
import { groundY } from './terrainView';

const MAX_TRACERS = 400;

interface Burst {
  mesh: THREE.Mesh;
  age: number;
  life: number;
  size: number;
}

/** Tracers, blasts and scorch marks, driven by the simulation's event list. */
export class Effects {
  readonly group = new THREE.Group();
  private tracers: { a: THREE.Vector3; b: THREE.Vector3; age: number }[] = [];
  private lines: THREE.LineSegments;
  private bursts: Burst[] = [];
  private scorches: THREE.Mesh[] = [];
  private sphere = new THREE.IcosahedronGeometry(1, 0);
  private disc = new THREE.CircleGeometry(1, 10).rotateX(-Math.PI / 2);

  constructor(private grid: Grid) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_TRACERS * 6), 3));
    this.lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: '#fff2a8' }));
    this.lines.frustumCulled = false;
    this.group.add(this.lines);
  }

  private burst(x: number, y: number, z: number, size: number, life: number, color: string): void {
    const mesh = new THREE.Mesh(this.sphere, new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false }));
    mesh.position.set(x, y, z);
    this.group.add(mesh);
    this.bursts.push({ mesh, age: 0, life, size });
  }

  private scorch(x: number, z: number, size: number): void {
    const mesh = new THREE.Mesh(
      this.disc,
      new THREE.MeshBasicMaterial({ color: '#15120f', transparent: true, opacity: 0.55, depthWrite: false }),
    );
    mesh.position.set(x, groundY(this.grid, x, z) + 0.03, z);
    mesh.scale.setScalar(size);
    this.group.add(mesh);
    this.scorches.push(mesh);
    if (this.scorches.length > 120) this.remove(this.scorches.shift()!);
  }

  private remove(mesh: THREE.Mesh): void {
    this.group.remove(mesh);
    (mesh.material as THREE.Material).dispose();
  }

  clear(): void {
    for (const b of this.bursts) this.remove(b.mesh);
    for (const s of this.scorches) this.remove(s);
    this.bursts = [];
    this.scorches = [];
    this.tracers = [];
  }

  update(events: GameEvent[], dt: number): void {
    for (const e of events) {
      if (e.type === 'shot') {
        const a = new THREE.Vector3(e.from.x, groundY(this.grid, e.from.x, e.from.y) + (e.heavy ? 0.9 : 0.45), e.from.y);
        const b = new THREE.Vector3(e.to.x, groundY(this.grid, e.to.x, e.to.y) + 0.35, e.to.y);
        if (this.tracers.length < MAX_TRACERS) this.tracers.push({ a, b, age: 0 });
        this.burst(a.x, a.y, a.z, e.heavy ? 0.35 : 0.09, 0.08, '#ffe27a');
        if (e.heavy) {
          this.burst(b.x, b.y, b.z, Math.max(0.8, e.splash), 0.35, '#ff8a2a');
          this.scorch(e.to.x, e.to.y, 0.6);
        }
      } else {
        const y = groundY(this.grid, e.at.x, e.at.y);
        if (e.vehicle) {
          this.burst(e.at.x, y + 0.6, e.at.y, 1.8, 0.7, '#ff6a1f');
          this.scorch(e.at.x, e.at.y, 1.3);
        } else this.burst(e.at.x, y + 0.3, e.at.y, 0.3, 0.3, '#8a2f2f');
      }
    }
    events.length = 0;

    const pos = this.lines.geometry.getAttribute('position') as THREE.BufferAttribute;
    const head = new THREE.Vector3();
    const tail = new THREE.Vector3();
    let n = 0;
    this.tracers = this.tracers.filter((t) => (t.age += dt) < 0.14);
    for (const t of this.tracers) {
      // A short streak that flies from muzzle to target.
      const p = Math.min(1, t.age / 0.1);
      head.lerpVectors(t.a, t.b, p);
      tail.lerpVectors(t.a, t.b, Math.max(0, p - 0.3));
      pos.setXYZ(n++, tail.x, tail.y, tail.z);
      pos.setXYZ(n++, head.x, head.y, head.z);
    }
    pos.needsUpdate = true;
    this.lines.geometry.setDrawRange(0, n);

    this.bursts = this.bursts.filter((b) => {
      b.age += dt;
      const t = b.age / b.life;
      if (t >= 1) {
        this.remove(b.mesh);
        return false;
      }
      b.mesh.scale.setScalar(b.size * (0.4 + 0.6 * t));
      (b.mesh.material as THREE.MeshBasicMaterial).opacity = 1 - t;
      return true;
    });
  }
}
