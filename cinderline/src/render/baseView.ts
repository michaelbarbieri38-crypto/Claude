/** What marks out bases and deposits, the placing outline and the truck route. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DEPOSIT_SIZE, type BaseKind, type MapDef } from '../sim/data';
import { centreOf, type Placement } from '../sim/economy';
import type { Point } from '../sim/pathfinding';
import type { World } from '../sim/world';
import { groundY } from './terrainView';
import { TEAM_COLORS } from './unitView';

/** Buildings are drawn this tall by the terrain view. */
const ROOF = 2.15;
export const DEPOSIT_COLORS = { alloy: '#dfe8f5', fuel: '#ffa126' };

/** A team banner on a pole; the shape beside it says what the building is. */
function emblem(kind: BaseKind): THREE.BufferGeometry {
  const pole = new THREE.BoxGeometry(0.1, 1.4, 0.1).translate(0, 0.7, 0);
  const banner = new THREE.BoxGeometry(0.7, 0.4, 0.05).translate(0.4, 1.15, 0);
  const shape = kind === 'hq' ? new THREE.OctahedronGeometry(0.45).translate(0, 1.85, 0)
    : kind === 'mine' ? new THREE.ConeGeometry(0.55, 0.9, 6).translate(-0.7, 0.45, 0)
    : kind === 'pump' ? new THREE.CylinderGeometry(0.45, 0.45, 0.8, 10).translate(-0.7, 0.4, 0)
    // A flat slab to land on, and a barrel pointed at the sky.
    : kind === 'pad' ? new THREE.CylinderGeometry(0.8, 0.8, 0.12, 4).translate(-0.9, 0.06, 0)
    : kind === 'turret' ? new THREE.CylinderGeometry(0.12, 0.2, 1.3, 8).rotateZ(Math.PI / 5).translate(-0.6, 0.6, 0)
    : new THREE.BoxGeometry(0.6, 0.5, 0.6).translate(-0.6, 0.25, 0);
  return mergeGeometries([pole, banner, shape].map((g) => g.index ? g.toNonIndexed() : g))!;
}

/** A fuel drum or a lattice mast, standing at the middle of its ring. */
function marker(kind: 'fuel' | 'tower'): THREE.BufferGeometry {
  const parts = kind === 'fuel'
    ? [new THREE.CylinderGeometry(0.6, 0.6, 1.1, 10).translate(0, 0.55, 0), new THREE.BoxGeometry(0.25, 0.5, 0.25).translate(0, 1.35, 0)]
    : [new THREE.CylinderGeometry(0.08, 0.35, 3.6, 5).translate(0, 1.8, 0), new THREE.OctahedronGeometry(0.4).translate(0, 3.9, 0)];
  return mergeGeometries(parts.map((g) => g.index ? g.toNonIndexed() : g))!;
}

const UNOWNED = '#c9ced6';

export class BaseView {
  readonly group = new THREE.Group();
  private emblems = new Map<string, THREE.InstancedMesh>();
  private patches: THREE.InstancedMesh;
  private ghost: THREE.Mesh<THREE.BoxGeometry, THREE.MeshBasicMaterial>;
  private route: THREE.Line;
  private dummy = new THREE.Object3D();
  private points: { paint: THREE.MeshBasicMaterial; group: THREE.Group }[] = [];

  constructor(
    private world: World,
    private map: MapDef,
  ) {
    for (const kind of ['hq', 'mine', 'pump', 'cache', 'pad', 'turret'] as BaseKind[]) {
      const shape = emblem(kind);
      for (const team of [0, 1]) {
        const mesh = new THREE.InstancedMesh(shape, new THREE.MeshLambertMaterial({ color: TEAM_COLORS[team] }), 64);
        mesh.frustumCulled = false;
        this.emblems.set(`${kind}:${team}`, mesh);
        this.group.add(mesh);
      }
    }
    const flat = new THREE.PlaneGeometry(DEPOSIT_SIZE - 0.3, DEPOSIT_SIZE - 0.3).rotateX(-Math.PI / 2);
    this.patches = new THREE.InstancedMesh(flat, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.45, depthWrite: false }), 32);
    this.patches.frustumCulled = false;
    this.ghost = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.4, depthWrite: false }));
    this.ghost.visible = false;
    this.route = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#7dffb0', depthTest: false }));
    this.route.frustumCulled = false;
    this.route.renderOrder = 2;
    this.group.add(this.patches, this.ghost, this.route);
    for (const point of world.capture.points) {
      const paint = new THREE.MeshBasicMaterial({ color: UNOWNED });
      const far = world.capture.def.radius;
      const ring = new THREE.Mesh(new THREE.RingGeometry(far - 0.25, far, 40).rotateX(-Math.PI / 2), paint);
      ring.position.y = 0.08;
      const group = new THREE.Group();
      group.add(ring, new THREE.Mesh(marker(point.kind), paint));
      group.position.set(point.x, groundY(world.grid, point.x, point.y), point.y);
      this.points.push({ paint, group });
      this.group.add(group);
    }
  }

  update(spot: Placement | null, line: Point[]): void {
    const { grid, economy } = this.world;
    const o = this.dummy;
    this.world.capture.points.forEach((p, i) => this.points[i].paint.color.set(p.known === null ? UNOWNED : TEAM_COLORS[p.known]));
    const counts = new Map<string, number>();
    for (const b of economy.bases.values()) {
      // An enemy building gets its banner once somebody has seen it.
      if (b.team !== 0 && this.world.vision.enabled && !this.world.vision.discovered.has(b.id)) continue;
      const key = `${b.kind}:${b.team}`;
      const mesh = this.emblems.get(key)!;
      const i = counts.get(key) ?? 0;
      counts.set(key, i + 1);
      const c = centreOf(b);
      o.position.set(c.x, groundY(grid, c.x, c.y) + ROOF, c.y);
      o.scale.setScalar(b.kind === 'hq' ? 1.3 : 1);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    }
    for (const [key, mesh] of this.emblems) {
      mesh.count = counts.get(key) ?? 0;
      mesh.instanceMatrix.needsUpdate = true;
    }

    let n = 0;
    const colour = new THREE.Color();
    o.scale.setScalar(1);
    for (const d of this.map.deposits ?? []) {
      const x = d.x + DEPOSIT_SIZE / 2;
      const y = d.y + DEPOSIT_SIZE / 2;
      if (economy.baseAt(x, y)) continue;
      o.position.set(x, groundY(grid, x, y) + 0.04, y);
      o.updateMatrix();
      this.patches.setMatrixAt(n, o.matrix);
      this.patches.setColorAt(n++, colour.set(DEPOSIT_COLORS[d.kind]));
    }
    this.patches.count = n;
    this.patches.instanceMatrix.needsUpdate = true;
    if (this.patches.instanceColor) this.patches.instanceColor.needsUpdate = true;

    this.ghost.visible = !!spot;
    if (spot) {
      const c = centreOf(spot);
      this.ghost.position.set(c.x, groundY(grid, c.x, c.y) + 0.6, c.y);
      this.ghost.scale.set(spot.w, 1.2, spot.h);
      this.ghost.material.color.set(spot.reason ? '#ff5a3c' : '#7dffb0');
    }

    this.route.visible = line.length > 1;
    if (this.route.visible) {
      this.route.geometry.setFromPoints(line.map((p) => new THREE.Vector3(p.x, groundY(grid, p.x, p.y) + 0.4, p.y)));
    }
  }
}
