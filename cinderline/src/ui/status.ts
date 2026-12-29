import { groundY } from '../render/terrainView';
import { TEAM_COLORS } from '../render/unitView';
import * as THREE from 'three';
import type { CameraRig } from '../render/cameraRig';
import type { UnitView } from '../render/unitView';
import { BLEED_SECONDS, protection, SUPPRESSED } from '../sim/combat';
import type { World } from '../sim/world';

/** Health bars and soldier state, drawn flat over the 3D view. */
export class StatusOverlay {
  private ctx: CanvasRenderingContext2D;

  constructor(
    private canvas: HTMLCanvasElement,
    private world: World,
    private rig: CameraRig,
    private units: UnitView,
  ) {
    this.ctx = canvas.getContext('2d')!;
  }

  draw(alpha: number, selected: Set<number>): void {
    const { canvas, ctx } = this;
    const ratio = Math.min(window.devicePixelRatio, 2);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const p = new THREE.Vector3();
    for (const point of this.world.capture.points) {
      p.set(point.x, groundY(this.world.grid, point.x, point.y) + (point.kind === 'tower' ? 4.8 : 2.4), point.y).project(this.rig.camera);
      const x = ((p.x + 1) / 2) * w;
      const y = ((1 - p.y) / 2) * h;
      if (x < -40 || y < -20 || x > w + 40 || y > h + 20) continue;
      ctx.font = '700 10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = point.known === null ? '#e6e9ee' : TEAM_COLORS[point.known];
      ctx.fillText(point.kind === 'fuel' ? 'FUEL STATION' : 'RADIO TOWER', x, y);
      // The count shows only while someone of yours can watch it.
      if (point.claim !== null && this.world.vision.tile(0, point)) {
        ctx.fillStyle = 'rgb(0 0 0 / 0.7)';
        ctx.fillRect(x - 21, y + 3, 42, 5);
        ctx.fillStyle = TEAM_COLORS[point.claim];
        ctx.fillRect(x - 20, y + 4, 40 * point.progress, 3);
      }
    }
    for (const u of this.world.units.values()) {
      if (!this.world.vision.sees(0, u)) continue;
      const vehicle = u.def.kind !== 'infantry';
      this.units.position(u, alpha, p);
      p.y += u.down ? 0.3 : vehicle ? 1.5 : 1;
      p.project(this.rig.camera);
      const x = ((p.x + 1) / 2) * w;
      const y = ((1 - p.y) / 2) * h;
      if (x < -20 || y < -20 || x > w + 20 || y > h + 20) continue;
      if (u.down) {
        ctx.fillStyle = u.team === 0 ? '#ff4d4d' : '#a0505a';
        ctx.fillRect(x - 2, y - 7, 4, 14);
        ctx.fillRect(x - 7, y - 2, 14, 4);
        // Ring shows the time left to reach them.
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x, y, 10, -Math.PI / 2, -Math.PI / 2 + (u.bleed / BLEED_SECONDS) * Math.PI * 2);
        ctx.stroke();
        continue;
      }
      // Out of ammo or fuel, spelled out so it cannot be missed.
      const broken = this.world.squads.get(u.squadId)!.broken;
      const dry = broken ? 'BROKEN' : u.refit ? 'REARMING' : u.def.weapon && u.ammo < 1 ? 'NO AMMO' : u.fuel <= 0 ? 'NO FUEL' : '';
      if (dry) {
        ctx.fillStyle = '#ff9a3c';
        ctx.font = '700 9px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(dry, x, y - 10);
      }
      const hurt = u.hp < u.def.health;
      if (hurt || selected.has(u.squadId)) {
        const bw = vehicle ? 30 : 12;
        const f = u.hp / u.def.health;
        ctx.fillStyle = 'rgb(0 0 0 / 0.7)';
        ctx.fillRect(x - bw / 2 - 1, y - 1, bw + 2, 4);
        ctx.fillStyle = u.team === 1 ? '#d98cff' : f > 0.5 ? '#7dffb0' : '#ffb03a';
        ctx.fillRect(x - bw / 2, y, bw * f, 2);
      }
      if (u.suppression >= SUPPRESSED) {
        ctx.strokeStyle = '#ffe14d';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x - 4, y - 7);
        ctx.lineTo(x, y - 3);
        ctx.lineTo(x + 4, y - 7);
        ctx.stroke();
      }
      if (u.team === 0 && !vehicle && !u.moving && u.threat && u.threatAge < 6 && protection(this.world, u, u.threat) > 0) {
        ctx.fillStyle = '#5ac8ff';
        ctx.beginPath();
        ctx.arc(x + 9, y + 1, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}
