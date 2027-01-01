import * as THREE from 'three';
import { DEPOSIT_COLORS } from '../render/baseView';
import type { CameraRig } from '../render/cameraRig';
import { TEAM_COLORS } from '../render/unitView';
import { DEPOSIT_SIZE, type MapDef } from '../sim/data';
import type { Point } from '../sim/pathfinding';
import type { World } from '../sim/world';

const PING_MS = 6000;

export class Minimap {
  private ctx: CanvasRenderingContext2D;
  private base = document.createElement('canvas');
  private baseVersion = -1;
  private fog = document.createElement('canvas');
  private fogVersion = -1;
  private pings: { at: Point; until: number }[] = [];

  constructor(
    private canvas: HTMLCanvasElement,
    private world: World,
    private rig: CameraRig,
    onOrder: (x: number, y: number) => void,
    private map: MapDef,
  ) {
    this.ctx = canvas.getContext('2d')!;
    const toMap = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return {
        x: ((e.clientX - r.left) / r.width) * world.grid.width,
        y: ((e.clientY - r.top) / r.height) * world.grid.height,
      };
    };
    canvas.addEventListener('pointerdown', (e) => {
      const p = toMap(e);
      if (e.button === 2) return onOrder(p.x, p.y);
      canvas.setPointerCapture(e.pointerId);
      rig.moveTo(p.x, p.y);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.buttons & 1) rig.moveTo(toMap(e).x, toMap(e).y);
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private paintTerrain(): void {
    const g = this.world.grid;
    this.base.width = g.width;
    this.base.height = g.height;
    const ctx = this.base.getContext('2d')!;
    const obstacle = { building: '#c9ced6', wall: '#a39b8d', rock: '#6a6c70' };
    for (let y = 0; y < g.height; y++) {
      for (let x = 0; x < g.width; x++) {
        const o = g.obstacle(x, y);
        ctx.fillStyle = g.burning(x, y) ? '#ff7a1f' : o === 'none' ? g.table[g.terrain(x, y)].color : obstacle[o];
        ctx.fillRect(x, y, 1, 1);
      }
    }
    this.baseVersion = g.version;
  }

  private paintFog(): void {
    const { grid, vision } = this.world;
    this.fog.width = grid.width;
    this.fog.height = grid.height;
    const ctx = this.fog.getContext('2d')!;
    ctx.fillStyle = 'rgb(0 0 0 / 0.5)';
    for (let y = 0; y < grid.height; y++) {
      for (let x = 0; x < grid.width; x++) if (!vision.tile(0, { x, y })) ctx.fillRect(x, y, 1, 1);
    }
    this.fogVersion = vision.version;
  }

  /** A pulsing red ring for a few seconds. */
  ping(at: Point): void {
    this.pings.push({ at, until: performance.now() + PING_MS });
  }

  clearPings(): void {
    this.pings = [];
  }

  draw(selected: Set<number>, route: Point[]): void {
    const { ctx, canvas, world } = this;
    if (this.baseVersion !== world.grid.version) this.paintTerrain();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.base, 0, 0, canvas.width, canvas.height);
    const sx = canvas.width / world.grid.width;
    const sy = canvas.height / world.grid.height;
    if (this.fogVersion !== world.vision.version) this.paintFog();
    if (world.vision.enabled) ctx.drawImage(this.fog, 0, 0, canvas.width, canvas.height);
    for (const d of this.map.deposits ?? []) {
      ctx.strokeStyle = DEPOSIT_COLORS[d.kind];
      ctx.strokeRect(d.x * sx, d.y * sy, DEPOSIT_SIZE * sx, DEPOSIT_SIZE * sy);
    }
    for (const b of world.economy.bases.values()) {
      if (b.team !== 0 && world.vision.enabled && !world.vision.discovered.has(b.id)) continue;
      ctx.fillStyle = TEAM_COLORS[b.team];
      ctx.fillRect(b.x * sx, b.y * sy, b.w * sx, b.h * sy);
    }
    // Capture points are rings in their owner's colour.
    ctx.lineWidth = 2;
    for (const p of world.capture.points) {
      ctx.strokeStyle = p.known === null ? '#e6e9ee' : TEAM_COLORS[p.known];
      ctx.beginPath();
      ctx.arc(p.x * sx, p.y * sy, 4, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.lineWidth = 1;
    if (route.length > 1) {
      ctx.strokeStyle = '#7dffb0';
      ctx.beginPath();
      route.forEach((p, i) => (i ? ctx.lineTo(p.x * sx, p.y * sy) : ctx.moveTo(p.x * sx, p.y * sy)));
      ctx.stroke();
    }
    for (const u of world.units.values()) {
      if (!world.vision.sees(0, u)) continue;
      ctx.fillStyle = u.down ? '#ff4d4d' : u.team === 1 ? '#c04dff' : selected.has(u.squadId) ? '#7dffb0' : '#ffb45c';
      const s = u.def.kind === 'vehicle' ? 5 : u.def.kind === 'air' ? 6 : 3;
      // Aircraft show as diamonds.
      if (u.def.kind === 'air') {
        ctx.beginPath();
        ctx.moveTo(u.x * sx, u.y * sy - s / 2 - 1);
        ctx.lineTo(u.x * sx + s / 2, u.y * sy);
        ctx.lineTo(u.x * sx, u.y * sy + s / 2 + 1);
        ctx.lineTo(u.x * sx - s / 2, u.y * sy);
        ctx.fill();
      } else ctx.fillRect(u.x * sx - s / 2, u.y * sy - s / 2, s, s);
    }
    const now = performance.now();
    this.pings = this.pings.filter((p) => p.until > now);
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ff4d4d';
    for (const p of this.pings) {
      ctx.beginPath();
      ctx.arc(p.at.x * sx, p.at.y * sy, 6 + ((now / 60) % 12), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.lineWidth = 1;
    // Outline of the ground area currently on screen.
    const ray = new THREE.Raycaster();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hit = new THREE.Vector3();
    ctx.strokeStyle = '#ffffff';
    ctx.beginPath();
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([x, y], i) => {
      ray.setFromCamera(new THREE.Vector2(x, y), this.rig.camera);
      if (!ray.ray.intersectPlane(plane, hit)) return;
      if (i === 0) ctx.moveTo(hit.x * sx, hit.z * sy);
      else ctx.lineTo(hit.x * sx, hit.z * sy);
    });
    ctx.closePath();
    ctx.stroke();
  }
}
