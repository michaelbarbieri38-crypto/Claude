import * as THREE from 'three';
import type { Grid } from '../sim/grid';
import { makeRng } from '../sim/rng';
import type { GameEvent } from '../sim/world';
import { groundY } from './terrainView';

const MAX_TRACERS = 400;
const MAX_BURSTS = 384;
const MAX_SCORCHES = 120;

interface Burst {
  x: number;
  y: number;
  z: number;
  age: number;
  life: number;
  size: number;
  rise: number;
  color: THREE.Color;
}

/**
 * Tracers, blasts, dust and scorch marks, driven by the simulation's event list.
 * Each kind is one instanced mesh, so a big firefight costs no extra draw calls.
 */
export class Effects {
  readonly group = new THREE.Group();
  private tracers: { a: THREE.Vector3; b: THREE.Vector3; age: number }[] = [];
  private lines: THREE.LineSegments;
  private bursts: Burst[] = [];
  private puffs: THREE.InstancedMesh;
  private scorches: THREE.InstancedMesh;
  private scorched = 0;
  private dummy = new THREE.Object3D();
  private rng = makeRng(3);

  constructor(private grid: Grid) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_TRACERS * 6), 3));
    this.lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: '#fff2a8' }));
    this.puffs = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 0),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.8, depthWrite: false }),
      MAX_BURSTS,
    );
    this.scorches = new THREE.InstancedMesh(
      new THREE.CircleGeometry(1, 10).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#15120f', transparent: true, opacity: 0.55, depthWrite: false }),
      MAX_SCORCHES,
    );
    // Colours are set up front so the shader is built before the first shot.
    for (let i = 0; i < MAX_BURSTS; i++) this.puffs.setColorAt(i, new THREE.Color('#ffffff'));
    this.puffs.count = 0;
    this.scorches.count = 0;
    for (const o of [this.lines, this.puffs, this.scorches]) {
      o.frustumCulled = false;
      this.group.add(o);
    }
  }

  private burst(x: number, y: number, z: number, size: number, life: number, color: string, rise = 0): void {
    if (this.bursts.length >= MAX_BURSTS) this.bursts.shift();
    this.bursts.push({ x, y, z, size, life, rise, age: 0, color: new THREE.Color(color) });
  }

  private scorch(x: number, z: number, size: number): void {
    const o = this.dummy;
    o.position.set(x, groundY(this.grid, x, z) + 0.03, z);
    o.scale.setScalar(size);
    o.updateMatrix();
    this.scorches.setMatrixAt(this.scorched++ % MAX_SCORCHES, o.matrix);
    this.scorches.count = Math.min(this.scorched, MAX_SCORCHES);
    this.scorches.instanceMatrix.needsUpdate = true;
  }

  clear(): void {
    this.bursts = [];
    this.tracers = [];
    this.scorched = 0;
    this.scorches.count = 0;
    this.puffs.count = 0;
  }

  update(events: GameEvent[], dt: number): void {
    for (const e of events) {
      if (e.type === 'shot') {
        const a = new THREE.Vector3(e.from.x, groundY(this.grid, e.from.x, e.from.y) + (e.skyFrom ? 3.3 : e.heavy ? 0.9 : 0.45), e.from.y);
        const b = new THREE.Vector3(e.to.x, groundY(this.grid, e.to.x, e.to.y) + (e.skyTo ? 3.3 : 0.35), e.to.y);
        if (this.tracers.length < MAX_TRACERS) this.tracers.push({ a, b, age: 0 });
        this.burst(a.x, a.y, a.z, e.heavy ? 0.35 : 0.09, 0.08, '#ffe27a');
        if (e.heavy) {
          this.burst(b.x, b.y, b.z, Math.max(0.8, e.splash), 0.35, '#ff8a2a');
          if (!e.skyTo) this.scorch(e.to.x, e.to.y, 0.6);
        }
      } else if (e.type === 'burst') {
        const y = groundY(this.grid, e.at.x, e.at.y);
        this.burst(e.at.x, y + 0.4, e.at.y, e.radius, 0.4, '#ffb03a');
        this.burst(e.at.x, y + 0.8, e.at.y, e.radius * 0.7, 1.1, '#8d8275', 1.2);
        this.scorch(e.at.x, e.at.y, e.radius * 0.6);
      } else if (e.type === 'collapse') {
        // Dust for masonry, spray for a bridge going into the river.
        const bridge = e.kind === 'bridge';
        const step = Math.max(1, Math.floor(e.tiles.length / 14));
        for (let i = 0; i < e.tiles.length; i += step) {
          const t = e.tiles[i];
          const x = t.x + this.rng() - 0.5;
          const z = t.y + this.rng() - 0.5;
          const y = bridge ? -0.2 : groundY(this.grid, t.x, t.y) + 0.4;
          this.burst(x, y, z, 0.8 + this.rng() * 0.7, 1 + this.rng() * 0.8, bridge ? '#cfe8ff' : '#a89a86', 0.8);
        }
      } else if (e.type === 'death') {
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

    const o = this.dummy;
    this.bursts = this.bursts.filter((b) => (b.age += dt) < b.life);
    this.bursts.forEach((b, i) => {
      const t = b.age / b.life;
      o.position.set(b.x, b.y + b.rise * t, b.z);
      // Swells, then shrinks away over the last third.
      o.scale.setScalar(b.size * (0.4 + 0.6 * t) * Math.min(1, (1 - t) * 3));
      o.updateMatrix();
      this.puffs.setMatrixAt(i, o.matrix);
      this.puffs.setColorAt(i, b.color);
    });
    this.puffs.count = this.bursts.length;
    this.puffs.instanceMatrix.needsUpdate = true;
    this.puffs.instanceColor!.needsUpdate = true;
  }
}
