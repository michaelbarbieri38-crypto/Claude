import * as THREE from 'three';
import type { CameraRig } from '../render/cameraRig';
import type { World } from '../sim/world';

export class Minimap {
  private ctx: CanvasRenderingContext2D;
  private base = document.createElement('canvas');
  private baseVersion = -1;

  constructor(
    private canvas: HTMLCanvasElement,
    private world: World,
    private rig: CameraRig,
    onOrder: (x: number, y: number) => void,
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

  draw(selected: Set<number>): void {
    const { ctx, canvas, world } = this;
    if (this.baseVersion !== world.grid.version) this.paintTerrain();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.base, 0, 0, canvas.width, canvas.height);
    const sx = canvas.width / world.grid.width;
    const sy = canvas.height / world.grid.height;
    for (const u of world.units.values()) {
      ctx.fillStyle = u.down ? '#ff4d4d' : u.team === 1 ? '#c04dff' : selected.has(u.squadId) ? '#7dffb0' : '#ffb45c';
      const s = u.def.kind === 'vehicle' ? 5 : 3;
      ctx.fillRect(u.x * sx - s / 2, u.y * sy - s / 2, s, s);
    }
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
