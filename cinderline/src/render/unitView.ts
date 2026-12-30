import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { coverAt, SUPPRESSED } from '../sim/combat';
import type { Unit, World } from '../sim/world';
import { pbr } from './materials';
import { groundY } from './terrainView';

export const TEAM_COLORS = ['#ffb45c', '#b36ae2'];
const DARK = '#2b3038';
const ROOF = 2.15;
/** How high aircraft fly above the ground, and how low one sits when waiting to fill up. */
const ALTITUDE = 3.2;
const LANDED = 0.25;

function box(w: number, h: number, d: number, x: number, y: number, z: number, color: string): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  const c = new THREE.Color(color);
  const n = g.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

/** Original low-poly models, all facing +X. */
function model(type: string, kind: string, team: number): THREE.BufferGeometry {
  const main = TEAM_COLORS[team];
  const shade = '#' + new THREE.Color(main).multiplyScalar(0.62).getHexString();
  const lens = team === 0 ? '#39d0ff' : '#ff4d6d';
  let parts: THREE.BufferGeometry[];
  if (kind === 'infantry') {
    const armour = type === 'recon_team' ? (team === 0 ? '#8fd0c4' : '#7d86e8') : main;
    parts = [
      box(0.14, 0.26, 0.1, 0, 0.13, -0.08, DARK),
      box(0.14, 0.26, 0.1, 0, 0.13, 0.08, DARK),
      box(0.22, 0.3, 0.32, 0, 0.41, 0, armour),
      box(0.18, 0.18, 0.18, 0.01, 0.66, 0, type === 'engineer_squad' ? '#ffe14d' : '#d9dde2'),
      box(0.05, 0.05, 0.19, 0.11, 0.66, 0, lens),
      box(0.46, 0.07, 0.07, 0.2, 0.42, 0.15, DARK),
    ];
    if (type === 'engineer_squad') parts.push(box(0.14, 0.24, 0.26, -0.18, 0.42, 0, '#5c4a32'));
    if (type === 'rocket_team') parts.push(box(0.6, 0.14, 0.14, 0, 0.62, -0.17, '#5c6b4a'));
  } else if (type === 'scout_car') {
    parts = [
      box(1.5, 0.3, 0.8, 0, 0.42, 0, main),
      box(0.7, 0.3, 0.7, -0.15, 0.72, 0, shade),
      box(0.08, 0.2, 0.6, 0.22, 0.74, 0, lens),
      box(0.5, 0.08, 0.08, 0.1, 0.96, 0, DARK),
      ...[[-0.52, -0.46], [-0.52, 0.46], [0.52, -0.46], [0.52, 0.46]].map(([x, z]) =>
        box(0.38, 0.38, 0.2, x, 0.21, z, DARK),
      ),
    ];
  } else if (type === 'drone') {
    // Four rotors on a cross, with a lens underneath.
    parts = [
      box(0.7, 0.07, 0.09, 0, 0.1, 0, DARK),
      box(0.09, 0.07, 0.7, 0, 0.1, 0, DARK),
      box(0.3, 0.16, 0.3, 0, 0.1, 0, main),
      box(0.12, 0.1, 0.12, 0.08, -0.02, 0, lens),
      ...[[-0.35, 0], [0.35, 0], [0, -0.35], [0, 0.35]].map(([x, z]) => box(0.28, 0.02, 0.28, x, 0.17, z, shade)),
    ];
  } else if (type === 'gunship') {
    parts = [
      box(1.3, 0.34, 0.44, 0.1, 0.2, 0, main),
      box(0.3, 0.2, 0.36, 0.72, 0.18, 0, lens),
      box(0.95, 0.12, 0.12, -0.95, 0.26, 0, shade),
      box(0.14, 0.4, 0.06, -1.38, 0.4, 0, main),
      box(0.34, 0.07, 1.3, 0, 0.16, 0, shade),
      box(0.5, 0.13, 0.13, 0.1, 0.06, -0.55, DARK),
      box(0.5, 0.13, 0.13, 0.1, 0.06, 0.55, DARK),
      box(2.1, 0.03, 0.14, 0, 0.5, 0, DARK),
      box(0.14, 0.03, 2.1, 0, 0.5, 0, DARK),
    ];
  } else if (type === 'bomber') {
    // A long swept wing and twin tails.
    parts = [
      box(1.7, 0.3, 0.36, 0, 0.2, 0, main),
      box(0.26, 0.16, 0.3, 0.94, 0.2, 0, lens),
      box(0.55, 0.09, 2.3, 0.05, 0.2, 0, shade),
      box(0.3, 0.07, 1.0, -0.8, 0.22, 0, shade),
      box(0.3, 0.38, 0.07, -0.82, 0.42, -0.45, main),
      box(0.3, 0.38, 0.07, -0.82, 0.42, 0.45, main),
      box(0.45, 0.16, 0.18, 0.15, 0.06, -0.55, DARK),
      box(0.45, 0.16, 0.18, 0.15, 0.06, 0.55, DARK),
    ];
  } else if (type === 'transport') {
    // A fat cabin with a rotor at each end.
    parts = [
      box(1.7, 0.6, 0.6, 0, 0.3, 0, main),
      box(0.14, 0.26, 0.5, 0.87, 0.4, 0, lens),
      box(0.3, 0.3, 0.3, -0.7, 0.72, 0, shade),
      box(0.24, 0.18, 0.24, 0.6, 0.66, 0, shade),
      ...[-0.7, 0.6].flatMap((x) => [box(1.3, 0.03, 0.12, x, 0.9, 0, DARK), box(0.12, 0.03, 1.3, x, 0.9, 0, DARK)]),
    ];
  } else if (type === 'truck') {
    // Cab up front, covered load behind.
    parts = [
      box(1.6, 0.16, 0.62, 0, 0.34, 0, DARK),
      box(0.42, 0.5, 0.7, 0.58, 0.66, 0, main),
      box(0.06, 0.18, 0.56, 0.8, 0.76, 0, lens),
      box(1.02, 0.52, 0.74, -0.24, 0.68, 0, '#8a8166'),
      box(1.04, 0.08, 0.76, -0.24, 0.96, 0, shade),
      ...[[-0.55, -0.42], [-0.55, 0.42], [-0.12, -0.42], [-0.12, 0.42], [0.56, -0.42], [0.56, 0.42]].map(([x, z]) =>
        box(0.32, 0.32, 0.16, x, 0.18, z, DARK),
      ),
    ];
  } else {
    parts = [
      box(1.9, 0.4, 0.36, 0, 0.24, -0.52, DARK),
      box(1.9, 0.4, 0.36, 0, 0.24, 0.52, DARK),
      box(1.7, 0.36, 0.86, 0, 0.5, 0, main),
      box(0.82, 0.34, 0.7, -0.15, 0.85, 0, shade),
      box(1.15, 0.13, 0.13, 0.7, 0.88, 0, DARK),
      box(0.22, 0.14, 0.22, -0.3, 1.09, 0, lens),
    ];
  }
  return mergeGeometries(parts)!;
}

export class UnitView {
  readonly group = new THREE.Group();
  private meshes = new Map<string, THREE.InstancedMesh>();
  private rings: THREE.InstancedMesh;
  private markers: THREE.InstancedMesh;
  private targets: THREE.InstancedMesh;
  /** A dark spot under each aircraft, so its place on the ground is never in doubt. */
  private shades: THREE.InstancedMesh;
  private heights = new Map<number, number>();
  private dummy = new THREE.Object3D();

  constructor(private world: World) {
    const ringGeo = new THREE.RingGeometry(0.78, 1, 20);
    ringGeo.rotateX(-Math.PI / 2);
    const flat = (color: string, opacity: number) =>
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
    this.rings = new THREE.InstancedMesh(ringGeo, flat('#7dffb0', 0.95), 1024);
    this.markers = new THREE.InstancedMesh(ringGeo, flat('#ffffff', 0.45), 1024);
    this.targets = new THREE.InstancedMesh(ringGeo, flat('#ff5a3c', 0.95), 256);
    this.targets.frustumCulled = false;
    const disc = new THREE.CircleGeometry(1, 16);
    disc.rotateX(-Math.PI / 2);
    this.shades = new THREE.InstancedMesh(disc, flat('#000000', 0.35), 64);
    this.shades.frustumCulled = false;
    this.group.add(this.targets, this.shades);
    this.rings.frustumCulled = false;
    this.markers.frustumCulled = false;
    this.group.add(this.rings, this.markers);
  }

  private meshFor(key: string, type: string, kind: string, team: number): THREE.InstancedMesh {
    let mesh = this.meshes.get(key);
    if (!mesh) {
      mesh = new THREE.InstancedMesh(
        model(type, kind, team),
        pbr(kind === 'infantry' ? 'fabric' : 'armour', '#ffffff', { vertexColors: true }),
        512,
      );
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      this.meshes.set(key, mesh);
      this.group.add(mesh);
    }
    return mesh;
  }

  /** Smoothed on-screen position of a unit between two simulation ticks. */
  position(u: Unit, alpha: number, out: THREE.Vector3): THREE.Vector3 {
    const x = u.px + (u.x - u.px) * alpha;
    const y = u.py + (u.y - u.py) * alpha;
    // Squads holding a building are drawn on its roof, where they can be seen and picked.
    const lift = u.def.kind === 'air' ? (u.refit && !u.path.length ? LANDED : ALTITUDE) : u.inside === null ? 0 : ROOF;
    return out.set(x, (this.heights.get(u.id) ?? groundY(this.world.grid, x, y)) + lift, y);
  }

  reset(): void {
    this.heights.clear();
  }

  update(alpha: number, dt: number, selected: Set<number>): void {
    const counts = new Map<string, number>();
    let rings = 0;
    let markers = 0;
    const aimed = new Set<string>();
    let targets = 0;
    let shades = 0;
    const o = this.dummy;
    const p = new THREE.Vector3();
    for (const u of this.world.units.values()) {
      // Nothing is drawn of an enemy nobody can see.
      if (!this.world.vision.sees(0, u)) continue;
      const squad = this.world.squads.get(u.squadId)!;
      const key = `${squad.type}:${u.team}`;
      const mesh = this.meshFor(key, squad.type, u.def.kind, u.team);
      const target = groundY(this.world.grid, u.x, u.y);
      const h = this.heights.get(u.id) ?? target;
      this.heights.set(u.id, h + (target - h) * Math.min(1, dt * 12));
      this.position(u, alpha, p);

      const i = counts.get(key) ?? 0;
      counts.set(key, i + 1);
      o.position.copy(p);
      o.rotation.set(0, -u.heading, 0, 'YXZ');
      o.scale.setScalar(1);
      if (u.down) {
        // Lying on their back.
        o.rotation.z = Math.PI / 2;
        o.position.y += 0.12;
      } else if (u.def.kind === 'infantry' && !u.moving) {
        if (u.pinned) o.scale.y = 0.45;
        else if (u.suppression >= SUPPRESSED || (u.threat && u.threatAge < 6 && coverAt(this.world.grid, u, u.threat) > 0)) o.scale.y = 0.7;
      }
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
      if (u.def.kind === 'air' && shades < 64) {
        o.position.set(p.x, groundY(this.world.grid, p.x, p.z) + 0.03, p.z);
        o.rotation.set(0, 0, 0);
        o.scale.setScalar(u.def.radius * 0.8);
        o.updateMatrix();
        this.shades.setMatrixAt(shades++, o.matrix);
      }

      if (!selected.has(u.squadId)) continue;
      o.position.copy(p).y += 0.04;
      o.rotation.set(0, 0, 0);
      o.scale.setScalar(u.def.kind === 'infantry' ? 0.36 : u.def.radius * 1.35);
      o.updateMatrix();
      this.rings.setMatrixAt(rings++, o.matrix);
      // Where this unit has been told to shell, drawn once however many guns share it.
      const aim = u.fireAt;
      if (aim && targets < 256 && !aimed.has(`${aim.x}:${aim.y}`)) {
        aimed.add(`${aim.x}:${aim.y}`);
        const roof = this.world.grid.obstacle(Math.floor(aim.x), Math.floor(aim.y)) === 'building' ? 2.2 : 0.08;
        o.position.set(aim.x, groundY(this.world.grid, aim.x, aim.y) + roof, aim.y);
        for (const size of [0.75, 0.3]) {
          o.scale.setScalar(size);
          o.updateMatrix();
          this.targets.setMatrixAt(targets++, o.matrix);
        }
      }
      if (u.goal) {
        o.position.set(u.goal.x, groundY(this.world.grid, u.goal.x, u.goal.y) + 0.05, u.goal.y);
        o.scale.setScalar(u.def.kind === 'vehicle' ? 0.6 : 0.2);
        o.updateMatrix();
        this.markers.setMatrixAt(markers++, o.matrix);
      }
    }
    for (const [key, mesh] of this.meshes) {
      mesh.count = counts.get(key) ?? 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.rings.count = rings;
    this.markers.count = markers;
    this.targets.count = targets;
    this.shades.count = shades;
    this.shades.instanceMatrix.needsUpdate = true;
    this.targets.instanceMatrix.needsUpdate = true;
    this.rings.instanceMatrix.needsUpdate = true;
    this.markers.instanceMatrix.needsUpdate = true;
  }
}
